//! Shared tool argument helpers.

use super::ToolError;
use serde_json::Value;

pub(super) fn req_str(args: &Value, key: &str) -> Result<String, ToolError> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ToolError::InvalidArgs(format!("Missing string argument `{key}`")))
}
