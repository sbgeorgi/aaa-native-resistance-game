//! Shared IPC protocol definitions for `tide.exe` <-> `tidebridge.exe`.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// One runner per name. With another `TIDE_PIPE` (and other ports) a second checkout runs its own beside it.
pub fn pipe_name() -> String {
    format!(r"\\.\pipe\{}", std::env::var("TIDE_PIPE").unwrap_or_else(|_| "tide-bridge".into()))
}
pub const MAX_SLOTS: usize = 16;
pub const DEFAULT_UPSTREAM_PORT: u16 = 3344;
pub const DEFAULT_PROXY_PORT: u16 = 3345;
pub const DEFAULT_WS_PORT: u16 = 3346;
pub const DEFAULT_CDP_PORT: u16 = 9444;
pub const MAX_PIPE_MSG: usize = 8 * 1024 * 1024;
pub const DEFAULT_LEASE_TTL_MS: u64 = 10 * 60 * 1000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PipeRequest {
    #[serde(default)]
    pub slot: Option<usize>,
    pub cmd: String,
    #[serde(default)]
    pub args: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PipeResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl PipeResponse {
    pub fn ok(data: Value) -> Self {
        Self {
            ok: true,
            data: Some(data),
            error: None,
        }
    }

    pub fn err(msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            data: None,
            error: Some(msg.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlotSnapshot {
    pub slot: usize,
    pub leased: bool,
    pub owner: String,
    pub mode: String,
    pub quality: String,
    pub width: u32,
    pub height: u32,
    pub frame_seq: u64,
    pub idle_ms: u64,
}

pub fn encode_json_line<T: Serialize>(v: &T) -> Vec<u8> {
    let mut buf = serde_json::to_vec(v).unwrap_or_else(|_| b"{\"ok\":false,\"error\":\"encode\"}".to_vec());
    buf.push(b'\n');
    buf
}

pub fn decode_pipe_request(line: &str) -> Result<PipeRequest, String> {
    serde_json::from_str::<PipeRequest>(line.trim()).map_err(|e| format!("bad request: {e}"))
}

pub fn decode_pipe_response(line: &str) -> Result<PipeResponse, String> {
    serde_json::from_str::<PipeResponse>(line.trim()).map_err(|e| format!("bad response: {e}"))
}

/// Split CLI args on standalone `,` tokens for comma-chained commands.
pub fn split_chains(args: &[String]) -> Vec<Vec<String>> {
    let mut out = Vec::new();
    let mut cur = Vec::new();
    for a in args {
        if a == "," {
            if !cur.is_empty() {
                out.push(cur);
                cur = Vec::new();
            }
        } else {
            cur.push(a.clone());
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

/// Parse `WxH` viewport string (clamped to sane bounds 320..=2560 x 240..=1440).
pub fn parse_viewport(s: &str) -> Result<(u32, u32), String> {
    let (ws, hs) = s
        .split_once('x')
        .or_else(|| s.split_once('X'))
        .ok_or_else(|| format!("invalid viewport '{s}', expected WxH"))?;
    let w: u32 = ws.trim().parse().map_err(|_| format!("invalid width in '{s}'"))?;
    let h: u32 = hs.trim().parse().map_err(|_| format!("invalid height in '{s}'"))?;
    if !(320..=2560).contains(&w) || !(240..=1440).contains(&h) {
        return Err(format!("viewport {w}x{h} out of range (320..2560 x 240..1440)"));
    }
    Ok((w, h))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn pipe_roundtrip() {
        let req = PipeRequest {
            slot: Some(3),
            cmd: "step".into(),
            args: json!({"frames": 10, "dt": 0.01667}),
        };
        let line = String::from_utf8(encode_json_line(&req)).unwrap();
        let decoded = decode_pipe_request(&line).unwrap();
        assert_eq!(decoded.slot, Some(3));
        assert_eq!(decoded.cmd, "step");
        assert_eq!(decoded.args["frames"], 10);

        let resp = PipeResponse::ok(json!({"fps": 144}));
        let rline = String::from_utf8(encode_json_line(&resp)).unwrap();
        let rdec = decode_pipe_response(&rline).unwrap();
        assert!(rdec.ok);
        assert_eq!(rdec.data.unwrap()["fps"], 144);
    }

    #[test]
    fn chain_splitting() {
        let args: Vec<String> = ["step", "10", ",", "shot", "a.jpg", ",", "state"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let chains = split_chains(&args);
        assert_eq!(chains.len(), 3);
        assert_eq!(chains[0], vec!["step", "10"]);
        assert_eq!(chains[1], vec!["shot", "a.jpg"]);
        assert_eq!(chains[2], vec!["state"]);
    }

    #[test]
    fn viewport_parsing() {
        assert_eq!(parse_viewport("1280x720").unwrap(), (1280, 720));
        assert_eq!(parse_viewport("390X844").unwrap(), (390, 844));
        assert!(parse_viewport("bad").is_err());
        assert!(parse_viewport("100x100").is_err());
    }
}
