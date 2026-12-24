//! Persistent hardware-GPU headless Chrome / headless_shell launcher and minimal CDP client.
//! Binds to RTX 4060 via ANGLE D3D11 on `headless_shell.exe` (falls back to `chrome.exe`).

use crate::win::JobGuard;
use crate::ws::{ws_recv_frame, ws_send_client_frame, OP_TEXT};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn find_browser_exe() -> Option<(PathBuf, &'static str)> {
    if let Some(exe) = std::env::var_os("TIDE_BROWSER").map(PathBuf::from) {
        let kind = if exe.file_stem().is_some_and(|n| n.to_string_lossy().contains("headless")) { "headless_shell" } else { "chrome" };
        return exe.is_file().then_some((exe, kind));
    }
    let dirs = ["USERPROFILE", "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"];
    [
        (r".claude\chrome-shell\headless_shell.exe", "headless_shell"),
        (r"Google\Chrome\Application\chrome.exe", "chrome"),
        (r"Microsoft\Edge\Application\msedge.exe", "edge"),
    ]
    .into_iter()
    .flat_map(|(path, kind)| dirs.iter().filter_map(move |d| Some((PathBuf::from(std::env::var_os(d)?).join(path), kind))))
    .find(|(exe, _)| exe.is_file())
}

fn http_get_json(port: u16, path: &str) -> io::Result<Value> {
    let mut s = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_secs(2))?;
    let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
    let req = format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    s.write_all(req.as_bytes())?;
    let mut raw = Vec::with_capacity(4096);
    let mut tmp = [0u8; 4096];
    let mut header_end: Option<usize> = None;
    let mut content_len: Option<usize> = None;
    loop {
        match s.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&tmp[..n]);
                if header_end.is_none() {
                    if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        header_end = Some(pos + 4);
                        let hdr = String::from_utf8_lossy(&raw[..pos]);
                        for line in hdr.lines() {
                            if let Some((k, v)) = line.split_once(':') {
                                if k.trim().eq_ignore_ascii_case("content-length") {
                                    content_len = v.trim().parse::<usize>().ok();
                                }
                            }
                        }
                    }
                }
                if let (Some(he), Some(cl)) = (header_end, content_len) {
                    if raw.len() >= he + cl {
                        break;
                    }
                }
            }
            Err(_) => break,
        }
    }
    let split = header_end.ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "no http header end"))?;
    let body = match content_len {
        Some(cl) if raw.len() >= split + cl => &raw[split..split + cl],
        _ => &raw[split..],
    };
    serde_json::from_slice(body)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, format!("json err: {e}")))
}

fn ws_client_connect(port: u16, ws_path: &str) -> io::Result<TcpStream> {
    let mut s = TcpStream::connect(("127.0.0.1", port))?;
    let _ = s.set_nodelay(true);
    let _ = s.set_read_timeout(Some(Duration::from_secs(60)));
    let key = STANDARD.encode(b"tidebridge-cdp-0");
    let req = format!(
        "GET {ws_path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    s.write_all(req.as_bytes())?;
    let mut buf = Vec::with_capacity(1024);
    let mut tmp = [0u8; 512];
    loop {
        let n = s.read(&mut tmp)?;
        if n == 0 {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "cdp handshake eof"));
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            s.set_read_timeout(None)?; // a quiet browser is not a lost one
            return Ok(s);
        }
    }
}

pub struct CdpClient {
    pub browser_pid: u32,
    pub browser_kind: String,
    #[allow(dead_code)]
    pub port: u16,
    child: Mutex<Option<Child>>,
    writer: Mutex<Option<TcpStream>>,
    next_id: AtomicU32,
    pending: Arc<Mutex<HashMap<u32, mpsc::Sender<Value>>>>,
    logs: Arc<Mutex<Vec<String>>>,
    crashed: Arc<AtomicBool>,
    alive: Arc<AtomicBool>,
}

impl CdpClient {
    pub fn launch(
        cdp_port: u16,
        profile_dir: &Path,
        target_url: &str,
        software: bool,
        job: Option<&JobGuard>,
    ) -> io::Result<Arc<Self>> {
        let (exe, kind) = find_browser_exe()
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no headless_shell or chrome found"))?;
        let _ = std::fs::create_dir_all(profile_dir);

        let mut cmd = Command::new(&exe);
        if kind == "chrome" || kind == "edge" {
            cmd.arg("--headless=new");
        }
        cmd.args([
            format!("--remote-debugging-port={cdp_port}"),
            "--remote-debugging-address=127.0.0.1".into(),
            format!("--user-data-dir={}", profile_dir.display()),
            "--no-first-run".into(),
            "--no-default-browser-check".into(),
            "--disable-extensions".into(),
            "--disable-background-timer-throttling".into(),
            "--disable-backgrounding-occluded-windows".into(),
            "--disable-renderer-backgrounding".into(),
            "--disable-hang-monitor".into(),
            "--disable-ipc-flooding-protection".into(),
            "--disable-breakpad".into(),
            "--disable-crash-reporter".into(),
            "--mute-audio".into(),
            "--disable-audio-output".into(),
            "--window-size=2560,1440".into(),
        ]);
        if software {
            cmd.args(["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader"]);
        } else {
            // Verified: binds NVIDIA GeForce RTX 4060 Laptop GPU on headless_shell.exe
            cmd.args([
                "--use-gl=angle",
                "--use-angle=d3d11",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--disable-gpu-vsync",
                "--force_high_performance_gpu", // installed Chrome picks the weaker GPU of a laptop
            ]);
        }
        cmd.arg(target_url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd.spawn()?;
        let pid = child.id();
        if let Some(j) = job {
            j.assign_pid(pid);
        }

        // Wait for DevTools /json/list
        let deadline = Instant::now() + Duration::from_secs(20);
        let connect = || {
            let ws_path = loop {
            if let Ok(v) = http_get_json(cdp_port, "/json/list") {
                if let Some(arr) = v.as_array() {
                    if let Some(page) = arr.iter().find(|t| t["type"] == "page") {
                        if let Some(url) = page["webSocketDebuggerUrl"].as_str() {
                            if let Some(idx) = url.find("/devtools/") {
                                break url[idx..].to_string();
                            }
                        }
                    }
                }
            }
            if Instant::now() > deadline {
                return Err(io::Error::new(io::ErrorKind::TimedOut, "CDP /json/list timeout"));
            }
            thread::sleep(Duration::from_millis(80));
        };

            let stream = ws_client_connect(cdp_port, &ws_path)?;
            let reader = stream.try_clone()?;
            Ok((stream, reader))
        };
        let (stream, reader_stream) = connect().inspect_err(|_: &io::Error| {
            let _ = child.kill();
            let _ = child.wait();
        })?;

        let pending: Arc<Mutex<HashMap<u32, mpsc::Sender<Value>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let logs: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::with_capacity(256)));
        let crashed = Arc::new(AtomicBool::new(false));
        let alive = Arc::new(AtomicBool::new(true));

        let client = Arc::new(Self {
            browser_pid: pid,
            browser_kind: kind.to_string(),
            port: cdp_port,
            child: Mutex::new(Some(child)),
            writer: Mutex::new(Some(stream)),
            next_id: AtomicU32::new(1),
            pending: Arc::clone(&pending),
            logs: Arc::clone(&logs),
            crashed: Arc::clone(&crashed),
            alive: Arc::clone(&alive),
        });

        // Reader thread
        thread::spawn(move || {
            let mut rs = reader_stream;
            while let Ok((op, payload)) = ws_recv_frame(&mut rs) {
                if op == 0x8 {
                    break;
                }
                if op != OP_TEXT {
                    continue;
                }
                let Ok(v) = serde_json::from_slice::<Value>(&payload) else {
                    continue;
                };
                if let Some(id) = v["id"].as_u64() {
                    if let Some(tx) = pending.lock().unwrap().remove(&(id as u32)) {
                        let _ = tx.send(v);
                    }
                } else if let Some(method) = v["method"].as_str() {
                    match method {
                        "Inspector.targetCrashed" => {
                            crashed.store(true, Ordering::Relaxed);
                            push_log(&logs, "[CRASH] Inspector.targetCrashed".into());
                        }
                        "Runtime.exceptionThrown" => {
                            let desc = v["params"]["exceptionDetails"]["exception"]["description"]
                                .as_str()
                                .or_else(|| v["params"]["exceptionDetails"]["text"].as_str())
                                .unwrap_or("exception");
                            push_log(&logs, format!("[EXCEPTION] {desc}"));
                        }
                        "Runtime.consoleAPICalled" => {
                            let kind = v["params"]["type"].as_str().unwrap_or("log");
                            if kind == "error" || kind == "warning" {
                                let text = v["params"]["args"]
                                    .as_array()
                                    .map(|a| {
                                        a.iter()
                                            .map(|x| {
                                                x["value"]
                                                    .as_str()
                                                    .map(|s| s.to_string())
                                                    .unwrap_or_else(|| x["description"].as_str().unwrap_or("").to_string())
                                            })
                                            .collect::<Vec<_>>()
                                            .join(" ")
                                    })
                                    .unwrap_or_default();
                                push_log(&logs, format!("[{kind}] {text}"));
                            }
                        }
                        _ => {}
                    }
                }
            }
            alive.store(false, Ordering::Relaxed);
        });

        // Enable console, exception & crash events
        let _ = client.call("Runtime.enable", json!({}), Duration::from_secs(3));
        let _ = client.call("Inspector.enable", json!({}), Duration::from_secs(3));
        let _ = client.call("Emulation.setFocusEmulationEnabled", json!({"enabled": true}), Duration::from_secs(3));
        Ok(client)
    }

    pub fn call(&self, method: &str, params: Value, timeout: Duration) -> io::Result<Value> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        self.pending.lock().unwrap().insert(id, tx);
        let msg = json!({
            "id": id,
            "method": method,
            "params": params,
        });
        let raw = serde_json::to_vec(&msg).unwrap();
        {
            let mut wg = self.writer.lock().unwrap();
            let s = wg
                .as_mut()
                .ok_or_else(|| io::Error::new(io::ErrorKind::NotConnected, "cdp closed"))?;
            if let Err(e) = ws_send_client_frame(s, OP_TEXT, &raw) {
                self.pending.lock().unwrap().remove(&id);
                return Err(e);
            }
        }
        match rx.recv_timeout(timeout) {
            Ok(v) => {
                if let Some(err) = v.get("error") {
                    Err(io::Error::new(io::ErrorKind::Other, format!("cdp error: {err}")))
                } else {
                    Ok(v.get("result").cloned().unwrap_or(Value::Null))
                }
            }
            Err(_) => {
                self.pending.lock().unwrap().remove(&id);
                Err(io::Error::new(io::ErrorKind::TimedOut, format!("cdp timeout: {method}")))
            }
        }
    }

    pub fn capture_clip(&self, x: f64, y: f64, w: f64, h: f64, format: &str, quality: u8) -> io::Result<Vec<u8>> {
        let mut params = json!({
            "format": format,
            "fromSurface": true,
            "captureBeyondViewport": true,
            "clip": { "x": x, "y": y, "width": w, "height": h, "scale": 1 }
        });
        if format == "jpeg" {
            params["quality"] = json!(quality);
        }
        let res = self.call("Page.captureScreenshot", params, Duration::from_secs(20))?;
        let b64 = res["data"]
            .as_str()
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "missing screenshot data"))?;
        STANDARD
            .decode(b64)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, format!("base64 err: {e}")))
    }

    pub fn emulate(
        &self,
        touch: Option<bool>,
        pointer: Option<&str>,
        reduced_motion: Option<bool>,
        reset: bool,
    ) -> io::Result<Value> {
        let calls = build_emulate_calls(touch, pointer, reduced_motion, reset);
        let mut applied = Vec::with_capacity(calls.len());
        for (method, params) in calls {
            self.call(method, params.clone(), Duration::from_secs(5))?;
            applied.push(json!({"method": method, "params": params}));
        }
        Ok(json!({"applied": applied}))
    }

    pub fn logs_tail(&self, n: usize) -> Vec<String> {
        let lg = self.logs.lock().unwrap();
        let start = lg.len().saturating_sub(n);
        lg[start..].to_vec()
    }

    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::Relaxed) && !self.crashed.load(Ordering::Relaxed)
    }

    pub fn shutdown(&self) {
        if let Some(s) = self.writer.lock().unwrap().take() {
            let _ = s.shutdown(std::net::Shutdown::Both);
        }
        if let Some(mut c) = self.child.lock().unwrap().take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}

pub fn build_emulate_calls(
    touch: Option<bool>,
    pointer: Option<&str>,
    reduced_motion: Option<bool>,
    reset: bool,
) -> Vec<(&'static str, Value)> {
    let mut out = Vec::new();
    if reset {
        out.push((
            "Emulation.setTouchEmulationEnabled",
            json!({"enabled": false}),
        ));
        out.push(("Emulation.setEmulatedMedia", json!({"features": []})));
        return out;
    }
    if let Some(enabled) = touch {
        let params = if enabled {
            json!({"enabled": true, "maxTouchPoints": 5})
        } else {
            json!({"enabled": false})
        };
        out.push(("Emulation.setTouchEmulationEnabled", params));
    }
    let mut features = Vec::new();
    if let Some(p) = pointer {
        features.push(json!({"name": "pointer", "value": p}));
    }
    if let Some(rm) = reduced_motion {
        features.push(json!({
            "name": "prefers-reduced-motion",
            "value": if rm { "reduce" } else { "no-preference" }
        }));
    }
    if !features.is_empty() {
        out.push(("Emulation.setEmulatedMedia", json!({"features": features})));
    }
    out
}

fn push_log(logs: &Mutex<Vec<String>>, line: String) {
    let mut g = logs.lock().unwrap();
    if g.len() >= 500 {
        g.drain(0..100);
    }
    g.push(line);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quiet_browser_stays_connected() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let server = thread::spawn(move || {
            let (mut c, _) = l.accept().unwrap();
            let _ = c.read(&mut [0u8; 1024]);
            c.write_all(b"HTTP/1.1 101 Switching Protocols\r\n\r\n").unwrap();
        });
        let s = ws_client_connect(port, "/devtools/page/x").unwrap();
        server.join().unwrap();
        assert_eq!(s.read_timeout().unwrap(), None);
    }

    #[test]
    fn emulate_payload_touch_and_media() {
        let calls = build_emulate_calls(Some(true), Some("coarse"), Some(true), false);
        assert_eq!(calls.len(), 2);
        assert_eq!(calls[0].0, "Emulation.setTouchEmulationEnabled");
        assert_eq!(calls[0].1["enabled"], true);
        assert_eq!(calls[0].1["maxTouchPoints"], 5);
        assert_eq!(calls[1].0, "Emulation.setEmulatedMedia");
        let feats = calls[1].1["features"].as_array().unwrap();
        assert_eq!(feats.len(), 2);
        assert_eq!(feats[0]["name"], "pointer");
        assert_eq!(feats[0]["value"], "coarse");
        assert_eq!(feats[1]["name"], "prefers-reduced-motion");
        assert_eq!(feats[1]["value"], "reduce");
    }

    #[test]
    fn emulate_payload_reset() {
        let calls = build_emulate_calls(Some(true), Some("coarse"), None, true);
        assert_eq!(calls.len(), 2);
        assert_eq!(calls[0].1["enabled"], false);
        assert_eq!(calls[1].1["features"].as_array().unwrap().len(), 0);
    }
}
