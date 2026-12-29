//! Decode one bounded streamed upload chunk from a Tauri IPC request body.
//!
//! Desktop WebViews use custom-protocol `fetch` IPC and deliver raw bytes via
//! [`InvokeBody::Raw`]. Android WebViews do not expose POST request bodies to
//! `shouldInterceptRequest`, so Tauri always routes Android IPC through
//! `postMessage` JSON ([`InvokeBody::Json`]). Supporting both raw binary bodies
//! and bounded per-chunk base64 JSON keeps desktop zero-overhead while allowing
//! arbitrarily large files to stream on Android without whole-file base64.

use base64::Engine;
use serde_json::Value;
use tauri::ipc::InvokeBody;

pub(super) fn decode_ipc_chunk(
    body: &InvokeBody,
    max_bytes: usize,
    label: &str,
) -> Result<Vec<u8>, String> {
    match body {
        InvokeBody::Raw(chunk) => {
            if chunk.is_empty() {
                return Err(format!("{label}分块不能为空"));
            }
            if chunk.len() > max_bytes {
                return Err(format!("{label}分块过大（上限 {max_bytes} 字节）"));
            }
            Ok(chunk.clone())
        }
        InvokeBody::Json(value) => decode_json_chunk(value, max_bytes, label),
    }
}

fn decode_json_chunk(value: &Value, max_bytes: usize, label: &str) -> Result<Vec<u8>, String> {
    if let Some(b64) = value
        .as_object()
        .and_then(|obj| obj.get("chunkBase64"))
        .and_then(Value::as_str)
        .or_else(|| value.as_str())
    {
        if b64.is_empty() {
            return Err(format!("{label}分块不能为空"));
        }
        // Reject oversized base64 strings before allocating a decode buffer.
        let max_encoded_len = max_bytes.div_ceil(3) * 4;
        if b64.len() > max_encoded_len {
            return Err(format!("{label}分块过大（上限 {max_bytes} 字节）"));
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|_| format!("无效的{label}分块数据"))?;
        if bytes.is_empty() {
            return Err(format!("{label}分块不能为空"));
        }
        if bytes.len() > max_bytes {
            return Err(format!("{label}分块过大（上限 {max_bytes} 字节）"));
        }
        return Ok(bytes);
    }

    // Fallback when a WebView falls back to postMessage after passing a raw
    // ArrayBuffer/Uint8Array (serialized by Tauri's JS shim as a u8 array).
    if let Some(items) = value.as_array() {
        if items.is_empty() {
            return Err(format!("{label}分块不能为空"));
        }
        if items.len() > max_bytes {
            return Err(format!("{label}分块过大（上限 {max_bytes} 字节）"));
        }
        let mut bytes = Vec::with_capacity(items.len());
        for item in items {
            let Some(byte) = item.as_u64().and_then(|n| u8::try_from(n).ok()) else {
                return Err(format!("无效的{label}分块数据"));
            };
            bytes.push(byte);
        }
        return Ok(bytes);
    }

    Err(format!("缺少{label}分块"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn decodes_raw_binary_chunks_with_bounds() {
        let body = InvokeBody::Raw(vec![1, 2, 3, 4]);
        assert_eq!(decode_ipc_chunk(&body, 8, "附件").unwrap(), vec![1, 2, 3, 4]);
        assert!(decode_ipc_chunk(&InvokeBody::Raw(vec![]), 8, "附件").is_err());
        assert!(decode_ipc_chunk(&InvokeBody::Raw(vec![0u8; 9]), 8, "附件").is_err());
    }

    #[test]
    fn decodes_android_base64_json_object_and_string_chunks() {
        let payload: Vec<u8> = (0..=255).collect();
        let encoded = base64::engine::general_purpose::STANDARD.encode(&payload);
        let obj_body = InvokeBody::Json(json!({ "chunkBase64": encoded }));
        assert_eq!(decode_ipc_chunk(&obj_body, 512, "附件").unwrap(), payload);

        let str_body = InvokeBody::Json(Value::String(encoded));
        assert_eq!(decode_ipc_chunk(&str_body, 512, "笔记本").unwrap(), payload);
    }

    #[test]
    fn rejects_oversized_invalid_or_empty_base64_chunks() {
        let oversized = base64::engine::general_purpose::STANDARD.encode([7u8; 9]);
        let err = decode_ipc_chunk(&InvokeBody::Json(json!({ "chunkBase64": oversized })), 8, "附件")
            .unwrap_err();
        assert!(err.contains("过大"));

        assert!(decode_ipc_chunk(&InvokeBody::Json(json!({ "chunkBase64": "" })), 8, "附件").is_err());
        assert!(
            decode_ipc_chunk(&InvokeBody::Json(json!({ "chunkBase64": "not*base64!" })), 8, "附件")
                .is_err()
        );
        assert!(decode_ipc_chunk(&InvokeBody::Json(json!({})), 8, "附件").is_err());
    }

    #[test]
    fn decodes_postmessage_byte_array_fallback_and_validates_elements() {
        let body = InvokeBody::Json(json!([0, 37, 80, 68, 70, 255]));
        assert_eq!(
            decode_ipc_chunk(&body, 8, "附件").unwrap(),
            vec![0, 37, 80, 68, 70, 255]
        );
        assert!(decode_ipc_chunk(&InvokeBody::Json(json!([256])), 8, "附件").is_err());
        assert!(decode_ipc_chunk(&InvokeBody::Json(json!([-1])), 8, "附件").is_err());
        assert!(decode_ipc_chunk(&InvokeBody::Json(json!([1, 2, 3, 4, 5])), 4, "附件").is_err());
        assert!(decode_ipc_chunk(&InvokeBody::Json(json!([])), 8, "附件").is_err());
    }
}
