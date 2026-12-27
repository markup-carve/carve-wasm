//! Reads a tree or options a host passes as a JavaScript object.

use serde_json::{json, Value};
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;

/// The JSON nesting an object may have. Keep it equal to the limit the
/// engine's tree reader has on wasm.
const DEPTH: usize = 1000;

enum Refused {
    /// Nested past the limit, or inside itself.
    TooDeep,
    Invalid(serde_wasm_bindgen::Error),
}

/// A tree object, refused as the engine refuses it when it is too deep.
#[cfg(any(
    feature = "ast-json",
    feature = "includes",
    feature = "other-renderers",
    feature = "reports"
))]
pub fn tree(value: JsValue) -> Result<Value, JsValue> {
    to_value(value).map_err(|refused| match refused {
        Refused::TooDeep => crate::error_from_response(&json!({
            "name": "CarveTreeError",
            "category": "ast-json-invalid",
            "status": 2,
            "message": "/: JSON nesting exceeds the reader bound",
            "path": "",
            "reason": "too-deep",
        })),
        Refused::Invalid(e) => js_sys::TypeError::new(&format!("invalid tree: {e}")).into(),
    })
}

pub fn options(value: JsValue) -> Result<Value, JsValue> {
    to_value(value).map_err(|refused| {
        let why = match refused {
            Refused::TooDeep => "nested too deeply or inside themselves".to_string(),
            Refused::Invalid(e) => e.to_string(),
        };
        crate::option_error("options", &format!("invalid options: {why}"))
    })
}

/// Converts an object without recursion, reading each value once.
fn to_value(root: JsValue) -> Result<Value, Refused> {
    let ancestors = js_sys::Set::new(&JsValue::UNDEFINED);
    let mut open: Vec<OpenValue> = Vec::new();
    let mut next = root;
    loop {
        let mut done = if !has_members(&next) {
            Some(serde_wasm_bindgen::from_value(next).map_err(Refused::Invalid)?)
        } else if open.len() == DEPTH || ancestors.has(&next) {
            return Err(Refused::TooDeep);
        } else {
            ancestors.add(&next);
            open.push(OpenValue::new(next)?);
            None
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

/// Whether the conversion enters a value: an array, a `Map` or a plain object.
fn has_members(value: &JsValue) -> bool {
    js_sys::Array::is_array(value)
        || value.has_type::<js_sys::Map>()
        || (value.is_object()
            && !value.has_type::<js_sys::ArrayBuffer>()
            && !js_sys::Symbol::iterator().js_in(value))
}

#[wasm_bindgen]
extern "C" {
    /// `js_sys::Array::from` does not catch what a `Map` iterator throws.
    #[wasm_bindgen(catch, js_namespace = Array, js_name = from)]
    fn array_from(value: &JsValue) -> Result<js_sys::Array, JsValue>;
}

/// An array or object whose members are being converted.
struct OpenValue {
    source: JsValue,
    members: js_sys::ArrayIntoIter,
    key: String,
    value: Value,
}

impl OpenValue {
    fn new(source: JsValue) -> Result<Self, Refused> {
        let (members, value) = if js_sys::Array::is_array(&source) {
            (source.clone().unchecked_into(), json!([]))
        } else if source.has_type::<js_sys::Map>() {
            let pairs = array_from(&source).map_err(|e| Refused::Invalid(e.into()))?;
            (pairs, json!({}))
        } else {
            (js_sys::Object::entries(source.unchecked_ref()), json!({}))
        };
        Ok(Self {
            source,
            members: members.into_iter(),
            key: String::new(),
            value,
        })
    }

    /// The value of a member; an object member is a pair with its key.
    fn enter(&mut self, member: JsValue) -> Result<JsValue, Refused> {
        if self.value.is_array() {
            return Ok(member);
        }
        let pair: js_sys::Array = member.unchecked_into();
        self.key = serde_wasm_bindgen::from_value(pair.get(0)).map_err(Refused::Invalid)?;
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
