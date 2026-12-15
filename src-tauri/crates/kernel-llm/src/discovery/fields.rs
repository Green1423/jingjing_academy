//! JSON pointer helpers shared by model entry parsing and effort inference.

use serde_json::Value;

pub(super) fn extract_u64(entry: &Value, pointers: &[&str]) -> Option<u64> {
    for ptr in pointers {
        if let Some(v) = entry.pointer(ptr).and_then(Value::as_u64) {
            if v > 0 {
                return Some(v);
            }
        }
    }
    None
}

pub(super) fn extract_str<'a>(entry: &'a Value, pointers: &[&str]) -> Option<&'a str> {
    for ptr in pointers {
        if let Some(s) = entry.pointer(ptr).and_then(Value::as_str) {
            let t = s.trim();
            if !t.is_empty() {
                return Some(t);
            }
        }
    }
    None
}
