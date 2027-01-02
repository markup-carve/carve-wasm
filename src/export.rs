//! Writes a source to Markdown, plain text or ANSI from the parsed document.
//! Tree JSON would read the document again, with less room for nesting.

use carve::api::{self, Profile, UrlPolicy};
use carve::export::{
    AnsiExportOptions, CommonExportOptions, MarkdownExportOptions, PlainTextExportOptions,
};
use serde_json::{json, Map, Value};
use wasm_bindgen::prelude::*;

pub fn write(source: &str, target: &str, options: &Value) -> Result<String, JsValue> {
    let tree = api::parse(source, &api::ParseOptions::default()).map_err(error)?;
    // `write` of an empty tree refuses the options `write` refuses, so the
    // readers below meet valid values only.
    let empty =
        json!({"type": "document", "astVersion": "3.0", "srcByteLength": 0, "children": []});
    crate::run(json!({"call": "write", "tree": empty, "target": target, "options": options}))?;

    let host = host(options).map_err(error)?;
    let common = common(options);
    let written = match target {
        "markdown" => {
            let mut export = MarkdownExportOptions::default();
            export.common = common;
            export.heading_shift = options["headingShift"]
                .as_u64()
                .and_then(|shift| u8::try_from(shift).ok())
                .filter(|shift| *shift > 0);
            export.social = options["social"].as_object().map(social);
            export.roundtrip = flag(options, "roundtrip").filter(|on| *on);
            host.write_to(target, &tree, &export)
        }
        "plain" => {
            let mut export = PlainTextExportOptions::default();
            export.common = common;
            host.write_to(target, &tree, &export)
        }
        _ => {
            let mut export = AnsiExportOptions::default();
            export.common = common;
            host.write_to(target, &tree, &export)
        }
    };
    written.map(|result| result.output).map_err(error)
}

fn error(e: api::Error) -> JsValue {
    crate::error_from_response(&crate::error_fields(&e))
}

fn flag(options: &Value, name: &str) -> Option<bool> {
    options[name].as_bool()
}

fn common(options: &Value) -> CommonExportOptions {
    let mut out = CommonExportOptions::default();
    out.max_losses = options["maxLosses"]
        .as_u64()
        .and_then(|limit| usize::try_from(limit).ok())
        .unwrap_or(usize::MAX);
    out.smart_typography = flag(options, "smartTypography").unwrap_or(out.smart_typography);
    out.strict_losses = flag(options, "strictLosses").unwrap_or(out.strict_losses);
    if let Some(profile) = options["profile"]
        .as_str()
        .and_then(|name| name.parse::<Profile>().ok())
    {
        out.profile = profile;
    }
    let schemes = |name: &str| {
        let list = options["urlPolicy"][name].as_array()?.iter();
        Some(list.filter_map(Value::as_str).map(str::to_string).collect())
    };
    if let Some(deny) = schemes("deny") {
        out.url_policy = UrlPolicy::Deny(deny);
    } else if let Some(allow) = schemes("allow") {
        out.url_policy = UrlPolicy::Allow(allow);
    }
    out
}

fn social(fields: &Map<String, Value>) -> api::Social {
    let text = |name: &str| fields.get(name)?.as_str().map(str::to_string);
    let mut out = api::Social::default();
    out.mention_url = text("mentionUrl");
    out.tag_url = text("tagUrl");
    out
}

/// The document is parsed without extensions, so `carve.smartQuotes` is the
/// one extension the writers read: its quotes are theirs (C2-X-075).
fn host(options: &Value) -> Result<api::Carve, api::Error> {
    const NAME: &str = "carve.smartQuotes";
    let mut host = api::Carve::new();
    let enabled = options["extensions"].as_array();
    if enabled.is_some_and(|names| names.iter().any(|name| name == NAME)) {
        let renderer = &options["renderers"][NAME];
        if let Some(quotes) = renderer["standard"].as_object() {
            host.register(api::extensions::smart_quotes(smart_quotes(quotes)))?;
        } else {
            let options = api::StandardOptions::new().with_renderer(!renderer.is_null());
            host.enable_standard(NAME.parse()?, options)?;
        }
    }
    Ok(host)
}

pub fn smart_quotes(standard: &Map<String, Value>) -> api::extensions::SmartQuotesOptions {
    let glyph = |name: &str| standard.get(name)?.as_str().map(str::to_string);
    let mut options = api::extensions::SmartQuotesOptions::default();
    options.locale = glyph("locale");
    options.open_double_quote = glyph("openDoubleQuote");
    options.close_double_quote = glyph("closeDoubleQuote");
    options.open_single_quote = glyph("openSingleQuote");
    options.close_single_quote = glyph("closeSingleQuote");
    options
}
