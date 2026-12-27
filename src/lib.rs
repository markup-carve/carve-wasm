//! Browser and Node binding for the Carve 0.2 JSON call boundary.

use serde_json::{json, Value};
use wasm_bindgen::prelude::*;

#[cfg(feature = "includes")]
mod host_includes;
#[cfg(all(feature = "reports", feature = "includes", feature = "other-renderers"))]
mod host_render;
#[cfg(feature = "prosemirror")]
mod prosemirror;
#[cfg(feature = "ast-json")]
mod session;
#[cfg(feature = "source-patches")]
mod source_patch;

fn input_options(options: Option<JsValue>) -> Result<Value, JsValue> {
    match options {
        None => Ok(json!({})),
        Some(value) if value.is_null() || value.is_undefined() => Ok(json!({})),
        Some(value) => {
            let parsed: Value = serde_wasm_bindgen::from_value(value)
                .map_err(|e| option_error("options", &format!("invalid options: {e}")))?;
            if !parsed.is_object() {
                return Err(option_error("options", "options must be an object"));
            }
            Ok(parsed)
        }
    }
}

fn error_from_response(error: &Value) -> JsValue {
    let message = error
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or("Carve call failed");
    let exception = js_sys::Error::new(message);
    set_error_fields(&exception, error);
    exception.into()
}

/// The error row of C2-T-080 on a JS exception: every field but the message.
fn set_error_fields(exception: &JsValue, error: &Value) {
    for (name, value) in error.as_object().into_iter().flatten() {
        if name != "message" && !value.is_null() {
            let field = value_to_js(value).unwrap_or(JsValue::UNDEFINED);
            let _ = js_sys::Reflect::set(exception, &name.as_str().into(), &field);
        }
    }
}

fn error_fields(error: &carve::api::Error) -> Value {
    use carve::api::Error;
    let mut fields = json!({
        "name": error.spec_name(),
        "category": error.category().as_str(),
        "status": error.category().status(),
        "message": error.to_string(),
        "path": error.path(),
        "reason": error.reason(),
    });
    match error {
        Error::Option { option, .. } => fields["option"] = json!(option),
        Error::Input { profile, limit, .. } => {
            fields["profile"] = json!(profile.as_str());
            fields["limit"] = json!(limit);
        }
        Error::Render { diagnostics, .. } | Error::Write { diagnostics, .. } => {
            fields["diagnostics"] = json!(diagnostics);
        }
        _ => {}
    }
    fields
}

/// A `TypeError` with the fields of `CarveOptionError`, for an option value the
/// binding refuses before the engine sees it.
fn option_error(option: &str, message: &str) -> JsValue {
    let exception = js_sys::TypeError::new(message);
    set_error_fields(
        &exception,
        &error_fields(&carve::api::Error::option(option, message)),
    );
    exception.into()
}

#[cfg(any(
    feature = "other-renderers",
    feature = "html-import",
    feature = "reports"
))]
fn unavailable(error: &JsValue) -> bool {
    js_sys::Reflect::get(error, &JsValue::from_str("message"))
        .ok()
        .and_then(|value| value.as_string())
        .is_some_and(|message| message.contains("not available in this engine yet"))
}

fn run(request: Value) -> Result<Value, JsValue> {
    respond(&carve::api::json::call(&request.to_string()))
}

/// Reads JSON the engine wrote. The engine bounds its nesting at 200 levels a
/// tree, which is deeper in JSON than the default limit of `serde_json`.
fn engine_json(text: &str) -> serde_json::Result<Value> {
    let mut reader = serde_json::Deserializer::from_str(text);
    reader.disable_recursion_limit();
    let value = serde::Deserialize::deserialize(&mut reader)?;
    reader.end()?;
    Ok(value)
}

/// The JSON nesting a tree object may have. Keep it equal to the limit the
/// engine's tree reader has on wasm.
#[cfg(any(
    feature = "ast-json",
    feature = "includes",
    feature = "other-renderers",
    feature = "reports"
))]
const TREE_DEPTH: usize = 1250;

/// Converts a tree object without recursion, reading each value once. An object
/// nested past the limit or inside itself is refused as the engine refuses it.
#[cfg(any(
    feature = "ast-json",
    feature = "includes",
    feature = "other-renderers",
    feature = "reports"
))]
fn tree_value(tree: JsValue) -> Result<Value, JsValue> {
    let ancestors = js_sys::Set::new(&JsValue::UNDEFINED);
    let mut open: Vec<OpenValue> = Vec::new();
    let mut next = tree;
    loop {
        let mut done = match OpenValue::new(&next) {
            Some(_) if open.len() == TREE_DEPTH || ancestors.has(&next) => {
                return Err(too_deep());
            }
            Some(value) => {
                ancestors.add(&next);
                open.push(value);
                None
            }
            None => Some(leaf_value(next)?),
        };
        next = loop {
            let Some(parent) = open.last_mut() else {
                return Ok(done.unwrap_or(Value::Null));
            };
            if let Some(value) = done.take() {
                parent.put(value);
            }
            if let Some(member) = parent.members.next() {
                break parent.enter(member)?;
            }
            ancestors.delete(&parent.source);
            done = open.pop().map(|closed| closed.value);
        };
    }
}

#[cfg(any(
    feature = "ast-json",
    feature = "includes",
    feature = "other-renderers",
    feature = "reports"
))]
fn too_deep() -> JsValue {
    error_from_response(&json!({
        "name": "CarveTreeError",
        "category": "ast-json-invalid",
        "status": 2,
        "message": "/: JSON nesting exceeds the reader bound",
        "path": "",
        "reason": "too-deep",
    }))
}

#[cfg(any(
    feature = "ast-json",
    feature = "includes",
    feature = "other-renderers",
    feature = "reports"
))]
fn leaf_value<T: serde::de::DeserializeOwned>(value: JsValue) -> Result<T, JsValue> {
    serde_wasm_bindgen::from_value(value)
        .map_err(|e| js_sys::TypeError::new(&format!("invalid tree: {e}")).into())
}

/// An array or object whose members are being converted.
#[cfg(any(
    feature = "ast-json",
    feature = "includes",
    feature = "other-renderers",
    feature = "reports"
))]
struct OpenValue {
    source: JsValue,
    members: js_sys::ArrayIntoIter,
    key: String,
    value: Value,
}

#[cfg(any(
    feature = "ast-json",
    feature = "includes",
    feature = "other-renderers",
    feature = "reports"
))]
impl OpenValue {
    /// `None` for a value without members.
    fn new(source: &JsValue) -> Option<Self> {
        let (members, value) = if js_sys::Array::is_array(source) {
            (js_sys::Array::from(source), json!([]))
        } else if let Some(map) = source.dyn_ref::<js_sys::Map>() {
            (js_sys::Array::from(&map.entries()), json!({}))
        } else if !source.is_object()
            || source.has_type::<js_sys::ArrayBuffer>()
            || js_sys::Symbol::iterator().js_in(source)
        {
            return None;
        } else {
            (js_sys::Object::entries(source.unchecked_ref()), json!({}))
        };
        Some(Self {
            source: source.clone(),
            members: members.into_iter(),
            key: String::new(),
            value,
        })
    }

    /// The value of a member; an object member is a pair with its key.
    fn enter(&mut self, member: JsValue) -> Result<JsValue, JsValue> {
        if self.value.is_array() {
            return Ok(member);
        }
        let pair: js_sys::Array = member.unchecked_into();
        self.key = leaf_value(pair.get(0))?;
        Ok(pair.get(1))
    }

    fn put(&mut self, member: Value) {
        match &mut self.value {
            Value::Array(items) => items.push(member),
            Value::Object(fields) => {
                fields.insert(std::mem::take(&mut self.key), member);
            }
            _ => {}
        }
    }
}

fn respond(response: &str) -> Result<Value, JsValue> {
    let result: Value = engine_json(response)
        .map_err(|e| js_sys::Error::new(&format!("invalid engine response: {e}")))?;
    if let Some(error) = result.get("error") {
        return Err(error_from_response(error));
    }
    result
        .get("ok")
        .cloned()
        .ok_or_else(|| js_sys::Error::new("engine response has no result").into())
}

#[cfg(not(feature = "includes"))]
fn source_call(name: &str, source: &str, options: Option<JsValue>) -> Result<Value, JsValue> {
    run(json!({"call": name, "source": source, "options": input_options(options)?}))
}

/// A host resolver in `includes` goes to the engine beside the JSON request.
#[cfg(feature = "includes")]
fn source_call(name: &str, source: &str, options: Option<JsValue>) -> Result<Value, JsValue> {
    let (options, includes) = match options {
        Some(options) => {
            let (options, includes) = host_includes::split(options)?;
            (Some(options), includes)
        }
        None => (None, None),
    };
    let request = json!({"call": name, "source": source, "options": input_options(options)?});
    match includes {
        Some(includes) => respond(&carve::api::json::call_with_includes(
            &request.to_string(),
            includes,
        )),
        None => run(request),
    }
}

#[cfg(any(feature = "ast-json", feature = "includes", feature = "lint"))]
fn field(value: Value, name: &str) -> Result<JsValue, JsValue> {
    value_to_js(value.get(name).unwrap_or(&Value::Null))
}

fn value_to_js(value: &Value) -> Result<JsValue, JsValue> {
    js_sys::JSON::parse(&value.to_string())
}

fn text_field(value: Value, name: &str) -> Result<String, JsValue> {
    value
        .get(name)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| js_sys::Error::new(&format!("engine result has no {name}")).into())
}

/// Pass a 0.2 request to the Rust engine and return its JSON response unchanged.
/// This supports every engine call, including future calls at a newer pin.
#[cfg(feature = "ast-json")]
#[wasm_bindgen(js_name = call)]
pub fn call(request: &str) -> String {
    carve::api::json::call(request)
}

/// Parse source to a 0.2 tree.
#[cfg(feature = "ast-json")]
#[wasm_bindgen(js_name = parse)]
pub fn parse(source: &str, options: Option<JsValue>) -> Result<JsValue, JsValue> {
    field(source_call("parse", source, options)?, "tree")
}

#[cfg(feature = "ast-json")]
#[wasm_bindgen(js_name = parseWithDiagnostics)]
pub fn parse_with_diagnostics(source: &str, options: Option<JsValue>) -> Result<JsValue, JsValue> {
    value_to_js(&source_call("parseWithDiagnostics", source, options)?)
}

#[cfg(feature = "ast-json")]
#[wasm_bindgen(js_name = parseWithLayout)]
pub fn parse_with_layout(source: &str, options: Option<JsValue>) -> Result<JsValue, JsValue> {
    value_to_js(&source_call("parseWithLayout", source, options)?)
}

/// Render source to HTML. The engine's 0.2 default refuses raw HTML.
#[wasm_bindgen(js_name = render)]
pub fn render(source: &str, options: Option<JsValue>) -> Result<String, JsValue> {
    text_field(source_call("render", source, options)?, "html")
}

#[cfg(feature = "reports")]
#[wasm_bindgen(js_name = renderWithDiagnostics)]
pub fn render_with_diagnostics(source: &str, options: Option<JsValue>) -> Result<JsValue, JsValue> {
    value_to_js(&source_call("renderWithDiagnostics", source, options)?)
}

#[cfg(feature = "lint")]
#[wasm_bindgen(js_name = lint)]
pub fn lint(source: &str, options: Option<JsValue>) -> Result<JsValue, JsValue> {
    field(source_call("lint", source, options)?, "diagnostics")
}

#[cfg(feature = "ast-json")]
#[wasm_bindgen(js_name = renderTree)]
pub fn render_tree(tree: JsValue, options: Option<JsValue>) -> Result<String, JsValue> {
    let tree = tree_value(tree)?;
    text_field(
        run(json!({"call": "render", "tree": tree, "options": input_options(options)?}))?,
        "html",
    )
}

#[cfg(feature = "ast-json")]
#[wasm_bindgen(js_name = encodeTree)]
pub fn encode_tree(tree: JsValue) -> Result<String, JsValue> {
    let tree = tree_value(tree)?;
    text_field(run(json!({"call": "encodeTree", "tree": tree}))?, "json")
}

#[cfg(feature = "ast-json")]
#[wasm_bindgen(js_name = decodeTree)]
pub fn decode_tree(tree_json: &str) -> Result<JsValue, JsValue> {
    field(
        run(json!({"call": "decodeTree", "json": tree_json}))?,
        "tree",
    )
}

#[cfg(feature = "ast-json")]
#[wasm_bindgen(js_name = migrateTree)]
pub fn migrate_tree(tree: JsValue) -> Result<JsValue, JsValue> {
    let tree = tree_value(tree)?;
    value_to_js(&run(json!({"call": "migrateTree", "tree": tree}))?)
}

#[cfg(feature = "includes")]
#[wasm_bindgen(js_name = includeDependencies)]
pub fn include_dependencies(tree: JsValue, file: Option<String>) -> Result<JsValue, JsValue> {
    let tree = tree_value(tree)?;
    field(
        run(json!({"call": "includeDependencies", "tree": tree, "file": file}))?,
        "dependencies",
    )
}

/// The 1-based inclusive content lines `{ start, end }` of `@region:name` with
/// the engine's marker rules. `mode` is `"carve"` or `"code"`, which also reads
/// the source-comment markers. An empty region has `end === start - 1`. A
/// missing region or a malformed or unmatched marker throws an
/// `IncludeRegionError` whose `rule` is `include-region-invalid`.
#[cfg(feature = "includes")]
#[wasm_bindgen(js_name = selectIncludeRegion, unchecked_return_type = "IncludeRegion")]
pub fn select_include_region(
    source: &str,
    name: &str,
    #[wasm_bindgen(unchecked_param_type = "IncludeRegionMode")] mode: &str,
) -> Result<JsValue, JsValue> {
    let code = match mode {
        "carve" => false,
        "code" => true,
        other => {
            return Err(js_sys::TypeError::new(&format!(
                "carve: unknown region mode {other:?} (expected \"carve\" or \"code\")"
            ))
            .into())
        }
    };
    let mut options = carve::api::RegionOptions::default();
    options.code = code;
    match carve::api::include_region(source, name, &options) {
        Ok(region) => value_to_js(&json!({"start": region.start, "end": region.end})),
        Err(reason) => {
            let error = js_sys::Error::new(&format!("Include region \"{name}\" {reason}."));
            error.set_name("IncludeRegionError");
            let _ = js_sys::Reflect::set(&error, &"rule".into(), &"include-region-invalid".into());
            Err(error.into())
        }
    }
}

#[cfg(feature = "includes")]
#[wasm_bindgen(typescript_custom_section)]
const TS_INCLUDE_REGION: &str = r#"
export type IncludeRegionMode = "carve" | "code";
/** 1-based inclusive content lines; an empty region has `end === start - 1`. */
export interface IncludeRegion {
  start: number;
  end: number;
}
export interface IncludeRegionError extends Error {
  name: "IncludeRegionError";
  rule: "include-region-invalid";
}
"#;

/// Route every output target through the 0.2 writer registry.
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = write)]
pub fn write(tree: JsValue, target: &str, options: Option<JsValue>) -> Result<String, JsValue> {
    let tree = tree_value(tree)?;
    let response = run(
        json!({"call": "write", "tree": tree, "target": target, "options": input_options(options)?}),
    );
    match response {
        Ok(value) => text_field(value, "output"),
        Err(error)
            if unavailable(&error) && ["carve", "markdown", "plain", "ansi"].contains(&target) =>
        {
            Err(js_sys::Error::new(&format!("{target} writer not available yet")).into())
        }
        Err(error) => Err(error),
    }
}

#[cfg(feature = "reports")]
#[wasm_bindgen(js_name = writeWithDiagnostics)]
pub fn write_with_diagnostics(
    tree: JsValue,
    target: &str,
    options: Option<JsValue>,
) -> Result<JsValue, JsValue> {
    let tree = tree_value(tree)?;
    match run(
        json!({"call": "writeWithDiagnostics", "tree": tree, "target": target, "options": input_options(options)?}),
    ) {
        Ok(value) => value_to_js(&value),
        Err(error) if unavailable(&error) => {
            Err(js_sys::Error::new(&format!("{target} writer not available yet")).into())
        }
        Err(error) => Err(error),
    }
}

#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = format)]
pub fn format(source: &str, options: Option<JsValue>) -> Result<String, JsValue> {
    match source_call("format", source, options) {
        Ok(value) => text_field(value, "source"),
        Err(error) if unavailable(&error) => {
            Err(js_sys::Error::new("carve writer not available yet").into())
        }
        Err(error) => Err(error),
    }
}

#[cfg(feature = "reports")]
#[wasm_bindgen(js_name = formatWithDiagnostics)]
pub fn format_with_diagnostics(source: &str, options: Option<JsValue>) -> Result<JsValue, JsValue> {
    match source_call("formatWithDiagnostics", source, options) {
        Ok(value) => value_to_js(&value),
        Err(error) if unavailable(&error) => {
            Err(js_sys::Error::new("carve writer not available yet").into())
        }
        Err(error) => Err(error),
    }
}

#[wasm_bindgen(js_name = toHtml)]
pub fn to_html(source: &str) -> Result<String, JsValue> {
    render(source, None)
}

#[wasm_bindgen(js_name = toHtmlWithOptions)]
pub fn to_html_with_options(source: &str, options: Option<JsValue>) -> Result<String, JsValue> {
    render(source, options)
}

#[cfg(feature = "other-renderers")]
fn target_source(source: &str, target: &str, options: Option<JsValue>) -> Result<String, JsValue> {
    let tree = source_call("parse", source, None)?;
    let response = run(
        json!({"call": "write", "tree": tree["tree"], "target": target, "options": input_options(options)?}),
    );
    match response {
        Ok(value) => text_field(value, "output"),
        Err(error) if unavailable(&error) => {
            Err(js_sys::Error::new(&format!("{target} writer not available yet")).into())
        }
        Err(error) => Err(error),
    }
}

#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = toMarkdown)]
pub fn to_markdown(source: &str) -> Result<String, JsValue> {
    target_source(source, "markdown", None)
}
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = toMarkdownWithOptions)]
pub fn to_markdown_with_options(source: &str, options: Option<JsValue>) -> Result<String, JsValue> {
    target_source(source, "markdown", options)
}
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = toPlainText)]
pub fn to_plain_text(source: &str) -> Result<String, JsValue> {
    target_source(source, "plain", None)
}
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = toPlainTextWithOptions)]
pub fn to_plain_text_with_options(
    source: &str,
    options: Option<JsValue>,
) -> Result<String, JsValue> {
    target_source(source, "plain", options)
}
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = toAnsi)]
pub fn to_ansi(source: &str) -> Result<String, JsValue> {
    target_source(source, "ansi", None)
}
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = toAnsiWithOptions)]
pub fn to_ansi_with_options(source: &str, options: Option<JsValue>) -> Result<String, JsValue> {
    target_source(source, "ansi", options)
}
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = toCarve)]
pub fn to_carve(source: &str) -> Result<String, JsValue> {
    format(source, None)
}
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = toCarveWithOptions)]
pub fn to_carve_with_options(source: &str, options: Option<JsValue>) -> Result<String, JsValue> {
    format(source, options)
}

#[cfg(all(feature = "source-patches", feature = "other-renderers"))]
#[wasm_bindgen(js_name = toCarvePatch)]
pub fn to_carve_patch(source: &str) -> Result<JsValue, JsValue> {
    let formatted = format(source, None)?;
    serde_wasm_bindgen::to_value(&source_patch::create(
        source,
        &formatted,
        source_patch::SourceEditKind::Formatting,
        "canonical-format",
    ))
    .map_err(|e| js_sys::Error::new(&e.to_string()).into())
}

#[cfg(feature = "other-renderers")]
const STANDARD_EXTENSIONS: &[&str] = &[
    "carve.autolink",
    "carve.externalLinks",
    "carve.headingNumbers",
    "carve.headingPermalinks",
    "carve.headingReference",
    "carve.linkPolicy",
    "carve.toc",
    "carve.tocPlacement",
    "carve.cite",
    "carve.codeCallouts",
    "carve.codeGroup",
    "carve.colorSwatch",
    "carve.details",
    "carve.fencedRender.abc",
    "carve.fencedRender.chart",
    "carve.fencedRender.d2",
    "carve.fencedRender.dot",
    "carve.fencedRender.graphviz",
    "carve.fencedRender.mermaid",
    "carve.fencedRender.plantuml",
    "carve.fencedRender.puml",
    "carve.fencedRender.vega-lite",
    "carve.fencedRender.wavedrom",
    "carve.glossary",
    "carve.imgFence.image",
    "carve.imgFence.img",
    "carve.index",
    "carve.indexTerm",
    "carve.inlineFootnotesToParentheses",
    "carve.listTable",
    "carve.mathBlock",
    "carve.references",
    "carve.semanticSpan",
    "carve.smartQuotes",
    "carve.spoiler",
    "carve.spoilerBlock",
    "carve.tab",
    "carve.tabNormalize",
    "carve.tabs",
    "carve.term",
    "carve.wiki",
];

/// The standard extensions the `extensions` option enables by name (C2-X-039).
/// Host extensions take host code, which the JSON boundary has no form for.
#[cfg(feature = "other-renderers")]
#[wasm_bindgen(js_name = extensions)]
pub fn extensions() -> Result<JsValue, JsValue> {
    value_to_js(&json!(STANDARD_EXTENSIONS))
}

#[cfg(feature = "html-import")]
#[wasm_bindgen(js_name = importDocument)]
pub fn import_document(
    source: &str,
    format: &str,
    options: Option<JsValue>,
) -> Result<JsValue, JsValue> {
    let result = run(json!({
        "call": "importDocument",
        "source": source,
        "from": format,
        "options": input_options(options)?,
    }));
    match result {
        Ok(value) => value_to_js(&value),
        Err(error) if unavailable(&error) => Err(js_sys::Error::new(&format!(
            "importDocument not available yet for {format}"
        ))
        .into()),
        Err(error) => Err(error),
    }
}

#[cfg(feature = "source-patches")]
#[wasm_bindgen(js_name = createSourcePatch)]
pub fn create_source_patch(
    source: &str,
    replacement: &str,
    kind: &str,
    code: &str,
) -> Result<JsValue, JsValue> {
    let kind = match kind {
        "formatting" => source_patch::SourceEditKind::Formatting,
        "syntax-migration" => source_patch::SourceEditKind::SyntaxMigration,
        "quick-fix" => source_patch::SourceEditKind::QuickFix,
        "refactor" => source_patch::SourceEditKind::Refactor,
        _ => return Err(js_sys::TypeError::new("unknown source patch edit kind").into()),
    };
    if code.is_empty() {
        return Err(js_sys::TypeError::new("source patch code must not be empty").into());
    }
    serde_wasm_bindgen::to_value(&source_patch::create(source, replacement, kind, code))
        .map_err(|e| js_sys::Error::new(&e.to_string()).into())
}

#[cfg(feature = "source-patches")]
#[wasm_bindgen(js_name = applySourcePatch)]
pub fn apply_source_patch(source: &str, patch: JsValue) -> Result<String, JsValue> {
    let patch: source_patch::SourcePatch = serde_wasm_bindgen::from_value(patch)
        .map_err(|e| js_sys::TypeError::new(&format!("invalid source patch: {e}")))?;
    source_patch::apply(source, &patch).map_err(|e| js_sys::Error::new(&e.to_string()).into())
}

#[wasm_bindgen(js_name = version)]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg(all(test, feature = "ast-json"))]
mod tests {
    use super::*;
    #[test]
    fn json_boundary_renders_and_parses() {
        let html: Value =
            serde_json::from_str(&call(r#"{"call":"render","source":"a *b*"}"#)).unwrap();
        assert_eq!(html["ok"]["html"], "<p>a <strong>b</strong></p>");
        let tree: Value =
            serde_json::from_str(&call(r##"{"call":"parse","source":"# H"}"##)).unwrap();
        assert_eq!(tree["ok"]["tree"]["type"], "document");
    }
}
