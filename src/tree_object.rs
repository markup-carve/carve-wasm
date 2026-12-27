//! Reads a tree a host passes as a JavaScript object.

use serde_json::{json, Value};
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;

/// The JSON nesting a tree object may have. Keep it equal to the limit the
/// engine's tree reader has on wasm.
const TREE_DEPTH: usize = 1250;

/// Converts a tree object without recursion, reading each value once. An object
/// nested past the limit or inside itself is refused as the engine refuses it.
pub fn to_value(tree: JsValue) -> Result<Value, JsValue> {
    let ancestors = js_sys::Set::new(&JsValue::UNDEFINED);
    let mut open: Vec<OpenValue> = Vec::new();
    let mut next = tree;
    loop {
        let mut done = if !has_members(&next) {
            Some(leaf_value(next)?)
        } else if open.len() == TREE_DEPTH || ancestors.has(&next) {
            return Err(too_deep());
        } else {
            ancestors.add(&next);
            open.push(OpenValue::new(next));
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

fn too_deep() -> JsValue {
    crate::error_from_response(&json!({
        "name": "CarveTreeError",
        "category": "ast-json-invalid",
        "status": 2,
        "message": "/: JSON nesting exceeds the reader bound",
        "path": "",
        "reason": "too-deep",
    }))
}

fn leaf_value<T: serde::de::DeserializeOwned>(value: JsValue) -> Result<T, JsValue> {
    serde_wasm_bindgen::from_value(value)
        .map_err(|e| js_sys::TypeError::new(&format!("invalid tree: {e}")).into())
}

/// Whether the conversion enters a value: an array, a `Map` or a plain object.
fn has_members(value: &JsValue) -> bool {
    js_sys::Array::is_array(value)
        || value.has_type::<js_sys::Map>()
        || (value.is_object()
            && !value.has_type::<js_sys::ArrayBuffer>()
            && !js_sys::Symbol::iterator().js_in(value))
}

/// An array or object whose members are being converted.
struct OpenValue {
    source: JsValue,
    members: js_sys::ArrayIntoIter,
    key: String,
    value: Value,
}

impl OpenValue {
    fn new(source: JsValue) -> Self {
        let (members, value) = if js_sys::Array::is_array(&source) {
            (source.clone().unchecked_into(), json!([]))
        } else if source.has_type::<js_sys::Map>() {
            (js_sys::Array::from(&source), json!({}))
        } else {
            (js_sys::Object::entries(source.unchecked_ref()), json!({}))
        };
        Self {
            source,
            members: members.into_iter(),
            key: String::new(),
            value,
        }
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
