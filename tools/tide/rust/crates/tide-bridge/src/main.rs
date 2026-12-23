#![windows_subsystem = "windows"]

mod cdp;
mod proxy;
mod slots;
mod win;
mod ws;

use cdp::CdpClient;
use proxy::start_proxy_server;
use serde_json::{json, Value};
use slots::SlotPool;
use std::collections::HashMap;
use std::env;
use std::ffi::OsStr;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::FromRawHandle;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tide_proto::{
    decode_pipe_request, encode_json_line, PipeResponse, DEFAULT_CDP_PORT, DEFAULT_PROXY_PORT,
    DEFAULT_UPSTREAM_PORT, DEFAULT_WS_PORT, MAX_PIPE_MSG, MAX_SLOTS, PIPE_NAME,
};
use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{FlushFileBuffers, PIPE_ACCESS_DUPLEX};
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_READMODE_BYTE, PIPE_TYPE_BYTE,
    PIPE_WAIT,
};
use ws::{decode_binary_shot, ws_accept_key, ws_recv_frame, ws_send_server_frame, OP_BINARY, OP_CLOSE, OP_PING, OP_PONG, OP_TEXT};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;
const ERROR_PIPE_CONNECTED: u32 = 535;

enum HostReply {
    Json(Value),
    Binary { seq: u64, bytes: Vec<u8> },
}

struct HostLink {
    writer: Mutex<Option<TcpStream>>,
    pending: Arc<Mutex<HashMap<u32, mpsc::Sender<HostReply>>>>,
    next_id: AtomicU32,
    connected: Arc<AtomicBool>,
    hello: Mutex<Value>,
    /// slots with a scene loaded, one bit each
    open: AtomicU32,
}

impl HostLink {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            writer: Mutex::new(None),
            pending: Arc::new(Mutex::new(HashMap::new())),
            next_id: AtomicU32::new(1),
            connected: Arc::new(AtomicBool::new(false)),
            hello: Mutex::new(Value::Null),
            open: AtomicU32::new(0),
        })
    }

    fn is_connected(&self) -> bool {
        self.connected.load(Ordering::Relaxed)
    }

    fn hello_json(&self) -> Value {
        self.hello.lock().unwrap().clone()
    }

    fn request(&self, slot: Option<usize>, cmd: &str, args: Value, timeout: Duration) -> Result<HostReply, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        self.pending.lock().unwrap().insert(id, tx);
        let msg = json!({
            "id": id,
            "slot": slot.unwrap_or(0),
            "cmd": cmd,
            "args": args,
        });
        let raw = serde_json::to_vec(&msg).unwrap();
        {
            let mut wg = self.writer.lock().unwrap();
            let s = wg.as_mut().ok_or_else(|| "host websocket not connected".to_string())?;
            if let Err(e) = ws_send_server_frame(s, OP_TEXT, &raw) {
                self.pending.lock().unwrap().remove(&id);
                return Err(format!("ws send error: {e}"));
            }
        }
        match rx.recv_timeout(timeout) {
            Ok(rep) => Ok(rep),
            Err(_) => {
                self.pending.lock().unwrap().remove(&id);
                Err(format!("host timeout waiting for '{cmd}'"))
            }
        }
    }

    fn start_server(self: Arc<Self>, ws_port: u16) -> std::io::Result<()> {
        let listener = TcpListener::bind(("127.0.0.1", ws_port))?;
        thread::spawn(move || {
            for incoming in listener.incoming().flatten() {
                let _ = incoming.set_nodelay(true);
                let link = Arc::clone(&self);
                thread::spawn(move || {
                    let _ = link.handle_ws_conn(incoming);
                });
            }
        });
        Ok(())
    }

    fn handle_ws_conn(&self, mut stream: TcpStream) -> std::io::Result<()> {
        let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
        let mut buf = Vec::with_capacity(2048);
        let mut tmp = [0u8; 2048];
        let head_end = loop {
            let n = stream.read(&mut tmp)?;
            if n == 0 {
                return Ok(());
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                break pos + 4;
            }
        };
        let head = String::from_utf8_lossy(&buf[..head_end]);
        let mut ws_key = "";
        for line in head.lines() {
            if let Some((k, v)) = line.split_once(':') {
                if k.trim().eq_ignore_ascii_case("sec-websocket-key") {
                    ws_key = v.trim();
                }
            }
        }
        if ws_key.is_empty() {
            let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
            return Ok(());
        }
        let accept = ws_accept_key(ws_key);
        let resp = format!(
            "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n"
        );
        stream.write_all(resp.as_bytes())?;
        stream.flush()?;

        // Long read timeout for active host socket
        let _ = stream.set_read_timeout(None);
        let mut reader = stream.try_clone()?;
        {
            *self.writer.lock().unwrap() = Some(stream);
            self.connected.store(true, Ordering::Relaxed);
        }

        loop {
            let Ok((op, payload)) = ws_recv_frame(&mut reader) else {
                break;
            };
            match op {
                OP_CLOSE => break,
                OP_PING => {
                    if let Some(w) = self.writer.lock().unwrap().as_mut() {
                        let _ = ws_send_server_frame(w, OP_PONG, &payload);
                    }
                }
                OP_TEXT => {
                    let Ok(v) = serde_json::from_slice::<Value>(&payload) else {
                        continue;
                    };
                    if v["type"] == "HELLO" {
                        *self.hello.lock().unwrap() = v;
                        self.open.store(0, Ordering::Relaxed); // a page that (re)started has no scenes
                        continue;
                    }
                    if let Some(id) = v["id"].as_u64() {
                        if let Some(tx) = self.pending.lock().unwrap().remove(&(id as u32)) {
                            let _ = tx.send(HostReply::Json(v));
                        }
                    }
                }
                OP_BINARY => {
                    if let Some((req_id, seq, img)) = decode_binary_shot(&payload) {
                        if let Some(tx) = self.pending.lock().unwrap().remove(&req_id) {
                            let _ = tx.send(HostReply::Binary {
                                seq,
                                bytes: img.to_vec(),
                            });
                        }
                    }
                }
                _ => {}
            }
        }

        self.connected.store(false, Ordering::Relaxed);
        *self.writer.lock().unwrap() = None;
        self.pending.lock().unwrap().clear();
        Ok(())
    }
}

struct Bridge {
    #[allow(dead_code)]
    repo: PathBuf,
    slots: SlotPool,
    /// held while slots open, one caller at a time, so each sees what the last one took
    ramp: Mutex<()>,
    /// the browser's MB when one slot was open
    base_mb: AtomicU64,
    host: Arc<HostLink>,
    cdp: Mutex<Option<Arc<CdpClient>>>,
    dom_shot_lock: Mutex<()>,
    next_child: Mutex<Option<Child>>,
    #[allow(dead_code)]
    job: Option<win::JobGuard>,
    shutdown: AtomicBool,
    upstream_port: u16,
    proxy_port: u16,
    ws_port: u16,
    cdp_port: u16,
    boot_ms: AtomicU64,
    started_at: u64,
}

impl Bridge {
    /// (slots open, MB they added since the first, MB free, MB in the machine)
    fn memory(&self) -> (u64, u64, u64, u64) {
        let sm = win::sample_sysmem();
        let mb = self.cdp.lock().unwrap().as_ref().map_or(0, |c| win::sample_process_tree(c.browser_pid).priv_mb);
        let open = self.host.open.load(Ordering::Relaxed).count_ones() as u64;
        if open <= 1 {
            self.base_mb.store(mb, Ordering::Relaxed);
        }
        (open, mb.saturating_sub(self.base_mb.load(Ordering::Relaxed)), sm.avail_phys_mb.min(sm.free_commit_mb), sm.total_phys_mb)
    }

    /// Before a command that loads a scene in the slots of `want`: waits up to 30 s until those not open yet fit in memory. Keep the guard until
    /// the command is done.
    fn admit(&self, want: u32) -> Result<Option<std::sync::MutexGuard<'_, ()>>, String> {
        let missing = || want & !self.host.open.load(Ordering::Relaxed);
        if missing() == 0 {
            return Ok(None);
        }
        let deadline = Instant::now() + Duration::from_secs(30);
        let guard = self.ramp.lock().unwrap();
        loop {
            let new = missing();
            if new == 0 {
                return Ok(None); // another caller opened it meanwhile
            }
            let (open, used, free, total) = self.memory();
            if slots::fits(new.count_ones() as u64, open, used, free, total) {
                self.host.open.fetch_or(new, Ordering::Relaxed);
                return Ok(Some(guard));
            }
            if Instant::now() >= deadline {
                return Err(format!(
                    "not enough free memory for another slot: {free} MB free, {} MB of it kept for the rest of the machine, one more needs about {} MB, {open} open. Reuse an open slot, or free one: tide slot release N",
                    total / 10,
                    slots::slot_cost(open, used)
                ));
            }
            thread::sleep(Duration::from_millis(500));
        }
    }

    fn status_json(&self) -> Value {
        let sm = win::sample_sysmem();
        let (open, used, free, total) = self.memory();
        let left = (self.slots.capacity as u64).saturating_sub(open);
        let room = (1..=left).take_while(|&n| slots::fits(n, open.max(1), used, free, total)).count();
        let (browser_pid, browser_kind, browser_alive, tree) = match self.cdp.lock().unwrap().as_ref() {
            Some(c) => (
                c.browser_pid,
                c.browser_kind.clone(),
                c.is_alive(),
                win::sample_process_tree(c.browser_pid),
            ),
            None => (0, String::new(), false, win::ProcTreeMem::default()),
        };
        let hello = self.host.hello_json();
        json!({
            "pid": std::process::id(),
            "uptimeMs": win::now_unix_ms().saturating_sub(self.started_at),
            "bootMs": self.boot_ms.load(Ordering::Relaxed),
            "hostConnected": self.host.is_connected(),
            "browserPid": browser_pid,
            "browserKind": browser_kind,
            "browserAlive": browser_alive,
            "browserProcs": tree.proc_count,
            "browserWsMB": tree.ws_mb,
            "browserPrivMB": tree.priv_mb,
            "bridgeRssMB": sm.self_rss_mb,
            "bridgePrivMB": sm.self_priv_mb,
            "hostAvailMB": sm.avail_phys_mb,
            "hostTotalMB": sm.total_phys_mb,
            "ports": {
                "upstream": self.upstream_port,
                "proxy": self.proxy_port,
                "ws": self.ws_port,
                "cdp": self.cdp_port,
            },
            "gpu": hello["gpu"],
            "vendor": hello["vendor"],
            "assetsLoadMs": hello["assetsLoadMs"],
            "slotCapacity": self.slots.capacity,
            "slotsOpen": open,
            "slotsRoom": room,
            "slots": self.slots.snapshots(),
        })
    }

    fn handle_request(&self, req: tide_proto::PipeRequest) -> PipeResponse {
        match req.cmd.as_str() {
            "ping" => PipeResponse::ok(json!({"pong": true})),
            "status" => PipeResponse::ok(self.status_json()),
            "down" => {
                self.shutdown.store(true, Ordering::Relaxed);
                if let Some(c) = self.cdp.lock().unwrap().take() {
                    c.shutdown();
                }
                if let Some(mut srv) = self.next_child.lock().unwrap().take() {
                    let _ = srv.kill();
                    let _ = srv.wait();
                }
                // Schedule exit slightly after sending reply
                thread::spawn(|| {
                    thread::sleep(Duration::from_millis(80));
                    std::process::exit(0);
                });
                PipeResponse::ok(json!({"stopped": true}))
            }
            "logs" => {
                let n = req.args["n"].as_u64().unwrap_or(50) as usize;
                let lines = self
                    .cdp
                    .lock()
                    .unwrap()
                    .as_ref()
                    .map(|c| c.logs_tail(n))
                    .unwrap_or_default();
                PipeResponse::ok(json!({"logs": lines}))
            }
            "slot_acquire" => {
                let owner = req.args["owner"].as_str().unwrap_or("agent");
                let mode = req.args["mode"].as_str().unwrap_or("duel");
                let quality = req.args["quality"].as_str().unwrap_or("Balanced");
                let w = req.args["width"].as_u64().unwrap_or(1280) as u32;
                let h = req.args["height"].as_u64().unwrap_or(720) as u32;
                let Some(slot) = self.slots.acquire(owner, mode, quality, w, h) else {
                    return PipeResponse::err("no free slots available");
                };
                if self.host.is_connected() {
                    let _guard = match self.admit(1 << slot) {
                        Ok(g) => g,
                        Err(e) => {
                            self.slots.release(slot);
                            return PipeResponse::err(e);
                        }
                    };
                    let _ = self.host.request(
                        Some(slot),
                        "open",
                        json!({"mode": mode, "quality": quality, "width": w, "height": h}),
                        Duration::from_secs(30),
                    );
                }
                PipeResponse::ok(json!({"slot": slot, "mode": mode, "quality": quality, "width": w, "height": h}))
            }
            "slot_release" => {
                if req.args["all"].as_bool().unwrap_or(false) {
                    let n = self.slots.release_all();
                    self.host.open.store(0, Ordering::Relaxed);
                    if self.host.is_connected() {
                        for i in 0..n {
                            let _ = self.host.request(Some(i), "release", json!({}), Duration::from_secs(5));
                        }
                    }
                    return PipeResponse::ok(json!({"releasedAll": n}));
                }
                let slot = req.slot.unwrap_or(0);
                if self.slots.release(slot) {
                    self.host.open.fetch_and(!(1 << slot), Ordering::Relaxed);
                    if self.host.is_connected() {
                        let _ = self.host.request(Some(slot), "release", json!({}), Duration::from_secs(5));
                    }
                    PipeResponse::ok(json!({"released": slot}))
                } else {
                    PipeResponse::err(format!("invalid slot {slot}"))
                }
            }
            "slot_list" => PipeResponse::ok(json!({"slots": self.slots.snapshots()})),
            "slot_warm" => {
                let count = req.args["count"].as_u64().unwrap_or(self.slots.capacity as u64) as usize;
                let count = count.min(self.slots.capacity);
                let mut warmed = 0usize;
                for i in 0..count {
                    let Ok(_guard) = self.admit(1 << i) else { break };
                    let res = self.host.request(
                        Some(i),
                        "open",
                        json!({"mode": "duel", "quality": "Balanced", "width": 1280, "height": 720}),
                        Duration::from_secs(30),
                    );
                    if res.is_ok() {
                        warmed += 1;
                    }
                }
                PipeResponse::ok(json!({"warmed": warmed}))
            }
            "emulate" => {
                let cdp = self.cdp.lock().unwrap().clone();
                let Some(cdp) = cdp else {
                    return PipeResponse::err("CDP not available");
                };
                let reset = req.args["reset"].as_bool().unwrap_or(false);
                let touch = req.args.get("touch").and_then(|v| v.as_bool());
                let pointer = req.args.get("pointer").and_then(|v| v.as_str());
                let reduced_motion = req.args.get("reducedMotion").and_then(|v| v.as_bool());
                match cdp.emulate(touch, pointer, reduced_motion, reset) {
                    Ok(v) => PipeResponse::ok(v),
                    Err(e) => PipeResponse::err(format!("cdp emulate failed: {e}")),
                }
            }
            "shot" => self.handle_shot(req),
            other => {
                let slot = req.slot.unwrap_or(0);
                if slot >= self.slots.capacity {
                    return PipeResponse::err(format!("slot {slot} out of range (0..{})", self.slots.capacity));
                }
                if !self.host.is_connected() {
                    return PipeResponse::err("host page not connected");
                }
                // Touch slot lease clock & cache open/viewport metadata
                {
                    let mut st = self.slots.slots[slot].lock().unwrap();
                    st.touch();
                    if other == "open" || other == "viewport" {
                        if other == "open" {
                            if let Some(m) = req.args["mode"].as_str() {
                                st.mode = m.to_string();
                            }
                            if let Some(q) = req.args["quality"].as_str() {
                                st.quality = q.to_string();
                            }
                        }
                        if let Some(w) = req.args["width"].as_u64() {
                            st.width = w as u32;
                        }
                        if let Some(h) = req.args["height"].as_u64() {
                            st.height = h as u32;
                        }
                    }
                }
                let timeout = if other == "bench" {
                    Duration::from_secs(120)
                } else {
                    Duration::from_secs(45)
                };
                let mut want = 1u32 << slot;
                if other == "release" {
                    self.host.open.fetch_and(!want, Ordering::Relaxed);
                    want = 0; // frees a scene, needs no room
                }
                if other == "bench" {
                    want |= (1 << req.args["slots"].as_u64().unwrap_or(1).min(self.slots.capacity as u64)) - 1;
                }
                let _guard = match self.admit(want) {
                    Ok(g) => g,
                    Err(e) => return PipeResponse::err(e),
                };
                match self.host.request(Some(slot), other, req.args, timeout) {
                    Ok(HostReply::Json(v)) => {
                        if let Some(ok) = v["ok"].as_bool() {
                            if ok {
                                PipeResponse::ok(v.get("data").cloned().unwrap_or(Value::Null))
                            } else {
                                PipeResponse::err(v["error"].as_str().unwrap_or("host error"))
                            }
                        } else {
                            PipeResponse::ok(v)
                        }
                    }
                    Ok(HostReply::Binary { seq, bytes }) => {
                        PipeResponse::ok(json!({"seq": seq, "bytes": bytes.len()}))
                    }
                    Err(e) => PipeResponse::err(e),
                }
            }
        }
    }

    fn handle_shot(&self, req: tide_proto::PipeRequest) -> PipeResponse {
        let slot = req.slot.unwrap_or(0);
        if slot >= self.slots.capacity {
            return PipeResponse::err(format!("slot {slot} out of range"));
        }
        let out_path = req.args["path"].as_str().unwrap_or("");
        if out_path.is_empty() {
            return PipeResponse::err("shot missing output path");
        }
        let _slot_guard = match self.admit(1 << slot) {
            Ok(g) => g,
            Err(e) => return PipeResponse::err(e),
        };
        let full_page = req.args["fullPage"].as_bool().unwrap_or(false);
        let auto_dom = {
            let st = self.slots.slots[slot].lock().unwrap();
            matches!(
                st.mode.to_ascii_lowercase().as_str(),
                "landing" | "home" | "/" | "title" | "menu"
            )
        };
        let dom = req.args["dom"].as_bool().unwrap_or(false) || full_page || auto_dom;
        let fresh = req.args["fresh"].as_bool().unwrap_or(false);
        let quality = req.args["quality"].as_u64().unwrap_or(85).clamp(10, 100) as u8;
        let is_png = out_path.to_ascii_lowercase().ends_with(".png");
        let format = if is_png { "png" } else { "jpeg" };

        if dom {
            // Serialize DOM clip capture so parallel agents never contend over iframe expansion / compositor clips.
            let _guard = self.dom_shot_lock.lock().unwrap();
            let rect_rep = match self.host.request(
                Some(slot),
                "rect",
                json!({"fullPage": full_page}),
                Duration::from_secs(20),
            ) {
                Ok(HostReply::Json(v)) => v,
                Ok(_) => return PipeResponse::err("unexpected binary reply for rect"),
                Err(e) => return PipeResponse::err(e),
            };
            let d = rect_rep.get("data").unwrap_or(&rect_rep);
            let x = d["x"].as_f64().unwrap_or(0.0);
            let y = d["y"].as_f64().unwrap_or(0.0);
            let w = d["width"].as_f64().unwrap_or(0.0);
            let h = d["height"].as_f64().unwrap_or(0.0);
            if w < 10.0 || h < 10.0 {
                if full_page {
                    let _ = self.host.request(Some(slot), "rect_restore", json!({}), Duration::from_secs(5));
                }
                return PipeResponse::err("slot DOM tile not visible/mounted");
            }
            let cdp = self.cdp.lock().unwrap().clone();
            let Some(cdp) = cdp else {
                if full_page {
                    let _ = self.host.request(Some(slot), "rect_restore", json!({}), Duration::from_secs(5));
                }
                return PipeResponse::err("CDP not available");
            };
            let cap_res = cdp.capture_clip(x, y, w, h, format, quality);
            if full_page {
                let _ = self.host.request(Some(slot), "rect_restore", json!({}), Duration::from_secs(5));
            }
            match cap_res {
                Ok(bytes) => {
                    if let Err(e) = write_file_atomic(out_path, &bytes) {
                        return PipeResponse::err(format!("write shot failed: {e}"));
                    }
                    PipeResponse::ok(json!({
                        "path": out_path,
                        "bytes": bytes.len(),
                        "format": format,
                        "dom": true,
                        "fullPage": full_page,
                        "width": w.round() as u32,
                        "height": h.round() as u32,
                        "cached": false,
                    }))
                }
                Err(e) => PipeResponse::err(format!("cdp capture failed: {e}")),
            }
        } else {
            let last_seq = if fresh {
                0
            } else {
                let st = self.slots.slots[slot].lock().unwrap();
                if is_png { st.last_png_seq } else { st.last_jpg_seq }
            };
            let rep = match self.host.request(
                Some(slot),
                "shot",
                json!({
                    "format": format,
                    "quality": quality,
                    "lastSeq": last_seq,
                    "fresh": fresh,
                }),
                Duration::from_secs(30),
            ) {
                Ok(r) => r,
                Err(e) => return PipeResponse::err(e),
            };
            match rep {
                HostReply::Binary { seq, bytes } => {
                    let mut st = self.slots.slots[slot].lock().unwrap();
                    st.touch();
                    if bytes.is_empty() {
                        // UNCHANGED fast-path: reuse cached encoded image bytes
                        let cached = if is_png {
                            st.last_png.clone()
                        } else {
                            st.last_jpg.clone()
                        };
                        if let Some(cbytes) = cached {
                            drop(st);
                            if let Err(e) = write_file_atomic(out_path, &cbytes) {
                                return PipeResponse::err(format!("write cached shot failed: {e}"));
                            }
                            return PipeResponse::ok(json!({
                                "path": out_path,
                                "bytes": cbytes.len(),
                                "seq": seq,
                                "format": format,
                                "cached": true,
                            }));
                        }
                        return PipeResponse::err("UNCHANGED reply without cached image");
                    }
                    st.last_frame_seq = seq;
                    if is_png {
                        st.last_png_seq = seq;
                        st.last_png = Some(bytes.clone());
                    } else {
                        st.last_jpg_seq = seq;
                        st.last_jpg = Some(bytes.clone());
                    }
                    drop(st);
                    if let Err(e) = write_file_atomic(out_path, &bytes) {
                        return PipeResponse::err(format!("write shot failed: {e}"));
                    }
                    PipeResponse::ok(json!({
                        "path": out_path,
                        "bytes": bytes.len(),
                        "seq": seq,
                        "format": format,
                        "cached": false,
                    }))
                }
                HostReply::Json(v) => {
                    PipeResponse::err(v["error"].as_str().unwrap_or("unexpected json shot reply"))
                }
            }
        }
    }
}

fn write_file_atomic(path: &str, bytes: &[u8]) -> std::io::Result<()> {
    let p = PathBuf::from(path);
    if let Some(parent) = p.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
    fs::write(&p, bytes)
}

fn wait_port(port: u16, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(250)).is_ok() {
            return true;
        }
        thread::sleep(Duration::from_millis(120));
    }
    false
}

fn run_pipe_server(bridge: Arc<Bridge>) {
    let wide: Vec<u16> = OsStr::new(PIPE_NAME)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    while !bridge.shutdown.load(Ordering::Relaxed) {
        unsafe {
            let hp = CreateNamedPipeW(
                wide.as_ptr(),
                PIPE_ACCESS_DUPLEX,
                PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                64,
                65536,
                65536,
                0,
                std::ptr::null(),
            );
            if hp == INVALID_HANDLE_VALUE || hp.is_null() {
                thread::sleep(Duration::from_millis(25));
                continue;
            }
            let connected = ConnectNamedPipe(hp, std::ptr::null_mut());
            if connected == 0 && GetLastError() != ERROR_PIPE_CONNECTED {
                CloseHandle(hp);
                continue;
            }
            let b = Arc::clone(&bridge);
            let hp_raw = hp as usize;
            thread::spawn(move || {
                let hp = hp_raw as *mut _;
                let mut file = fs::File::from_raw_handle(hp as _);
                let mut reader = BufReader::new(file.try_clone().unwrap());
                let mut line = String::new();
                while !b.shutdown.load(Ordering::Relaxed) {
                    line.clear();
                    match reader.read_line(&mut line) {
                        Ok(0) | Err(_) => break,
                        Ok(n) if n > MAX_PIPE_MSG => {
                            let _ = file.write_all(&encode_json_line(&PipeResponse::err("message too large")));
                            break;
                        }
                        Ok(_) => {
                            let resp = match decode_pipe_request(&line) {
                                Ok(req) => b.handle_request(req),
                                Err(e) => PipeResponse::err(e),
                            };
                            if file.write_all(&encode_json_line(&resp)).is_err() {
                                break;
                            }
                            let _ = file.flush();
                        }
                    }
                }
                FlushFileBuffers(hp);
                DisconnectNamedPipe(hp);
            });
        }
    }
}

fn parse_arg(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let repo = parse_arg(&args, "--repo")
        .map(PathBuf::from)
        .unwrap_or_else(|| env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let upstream_port: u16 = parse_arg(&args, "--port")
        .and_then(|s| s.parse().ok())
        .unwrap_or(DEFAULT_UPSTREAM_PORT);
    let proxy_port: u16 = parse_arg(&args, "--proxy-port")
        .and_then(|s| s.parse().ok())
        .unwrap_or(DEFAULT_PROXY_PORT);
    let ws_port: u16 = parse_arg(&args, "--ws-port")
        .and_then(|s| s.parse().ok())
        .unwrap_or(DEFAULT_WS_PORT);
    let cdp_port: u16 = parse_arg(&args, "--cdp-port")
        .and_then(|s| s.parse().ok())
        .unwrap_or(DEFAULT_CDP_PORT);
    let slot_count: usize = parse_arg(&args, "--slots")
        .and_then(|s| s.parse().ok())
        .unwrap_or(MAX_SLOTS)
        .clamp(1, MAX_SLOTS);
    let software = args.iter().any(|a| a == "--software");
    let dev_mode = args.iter().any(|a| a == "--dev");
    let external_url = parse_arg(&args, "--url");

    let boot_t0 = Instant::now();
    let job = win::JobGuard::new();
    let host = HostLink::new();

    // Start WS server first so `/tide-host` connects immediately on boot
    if host.clone().start_server(ws_port).is_err() {
        // Another tidebridge instance is likely running
        return;
    }

    // Start managed Next.js server if no external URL and upstream port isn't already listening
    let mut managed_next: Option<Child> = None;
    let upstream_host = "127.0.0.1".to_string();
    if external_url.is_none() && !wait_port(upstream_port, Duration::from_millis(250)) {
        let mut cmd = Command::new("cmd");
        let sub = if dev_mode { "dev" } else { "start" };
        cmd.args(["/c", "npx", "next", sub, "-p", &upstream_port.to_string()])
            .current_dir(&repo)
            .env("DATABASE_URL", "postgres://build:build@127.0.0.1:5/none")
            .env("NEXT_PUBLIC_TIDE_HOST", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        if let Ok(c) = cmd.spawn() {
            if let Some(j) = job.as_ref() {
                j.assign_pid(c.id());
            }
            managed_next = Some(c);
            let _ = wait_port(upstream_port, Duration::from_secs(30));
        }
    }

    // Start Rust cached static asset proxy -> Next.js upstream
    let public_dir = repo.join("public");
    let _ = start_proxy_server(proxy_port, upstream_host, upstream_port, public_dir);

    let host_url = if let Some(u) = external_url {
        format!("{}/tide-host?ws=ws://127.0.0.1:{ws_port}/host&slots={slot_count}", u.trim_end_matches('/'))
    } else {
        format!("http://127.0.0.1:{proxy_port}/tide-host?ws=ws://127.0.0.1:{ws_port}/host&slots={slot_count}")
    };

    let profile_dir = repo.join(".scratch").join("tide").join("chrome-profile");
    let cdp_client = match CdpClient::launch(cdp_port, &profile_dir, &host_url, software, job.as_ref()) {
        Ok(c) => Some(c),
        Err(e) => {
            let _ = fs::create_dir_all(repo.join(".scratch").join("tide"));
            let _ = fs::write(repo.join(".scratch").join("tide").join("bridge.log"), format!("CDP launch failed: {e}\n"));
            None
        }
    };

    let bridge = Arc::new(Bridge {
        repo,
        slots: SlotPool::new(slot_count),
        ramp: Mutex::new(()),
        base_mb: AtomicU64::new(0),
        host,
        cdp: Mutex::new(cdp_client),
        dom_shot_lock: Mutex::new(()),
        next_child: Mutex::new(managed_next),
        job,
        shutdown: AtomicBool::new(false),
        upstream_port,
        proxy_port,
        ws_port,
        cdp_port,
        boot_ms: AtomicU64::new(0),
        started_at: win::now_unix_ms(),
    });

    // Wait briefly for host HELLO in background so Named Pipe responds immediately to `status`
    let b_wait = Arc::clone(&bridge);
    thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(60);
        while Instant::now() < deadline {
            if b_wait.host.is_connected() && !b_wait.host.hello_json().is_null() {
                b_wait.boot_ms.store(boot_t0.elapsed().as_millis() as u64, Ordering::Relaxed);
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
    });

    run_pipe_server(bridge);
}
