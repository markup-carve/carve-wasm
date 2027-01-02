//! `toHtmlWithRenderers`: JS renderers and transforms on the engine host.
//! The JSON boundary has no form for host code (C2-T-010), so this call builds
//! the host itself, as the native Python and Ruby bindings do.

use crate::callback_node::{self, Declarations};
use carve::api::{
    self, Channel, DocumentTransform, Extension, ExtensionDeclaration, HeadingIds, Mode, Profile,
    RenderContext, Renderer, SoftBreak, Tree, TreeReadOptions, UrlPolicy,
};
use js_sys::{Function, Object, Reflect};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use wasm_bindgen::prelude::*;

/// What the callbacks of one render share.
struct HostContext {
    /// The declarations of each transformed tree. The engine can still refuse such a tree,
    /// and then renders the one before it.
    declarations: Vec<Declarations>,
    /// Name and version of the extensions registered through `renderers`.
    registered: Vec<(String, String)>,
}

#[derive(Default, serde::Deserialize)]
struct Declared {
    #[serde(default)]
    extensions: Vec<ExtensionDeclaration>,
}

#[derive(Default, serde::Deserialize)]
struct Envelope {
    document: Declared,
}

/// The declarations in the JSON of a tree, or of an envelope and its document. Each list is read
/// on its own: a malformed one gives none, and the tree reader reports its error.
fn declarations(json: &str) -> Vec<ExtensionDeclaration> {
    let outer: Declared = serde_json::from_str(json).unwrap_or_default();
    let inner: Envelope = serde_json::from_str(json).unwrap_or_default();
    let mut rows = outer.extensions;
    rows.extend(inner.document.extensions);
    rows
}

/// A JS function the engine calls during the render.
struct HostFunction {
    callback: Function,
    context: Arc<Mutex<HostContext>>,
}

// SAFETY: wasm32-unknown-unknown without atomics runs on one thread, so the
// function is never touched from another. The engine requires the bounds.
unsafe impl Send for HostFunction {}
unsafe impl Sync for HostFunction {}

fn host_error(why: impl ToString) -> api::Error {
    api::Error::option("host", why.to_string())
}

fn js_message(error: &JsValue) -> String {
    Reflect::get(error, &"message".into())
        .ok()
        .and_then(|m| m.as_string())
        .or_else(|| error.as_string())
        .unwrap_or_else(|| "the callback threw".into())
}

fn to_js(value: &Value) -> Result<JsValue, JsValue> {
    js_sys::JSON::parse(&value.to_string())
}

fn json_text(value: &JsValue) -> Result<String, JsValue> {
    js_sys::JSON::stringify(value)?
        .as_string()
        .ok_or_else(|| js_sys::TypeError::new("value has no JSON form").into())
}

fn from_js(value: &JsValue) -> Result<Value, JsValue> {
    serde_json::from_str(&json_text(value)?)
        .map_err(|e| js_sys::TypeError::new(&e.to_string()).into())
}

impl Renderer for HostFunction {
    fn render(
        &self,
        node: &api::ast::Node,
        _cx: &RenderContext<'_>,
    ) -> Result<api::Output, api::Error> {
        let (name, version, inline): (&str, &str, bool) = match node {
            api::ast::Node::BlockExtension(ext) => (ext.name.as_ref(), ext.version.as_ref(), false),
            api::ast::Node::InlineExtension(ext) => (
                ext.name.as_ref(),
                ext.version.as_ref().map(AsRef::as_ref).unwrap_or("1"),
                true,
            ),
            api::ast::Node::LeafExtension(ext) => (ext.name.as_ref(), "1", false),
            _ => return Err(host_error("host renderer received a non-extension node")),
        };
        let declaration = ExtensionDeclaration::new(name, version);
        let context = self.context.lock().map_err(host_error)?;
        let mut json = Err(host_error("no declarations"));
        for known in context.declarations.iter().rev() {
            json = callback_node::document_json(node, inline, known, &declaration);
            if json.is_ok() {
                break;
            }
        }
        drop(context);
        let value = crate::engine_json(&json?).map_err(host_error)?;
        let node_value = &value["children"][0];
        let value = if inline {
            &node_value["children"][0]
        } else {
            node_value
        };
        let arg = to_js(value).map_err(|e| host_error(js_message(&e)))?;
        let result = self
            .callback
            .call1(&JsValue::NULL, &arg)
            .map_err(|e| host_error(js_message(&e)))?;
        result
            .as_string()
            .map(api::Output::raw)
            .ok_or_else(|| host_error("a renderer must return a string"))
    }
}

impl DocumentTransform for HostFunction {
    fn transform(&self, view: Tree) -> Result<Tree, api::Error> {
        let arg = js_sys::JSON::parse(&api::encode_tree(&view))
            .map_err(|e| host_error(js_message(&e)))?;
        let result = self
            .callback
            .call1(&JsValue::NULL, &arg)
            .map_err(|e| host_error(js_message(&e)))?;
        let next = json_text(&result).map_err(|e| host_error(js_message(&e)))?;
        let mut context = self.context.lock().map_err(host_error)?;
        // A required extension is accepted only with a registration (C2-X-003).
        let known: Vec<_> = declarations(&next)
            .into_iter()
            .filter(|row| {
                let mut registered = context.registered.iter();
                registered.any(|(name, version)| *name == row.name && *version == row.version)
            })
            .collect();
        let mut read = TreeReadOptions::default();
        read.extensions = &known;
        let tree = api::decode_tree(&next, &read)?;
        let declared = callback_node::declarations(tree.document());
        context.declarations.push(declared);
        Ok(tree)
    }
}

fn option_error(option: &str, message: impl AsRef<str>) -> JsValue {
    crate::option_error(option, &format!("invalid options: {}", message.as_ref()))
}

fn text<'a>(key: &str, value: &'a Value) -> Result<&'a str, JsValue> {
    value
        .as_str()
        .ok_or_else(|| option_error(key, format!("{key} must be text")))
}

fn flag(key: &str, value: &Value) -> Result<bool, JsValue> {
    value
        .as_bool()
        .ok_or_else(|| option_error(key, format!("{key} must be a boolean")))
}

fn strings(key: &str, value: &Value) -> Result<Vec<String>, JsValue> {
    value
        .as_array()
        .ok_or_else(|| option_error(key, format!("{key} must be a list")))?
        .iter()
        .map(|item| text(key, item).map(str::to_string))
        .collect()
}

fn string_map(key: &str, value: &Value) -> Result<BTreeMap<String, String>, JsValue> {
    value
        .as_object()
        .ok_or_else(|| option_error(key, format!("{key} must be an object")))?
        .iter()
        .map(|(name, item)| Ok((name.clone(), text(key, item)?.to_string())))
        .collect()
}

fn count(key: &str, value: &Value, max: u64) -> Result<u64, JsValue> {
    value
        .as_u64()
        .filter(|n| *n <= max)
        .ok_or_else(|| option_error(key, format!("{key} must be a count from 0 to {max}")))
}

fn apply_scalar_option(
    out: &mut api::RenderOptions,
    key: &str,
    item: &Value,
) -> Result<bool, JsValue> {
    match key {
        "mode" => {
            out.mode = match text(key, item)? {
                "interactive" => Mode::Interactive,
                "static" => Mode::Static,
                _ => return Err(option_error(key, "mode must be interactive or static")),
            }
        }
        "headingIds" => {
            out.heading_ids = text(key, item)?
                .parse::<HeadingIds>()
                .map_err(|_| option_error(key, "invalid headingIds"))?
        }
        "profile" => {
            out.profile = text(key, item)?
                .parse::<Profile>()
                .map_err(|_| option_error(key, "invalid profile"))?
        }
        "softBreak" => {
            out.soft_break = text(key, item)?
                .parse::<SoftBreak>()
                .map_err(|_| option_error(key, "invalid softBreak"))?
        }
        "sections" => out.sections = flag(key, item)?,
        "rawHtml" => out.raw_html = flag(key, item)?,
        "sourceLines" => out.source_lines = flag(key, item)?,
        "smartTypography" => out.smart_typography = flag(key, item)?,
        "xrefDisplay" => out.xref_display = flag(key, item)?,
        "idPrefix" => out.id_prefix = text(key, item)?.to_string(),
        "roundtrip" => out.roundtrip = flag(key, item)?,
        "strictLosses" => out.strict_losses = flag(key, item)?,
        "headingShift" => out.heading_shift = count(key, item, 5)? as u8,
        "maxLosses" => out.max_losses = count(key, item, u64::from(u32::MAX))? as usize,
        _ => return Ok(false),
    }
    Ok(true)
}

fn social_options(key: &str, item: &Value) -> Result<api::Social, JsValue> {
    let social = string_map(key, item)?;
    if let Some(name) = social
        .keys()
        .find(|name| !matches!(name.as_str(), "mentionUrl" | "tagUrl"))
    {
        return Err(option_error(key, format!("unknown social field {name}")));
    }
    let mut options = api::Social::default();
    options.mention_url = social.get("mentionUrl").cloned();
    options.tag_url = social.get("tagUrl").cloned();
    Ok(options)
}

/// The JSON form `{ syntax?, result }` that `render` reads.
fn code_block_renderer(item: &Value) -> Option<api::CodeBlockRenderer> {
    let field = |name: &str| item.get(name).and_then(Value::as_str).map(str::to_string);
    let (syntax, result) = (field("syntax"), field("result")?);
    Some(api::CodeBlockRenderer::new(move |request| {
        let own = request.node.syntax.as_deref();
        if syntax.is_some() && syntax.as_deref() != own {
            return None;
        }
        let parts: Vec<String> = result
            .split("{default}")
            .map(|part| part.replace("{syntax}", own.unwrap_or("")))
            .collect();
        Some(parts.join(request.default_html))
    }))
}

fn apply_object_option(
    out: &mut api::RenderOptions,
    key: &str,
    item: &Value,
) -> Result<bool, JsValue> {
    match key {
        "symbols" => out.symbols = string_map(key, item)?,
        "labels" => {
            for (name, value) in string_map(key, item)? {
                out.labels
                    .set(&name, value)
                    .map_err(|e| option_error(key, e.to_string()))?;
            }
        }
        "allowLosses" => {
            out.allow_losses = strings(key, item)?
                .iter()
                .map(|name| {
                    api::DiagnosticCode::from_catalog(name)
                        .ok_or_else(|| option_error(key, format!("unknown loss code {name}")))
                })
                .collect::<Result<_, _>>()?
        }
        "urlPolicy" => {
            out.url_policy = if let Some(deny) = item.get("deny") {
                UrlPolicy::Deny(strings(key, deny)?)
            } else if let Some(allow) = item.get("allow") {
                UrlPolicy::Allow(strings(key, allow)?)
            } else {
                UrlPolicy::default()
            };
        }
        "social" => out.social = Some(social_options(key, item)?),
        "codeBlockRenderer" => out.code_block_renderer = code_block_renderer(item),
        "extensions" => {}
        "includes" if item.is_null() => {}
        "includes" => {
            return Err(option_error(
                key,
                "includes takes a resolver function, or an object with resolver",
            ))
        }
        _ => return Ok(false),
    }
    Ok(true)
}

/// The render options this call reads, from the JSON part of `options`.
fn read_options(map: &serde_json::Map<String, Value>) -> Result<api::RenderOptions, JsValue> {
    let mut out = api::RenderOptions::default();
    for (key, item) in map {
        if !apply_scalar_option(&mut out, key, item)? && !apply_object_option(&mut out, key, item)?
        {
            let error = option_error(
                key,
                format!("toHtmlWithRenderers does not read option {key}"),
            );
            crate::set_error_fields(&error, &json!({"reason": "unread-option"}));
            return Err(error);
        }
    }
    Ok(out)
}

fn function(value: &JsValue) -> Option<Function> {
    value.dyn_ref::<Function>().cloned()
}

fn take(options: &Object, key: &str) -> Result<JsValue, JsValue> {
    let value = Reflect::get(options, &key.into())?;
    Reflect::delete_property(options, &key.into())?;
    Ok(value)
}

/// A standard renderer selection: `"standard"` or `{ standard: { mode } }`.
fn standard_selection(value: &JsValue) -> Result<Option<bool>, JsValue> {
    if value.as_string().as_deref() == Some("standard") {
        return Ok(Some(false));
    }
    if value.is_object() && function(value).is_none() {
        let standard = Reflect::get(value, &"standard".into())?;
        if !standard.is_undefined() {
            let mode = if standard.is_object() {
                Reflect::get(&standard, &"mode".into())?.as_string()
            } else {
                None
            };
            return Ok(Some(mode.as_deref() == Some("aria")));
        }
    }
    Ok(None)
}

fn host_renderers(
    name: &str,
    value: &JsValue,
    context: &Arc<Mutex<HostContext>>,
) -> Result<Extension, JsValue> {
    let mut version = "1".to_string();
    let mut renderers: Vec<(Channel, Function)> = Vec::new();
    if let Some(callback) = function(value) {
        renderers.push((Channel::Interactive, callback.clone()));
        renderers.push((Channel::BuildTime, callback));
    } else if value.is_object() {
        for key in Object::keys(value.unchecked_ref::<Object>()).iter() {
            let key = key.as_string().unwrap_or_default();
            let item = Reflect::get(value, &key.as_str().into())?;
            let channel = match key.as_str() {
                "version" => {
                    version = item.as_string().ok_or_else(|| {
                        option_error(
                            "renderers",
                            format!("renderers: {name}: version must be text"),
                        )
                    })?;
                    continue;
                }
                "interactive" => Channel::Interactive,
                "static" => Channel::BuildTime,
                _ => {
                    return Err(option_error(
                        "renderers",
                        format!("renderers: {name}: a channel is interactive or static"),
                    ))
                }
            };
            let callback = function(&item).ok_or_else(|| {
                option_error(
                    "renderers",
                    format!("renderers: {name}: {key} must be a function"),
                )
            })?;
            renderers.push((channel, callback));
        }
    } else {
        return Err(option_error(
            "renderers",
            format!(
                "renderers: {name} must be \"standard\", a function, or {{ interactive, static }}"
            ),
        ));
    }
    context
        .lock()
        .map_err(|e| option_error("renderers", e.to_string()))?
        .registered
        .push((name.to_string(), version.clone()));
    let mut extension =
        Extension::new(ExtensionDeclaration::new(name, version)).with_trusted_raw(true);
    for (channel, renderer) in renderers {
        extension = extension.with_renderer(
            channel,
            HostFunction {
                callback: renderer,
                context: Arc::clone(context),
            },
        );
    }
    Ok(extension)
}

struct RendererSelection {
    selected: BTreeMap<String, bool>,
    standard: serde_json::Map<String, Value>,
    host_extensions: Vec<Extension>,
    context: Arc<Mutex<HostContext>>,
}

fn select_renderers(renderers: &JsValue) -> Result<RendererSelection, JsValue> {
    let mut selection = RendererSelection {
        selected: BTreeMap::new(),
        standard: serde_json::Map::new(),
        host_extensions: Vec::new(),
        context: Arc::new(Mutex::new(HostContext {
            declarations: vec![Declarations::new()],
            registered: Vec::new(),
        })),
    };
    if renderers.is_object() {
        for name in Object::keys(renderers.unchecked_ref::<Object>()).iter() {
            let name = name.as_string().unwrap_or_default();
            let value = Reflect::get(renderers, &name.as_str().into())?;
            if let Some(aria) = standard_selection(&value)? {
                selection.standard.insert(
                    name.clone(),
                    from_js(&value).map_err(|e| option_error("renderers", js_message(&e)))?,
                );
                selection.selected.insert(name, aria);
            } else if crate::STANDARD_EXTENSIONS.contains(&name.as_str()) {
                return Err(option_error("renderers", format!(
                    "renderers: {name}: a standard extension takes \"standard\"; host renderers render host extensions (C2-T-010)"
                )));
            } else {
                selection
                    .host_extensions
                    .push(host_renderers(&name, &value, &selection.context)?);
            }
        }
    } else if !renderers.is_undefined() && !renderers.is_null() {
        return Err(option_error("renderers", "renderers must be an object"));
    }
    Ok(selection)
}

/// The glyph options of a `carve.smartQuotes` selection (C2-X-075).
fn smart_quotes(selection: &Value) -> Option<api::extensions::SmartQuotesOptions> {
    Some(crate::export::smart_quotes(
        selection.get("standard")?.as_object()?,
    ))
}

fn enable_extensions(
    host: &mut api::Carve,
    names: Option<&Value>,
    selection: &RendererSelection,
) -> Result<(), JsValue> {
    if let Some(names) = names {
        let names = strings("extensions", names)?;
        for name in &names {
            let name = name.as_str();
            // A member of `carve.tabs`, with no bundle of its own.
            if name == "carve.tab" {
                continue;
            }
            let quotes = selection.standard.get(name).and_then(smart_quotes);
            if let (true, Some(quotes)) = (name == "carve.smartQuotes", quotes) {
                host.register(api::extensions::smart_quotes(quotes))
                    .map_err(|e| option_error("extensions", e.to_string()))?;
                continue;
            }
            match selection.selected.get(name) {
                Some(true) if name == "carve.codeGroup" => host
                    .register(api::extensions::code_group({
                        let mut options = api::extensions::CodeGroupOptions::default();
                        options.mode = api::extensions::CodeGroupMode::Aria;
                        options
                    }))
                    .map_err(|e| option_error("extensions", e.to_string()))?,
                None if name == "carve.references" && selection.selected.contains_key(CITE) => host
                    .register(references_with_cite_renderer())
                    .map_err(|e| option_error("extensions", e.to_string()))?,
                aria => {
                    let extension = name
                        .parse::<api::StandardExtension>()
                        .map_err(|e| option_error("extensions", e.to_string()))?;
                    let mut standard_options =
                        api::StandardOptions::new().with_renderer(aria.is_some());
                    if aria == Some(&true) && name == "carve.tabs" {
                        standard_options =
                            standard_options.with_tabs_mode(api::extensions::TabsMode::Aria);
                    }
                    host.enable_standard(extension, standard_options)
                        .map_err(|e| option_error("extensions", e.to_string()))?;
                }
            }
        }
        enable_member_renderers(host, &names, selection)?;
    }
    Ok(())
}

const CITE: &str = "carve.cite";

/// The bundle of `carve.references` with the renderer of `carve.cite` only.
/// `enable_standard` cannot give that renderer to a bundle it registered.
fn references_with_cite_renderer() -> api::extensions::Bundle {
    let citations = || api::extensions::citations(api::extensions::CitationsOptions::default());
    let mut bundle = citations();
    // The bundle declares `carve.cite` first, then `carve.references`.
    bundle.extensions.truncate(1);
    let bare = citations().without_renderers();
    bundle
        .extensions
        .extend(bare.extensions.into_iter().skip(1));
    bundle
}

/// C2-X-072: `renderers` may name a member that an enabled extension brought,
/// such as `carve.term` of `carve.glossary`.
fn enable_member_renderers(
    host: &mut api::Carve,
    names: &[String],
    selection: &RendererSelection,
) -> Result<(), JsValue> {
    // `carve.references` brings `carve.cite` with its renderer already.
    let references = names.iter().any(|name| name == "carve.references");
    let members = selection
        .standard
        .keys()
        .filter(|name| !names.contains(name) && !(references && *name == CITE));
    for name in members {
        let options = api::StandardOptions::new().with_renderer(true);
        name.parse::<api::StandardExtension>()
            .and_then(|member| host.enable_standard(member, options))
            .map_err(|e| option_error("renderers", e.to_string()))?;
    }
    Ok(())
}

fn register_transforms(
    host: &mut api::Carve,
    transforms: &JsValue,
    context: &Arc<Mutex<HostContext>>,
) -> Result<(), JsValue> {
    if transforms.is_undefined() || transforms.is_null() {
        return Ok(());
    }
    let list = transforms
        .dyn_ref::<js_sys::Array>()
        .ok_or_else(|| option_error("transforms", "transforms must be a list of functions"))?;
    for (index, item) in list.iter().enumerate() {
        let callback = function(&item)
            .ok_or_else(|| option_error("transforms", "transforms must be a list of functions"))?;
        let extension = Extension::new(ExtensionDeclaration::new(
            format!("host.transform.{index}"),
            "1",
        ))
        .with_transform(HostFunction {
            callback,
            context: Arc::clone(context),
        });
        host.register_extension(extension)
            .map_err(|e| option_error("transforms", e.to_string()))?;
    }
    Ok(())
}

#[wasm_bindgen(typescript_custom_section)]
const TS_HOST_RENDER: &str = r#"
/** A host renderer: one function for both channels, or one per channel. */
export type HostRenderer =
  | ((node: any) => string)
  | { interactive?: (node: any) => string; static?: (node: any) => string; version?: string };
/** `mode` for `carve.tabs` and `carve.codeGroup`, the others for `carve.smartQuotes`. */
export interface StandardRendererOptions {
  mode?: string;
  locale?: string;
  openDoubleQuote?: string;
  closeDoubleQuote?: string;
  openSingleQuote?: string;
  closeSingleQuote?: string;
}
export interface HostRenderOptions {
  [option: string]: unknown;
  renderers?: Record<string, "standard" | { standard: StandardRendererOptions } | HostRenderer>;
  transforms?: Array<(tree: any) => any>;
}
export interface HostRenderResult {
  html: string;
  diagnostics: any[];
  suppressedDiagnostics: number;
}
export function toHtmlWithRenderers(source: string, options?: HostRenderOptions | null): HostRenderResult;
"#;

/// Render with host renderers and transforms. Returns `{ html, diagnostics,
/// suppressedDiagnostics }`.
#[wasm_bindgen(js_name = toHtmlWithRenderers, skip_typescript)]
pub fn to_html_with_renderers(source: &str, options: Option<JsValue>) -> Result<JsValue, JsValue> {
    let options = match options {
        Some(value) if value.is_object() => value,
        Some(value) if !(value.is_null() || value.is_undefined()) => {
            return Err(option_error("options", "options must be an object"))
        }
        _ => Object::new().into(),
    };
    let (options, includes) = crate::host_includes::split(options)?;
    let options = Object::assign(&Object::new(), options.unchecked_ref::<Object>());
    let renderers = take(&options, "renderers")?;
    let transforms = take(&options, "transforms")?;
    let json = crate::js_object::options(options.into())?;
    let map = json
        .as_object()
        .ok_or_else(|| option_error("options", "options must be an object"))?;
    let selection = select_renderers(&renderers);

    // The engine's own option reader checks the JSON options, so this call
    // refuses what `render` refuses, with the same error.
    let mut check = map.clone();
    // A refused selection stays in the request as an invalid value, so the
    // engine reports the options in its own order.
    let standard = selection.as_ref().map_or(Value::Bool(false), |selection| {
        Value::Object(selection.standard.clone())
    });
    check.insert("renderers".into(), standard);
    let checked = crate::run(json!({"call": "render", "source": "", "options": check}));
    let selection = match (checked, selection) {
        (Err(error), Err(own)) => {
            let option = Reflect::get(&error, &"option".into())?;
            let named = option == "renderers" && renderers.is_object();
            return Err(if named { own } else { error });
        }
        (Err(error), _) | (_, Err(error)) => return Err(error),
        (Ok(_), Ok(selection)) => selection,
    };

    let mut opts = read_options(map)?;
    opts.includes = includes;

    let mut host = api::Carve::new();
    enable_extensions(&mut host, map.get("extensions"), &selection)?;
    for extension in selection.host_extensions {
        host.register_extension(extension)
            .map_err(|e| option_error("renderers", e.to_string()))?;
    }
    register_transforms(&mut host, &transforms, &selection.context)?;

    let rendered = host
        .render_with_diagnostics(source, &opts)
        .map_err(|e| crate::error_from_response(&crate::error_fields(&e)))?;
    let result = serde_json::json!({
        "html": rendered.html,
        "diagnostics": rendered.diagnostics,
        "suppressedDiagnostics": rendered.suppressed_diagnostics,
    });
    to_js(&result)
}
