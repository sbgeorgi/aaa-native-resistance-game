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
use std::collections::{HashMap, HashSet};
use std::env;
use std::ffi::OsStr;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::FromRawHandle;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tide_proto::{
    decode_pipe_request, encode_json_line, PipeResponse, DEFAULT_CDP_PORT, DEFAULT_PROXY_PORT,
    DEFAULT_UPSTREAM_PORT, DEFAULT_WS_PORT, MAX_PIPE_MSG, MAX_SLOTS, pipe_name,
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
/// home of a slot with no scene
const NONE: usize = usize::MAX;
/// an extra browser with no slots closes after this
const IDLE_CLOSE: Duration = Duration::from_secs(60);
/// how often to look for idle browsers and an idle runner
const IDLE_TICK: Duration = Duration::from_secs(5);
/// the whole runner stops after this long without use; `--idle-secs` changes it
const IDLE_DOWN_SECS: u64 = 30 * 60;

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

    /// One port for every browser: the path `/host<k>` says which one is calling.
    fn handle_ws_conn(browsers: &[Browser], mut stream: TcpStream) -> std::io::Result<()> {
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
        let link = head
            .split_whitespace()
            .nth(1)
            .and_then(|path| path.strip_prefix("/host")?.parse::<usize>().ok())
            .and_then(|k| browsers.get(k))
            .map(|b| &b.link);
        let (false, Some(link)) = (ws_key.is_empty(), link) else {
            let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
            return Ok(());
        };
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
            *link.writer.lock().unwrap() = Some(stream);
            link.connected.store(true, Ordering::Relaxed);
        }

        loop {
            let Ok((op, payload)) = ws_recv_frame(&mut reader) else {
                break;
            };
            match op {
                OP_CLOSE => break,
                OP_PING => {
                    if let Some(w) = link.writer.lock().unwrap().as_mut() {
                        let _ = ws_send_server_frame(w, OP_PONG, &payload);
                    }
                }
                OP_TEXT => {
                    let Ok(v) = serde_json::from_slice::<Value>(&payload) else {
                        continue;
                    };
                    if v["type"] == "HELLO" {
                        link.open.store(0, Ordering::Relaxed); // a page that (re)started has no scenes
                        *link.hello.lock().unwrap() = v; // from here on it gets slots
                        continue;
                    }
                    if let Some(id) = v["id"].as_u64() {
                        if let Some(tx) = link.pending.lock().unwrap().remove(&(id as u32)) {
                            let _ = tx.send(HostReply::Json(v));
                        }
                    }
                }
                OP_BINARY => {
                    if let Some((req_id, seq, img)) = decode_binary_shot(&payload) {
                        if let Some(tx) = link.pending.lock().unwrap().remove(&req_id) {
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

        link.connected.store(false, Ordering::Relaxed);
        *link.hello.lock().unwrap() = Value::Null;
        link.open.store(0, Ordering::Relaxed);
        *link.writer.lock().unwrap() = None;
        link.pending.lock().unwrap().clear();
        Ok(())
    }
}

/// One headless browser: one loaded game, one main thread, many slots.
struct Browser {
    link: Arc<HostLink>,
    cdp: Mutex<Option<Arc<CdpClient>>>,
    /// its MB when at most one slot was open
    base_mb: AtomicU64,
    /// one DOM capture at a time per browser
    dom_shot_lock: Mutex<()>,
}

impl Browser {
    fn new() -> Self {
        Self { link: HostLink::new(), cdp: Mutex::new(None), base_mb: AtomicU64::new(0), dom_shot_lock: Mutex::new(()) }
    }

    fn is_up(&self) -> bool {
        self.link.is_connected() && !self.link.hello_json().is_null()
    }

    fn pid(&self) -> Option<u32> {
        self.cdp.lock().unwrap().as_ref().map(|c| c.browser_pid)
    }

    fn open_count(&self) -> u32 {
        self.link.open.load(Ordering::Relaxed).count_ones()
    }
}

/// All in MB, but `open`: the number of slots open.
struct Memory {
    open: u64,
    /// one more slot is taken to need this
    slot: u64,
    /// one more browser is taken to need this
    browser: u64,
    free: u64,
    total: u64,
}

fn start_ws_server(browsers: Arc<Vec<Browser>>, ws_port: u16) -> std::io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", ws_port))?;
    thread::spawn(move || {
        for incoming in listener.incoming().flatten() {
            let _ = incoming.set_nodelay(true);
            let browsers = Arc::clone(&browsers);
            thread::spawn(move || {
                let _ = HostLink::handle_ws_conn(&browsers, incoming);
            });
        }
    });
    Ok(())
}

struct Bridge {
    repo: PathBuf,
    slots: SlotPool,
    /// held while slots open, one caller at a time, so each sees what the last one took
    ramp: Mutex<()>,
    /// as many as may run; those not started have no `cdp`
    browsers: Arc<Vec<Browser>>,
    /// no other browser starts before this
    next_start: Mutex<Instant>,
    /// what `emulate` without a slot asked for, for browsers that start later
    emulation: Mutex<Option<Value>>,
    /// the browser each slot's scene is in, or NONE
    home: [AtomicUsize; MAX_SLOTS],
    host_url: String,
    software: bool,
    next_child: Mutex<Option<Child>>,
    job: Option<win::JobGuard>,
    shutdown: AtomicBool,
    upstream_port: u16,
    proxy_port: u16,
    ws_port: u16,
    cdp_port: u16,
    boot_ms: AtomicU64,
    started_at: u64,
    /// a command or a proxy request came since the last look
    used: Arc<AtomicBool>,
    idle_down: Duration,
}

impl Bridge {
    fn memory(&self) -> Memory {
        let sm = win::sample_sysmem();
        let (mut open, mut extra, mut used, mut browser) = (0, 0, 0, 700);
        for b in self.browsers.iter() {
            let Some(pid) = b.pid() else { continue };
            let mb = win::sample_process_tree(pid).priv_mb;
            let n = b.open_count() as u64;
            if n <= 1 {
                b.base_mb.store(mb, Ordering::Relaxed);
            }
            let base = b.base_mb.load(Ordering::Relaxed);
            open += n;
            extra += n.saturating_sub(1);
            used += mb.saturating_sub(base);
            browser = browser.max(base);
        }
        Memory { open, slot: slots::slot_cost(extra, used), browser, free: sm.avail_phys_mb.min(sm.free_commit_mb), total: sm.total_phys_mb }
    }

    /// The browser `slot` has its scene in.
    fn home(&self, slot: usize) -> Option<&Browser> {
        let b = self.browsers.get(self.home[slot].load(Ordering::Relaxed))?;
        (b.is_up() && b.link.open.load(Ordering::Relaxed) & (1 << slot) != 0).then_some(b)
    }

    /// The browser for a command on `slot`. A slot without a scene gets one first: this waits up to 30 s until it fits in memory. Keep the guard
    /// until the command is done, so the next caller sees what this one took.
    fn admit(&self, slot: usize, opens: bool) -> Result<(&Browser, Option<std::sync::MutexGuard<'_, ()>>), String> {
        if let Some(b) = self.home(slot) {
            return Ok((b, None));
        }
        if !opens && self.home[slot].load(Ordering::Relaxed) != NONE {
            return Err(format!("slot {slot} lost its scene because its browser stopped or reloaded: open it again"));
        }
        let deadline = Instant::now() + Duration::from_secs(30);
        let guard = self.ramp.lock().unwrap();
        loop {
            if let Some(b) = self.home(slot) {
                return Ok((b, None)); // another caller opened it meanwhile
            }
            let up: Vec<_> = (0..self.browsers.len()).filter(|&k| self.browsers[k].is_up()).map(|k| (k, self.browsers[k].open_count())).collect();
            if up.is_empty() {
                return Err("host page not connected".into());
            }
            let m = self.memory();
            // the first slot always opens: nothing here could free memory for it
            if m.open == 0 || slots::fits(m.slot, m.free, m.total) {
                let can_start =
                    up.len() < self.browsers.len() && Instant::now() >= *self.next_start.lock().unwrap() && slots::fits(m.browser + 4 * m.slot, m.free, m.total);
                let k = slots::pick(&up, can_start).or_else(|| self.start_another()).or_else(|| slots::pick(&up, false)).unwrap_or(0);
                let b = &self.browsers[k];
                // under the slot's lock: the new page counts its frames from 0, so an old picture must not pass for a new one
                let mut st = self.slots.slots[slot].lock().unwrap();
                self.home[slot].store(k, Ordering::Relaxed);
                b.link.open.fetch_or(1 << slot, Ordering::Relaxed);
                st.last_jpg_seq = 0;
                st.last_png_seq = 0;
                drop(st);
                if b.is_up() {
                    return Ok((b, Some(guard)));
                }
                b.link.open.fetch_and(!(1 << slot), Ordering::Relaxed); // it stopped just now
                continue;
            }
            if Instant::now() >= deadline {
                return Err(format!(
                    "not enough free memory for another slot: {} MB free, {} MB of it kept for the rest of the machine, one more needs about {} MB, {} open. Reuse an open slot, or free one: tide slot release N",
                    m.free,
                    m.total / 10,
                    m.slot,
                    m.open
                ));
            }
            thread::sleep(Duration::from_millis(500));
        }
    }

    /// Call before the lease ends, so nobody else has the slot yet. Frees the scene of `slot`, in whichever browsers have one.
    fn release_scene(&self, slot: usize) {
        self.home[slot].store(NONE, Ordering::Relaxed);
        // clear every bit before the first (slow) message, or it could catch the slot's next scene
        let had: Vec<_> =
            self.browsers.iter().filter(|b| b.link.open.fetch_and(!(1 << slot), Ordering::Relaxed) & (1 << slot) != 0).collect();
        for b in had {
            let _ = b.link.request(Some(slot), "release", json!({}), Duration::from_secs(5));
        }
    }

    fn profile(&self, k: usize) -> PathBuf {
        let name = if k == 0 { "chrome-profile".to_string() } else { format!("chrome-profile-{k}") };
        self.repo.join(".scratch").join("tide").join(name)
    }

    /// Gives browsers that never ran the first one's compiled shaders. Call before any browser runs: it locks those files.
    fn share_shaders(&self) {
        for k in 1..self.browsers.len() {
            if self.profile(0).is_dir() && !self.profile(k).exists() {
                let _ = copy_dir(&self.profile(0), &self.profile(k));
            }
        }
    }

    fn launch(&self, k: usize) -> Result<(), String> {
        let port = self.cdp_port + k as u16;
        if k > 0 && TcpListener::bind(("127.0.0.1", port)).is_err() {
            return Err(format!("port {port} is taken"));
        }
        let c = CdpClient::launch(
            port,
            &self.profile(k),
            &self.host_url.replace("/host&", &format!("/host{k}&")),
            self.software,
            self.job.as_ref(),
        )
        .map_err(|e| format!("CDP launch failed: {e}"))?;
        if let Some(args) = self.emulation.lock().unwrap().as_ref() {
            let _ = emulate(&c, args);
        }
        *self.browsers[k].cdp.lock().unwrap() = Some(c);
        Ok(())
    }

    fn close(&self, k: usize) {
        if let Some(c) = self.browsers[k].cdp.lock().unwrap().take() {
            c.shutdown();
        }
        *self.browsers[k].link.hello.lock().unwrap() = Value::Null;
    }

    /// Starts one more browser and waits for its page. Call with `ramp` held. After a failure the next try is five minutes later: everything
    /// still runs in those that are up.
    fn start_another(&self) -> Option<usize> {
        let k = (1..self.browsers.len()).find(|&k| self.browsers[k].pid().is_none())?;
        let err = match self.launch(k) {
            Ok(()) => {
                // about 4 s, but over 30 s the first time ever, while it compiles every shader
                let deadline = Instant::now() + Duration::from_secs(120);
                while Instant::now() < deadline {
                    if self.browsers[k].is_up() {
                        return Some(k);
                    }
                    thread::sleep(Duration::from_millis(50));
                }
                self.close(k);
                "its page did not connect in 120 s".to_string()
            }
            Err(e) => e,
        };
        *self.next_start.lock().unwrap() = Instant::now() + Duration::from_secs(300);
        self.log(&format!("browser {k}: {err}"));
        None
    }

    fn log(&self, line: &str) {
        let dir = self.repo.join(".scratch").join("tide");
        let _ = fs::create_dir_all(&dir);
        let _ = fs::write(dir.join("bridge.log"), format!("{line}\n"));
    }

    /// Whether anyone used the runner since the last call, or holds a connection to one of its browsers or servers right now.
    fn in_use(&self, closed: &mut HashSet<(u16, u16)>) -> bool {
        let used = self.used.swap(false, Ordering::Relaxed);
        let mut ports = vec![self.proxy_port];
        if self.next_child.lock().unwrap().is_some() {
            ports.push(self.upstream_port); // not ours to stop otherwise
        }
        ports.extend((0..self.browsers.len()).filter(|&k| self.browsers[k].pid().is_some()).map(|k| self.cdp_port + k as u16));
        win::has_clients(&ports, closed) || used
    }

    /// Closes extra browsers without slots, so their memory goes to whoever needs it, and at last the whole runner once nobody uses it.
    fn close_idle(&self) {
        let mut idle: Vec<Option<Instant>> = vec![None; self.browsers.len()];
        // counted in looks, not by the clock: a laptop that wakes from sleep was not idle
        let mut unused = Duration::ZERO;
        let mut closed = HashSet::new();
        while !self.shutdown.load(Ordering::Relaxed) {
            thread::sleep(IDLE_TICK);
            unused = if self.in_use(&mut closed) { Duration::ZERO } else { unused + IDLE_TICK };
            // a command may have come while `in_use` looked
            if unused >= self.idle_down && !self.used.load(Ordering::Relaxed) {
                self.log(&format!("stopped by itself: not used for {} s", unused.as_secs()));
                self.stop();
                return;
            }
            for k in 1..self.browsers.len() {
                let empty = || self.browsers[k].pid().is_some() && self.browsers[k].open_count() == 0;
                if !empty() {
                    idle[k] = None;
                } else if idle[k].get_or_insert_with(Instant::now).elapsed() > IDLE_CLOSE {
                    let _guard = self.ramp.lock().unwrap();
                    if empty() {
                        self.close(k);
                    }
                    idle[k] = None;
                }
            }
        }
    }

    /// Ends the browsers, the game server and, a moment later, this process.
    fn stop(&self) {
        self.shutdown.store(true, Ordering::Relaxed);
        for k in 0..self.browsers.len() {
            self.close(k);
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
    }

    fn status_json(&self) -> Value {
        let sm = win::sample_sysmem();
        let m = self.memory();
        let left = (self.slots.capacity as u64).saturating_sub(m.open);
        let room = (1..=left).take_while(|&n| slots::fits(n * m.slot, m.free, m.total)).count();
        let (mut procs, mut ws_mb, mut priv_mb, mut alive) = (0, 0, 0, true);
        let mut browsers = Vec::new();
        let mut kind = String::new();
        for (k, b) in self.browsers.iter().enumerate() {
            let Some(c) = b.cdp.lock().unwrap().clone() else { continue };
            let t = win::sample_process_tree(c.browser_pid);
            procs += t.proc_count;
            ws_mb += t.ws_mb;
            priv_mb += t.priv_mb;
            alive &= c.is_alive();
            kind = c.browser_kind.clone();
            let slots: Vec<usize> = (0..self.slots.capacity).filter(|s| b.link.open.load(Ordering::Relaxed) & (1 << s) != 0).collect();
            browsers.push(json!({"browser": k, "pid": c.browser_pid, "connected": b.is_up(), "alive": c.is_alive(), "privMB": t.priv_mb, "slots": slots}));
        }
        let hello = self.browsers[0].link.hello_json();
        json!({
            "pid": std::process::id(),
            "uptimeMs": win::now_unix_ms().saturating_sub(self.started_at),
            "bootMs": self.boot_ms.load(Ordering::Relaxed),
            "hostConnected": self.browsers.iter().any(Browser::is_up),
            "browserPid": self.browsers[0].pid().unwrap_or(0),
            "browserKind": kind,
            "browserAlive": alive && !browsers.is_empty(),
            "browserProcs": procs,
            "browserWsMB": ws_mb,
            "browserPrivMB": priv_mb,
            "browsers": browsers,
            "browsersMax": self.browsers.len(),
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
            "slotsOpen": m.open,
            "slotsRoom": room,
            "slots": self.slots.snapshots(),
        })
    }

    fn handle_request(&self, req: tide_proto::PipeRequest) -> PipeResponse {
        // watching is not using, but `tide up` asks for the status too, and its caller is about to start
        let uses = req.cmd != "ping" && (req.cmd != "status" || req.args["up"] == true);
        self.used.fetch_or(uses, Ordering::Relaxed);
        let resp = self.run_request(req);
        self.used.fetch_or(uses, Ordering::Relaxed); // it may have taken a while
        resp
    }

    fn run_request(&self, req: tide_proto::PipeRequest) -> PipeResponse {
        match req.cmd.as_str() {
            "ping" => PipeResponse::ok(json!({"pong": true})),
            "status" => PipeResponse::ok(self.status_json()),
            "down" => {
                self.stop();
                PipeResponse::ok(json!({"stopped": true}))
            }
            "logs" => {
                let n = req.args["n"].as_u64().unwrap_or(50) as usize;
                let lines: Vec<String> =
                    self.browsers.iter().filter_map(|b| b.cdp.lock().unwrap().as_ref().map(|c| c.logs_tail(n))).flatten().collect();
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
                let (b, _guard) = match self.admit(slot, true) {
                    Ok(x) => x,
                    Err(e) => {
                        self.slots.release(slot);
                        return PipeResponse::err(e);
                    }
                };
                let _ = b.link.request(
                    Some(slot),
                    "open",
                    json!({"mode": mode, "quality": quality, "width": w, "height": h}),
                    Duration::from_secs(30),
                );
                PipeResponse::ok(json!({"slot": slot, "mode": mode, "quality": quality, "width": w, "height": h}))
            }
            "slot_release" => {
                if req.args["all"].as_bool().unwrap_or(false) {
                    for i in 0..self.slots.capacity {
                        self.release_scene(i);
                    }
                    let n = self.slots.release_all();
                    return PipeResponse::ok(json!({"releasedAll": n}));
                }
                let slot = req.slot.unwrap_or(0);
                if slot < self.slots.capacity {
                    self.release_scene(slot);
                    self.slots.release(slot);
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
                    let Ok((b, _guard)) = self.admit(i, true) else { break };
                    let res = b.link.request(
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
                // it applies to a whole browser: the slot's, or all without a slot
                let targets: Vec<_> = match req.slot.filter(|&s| s < self.slots.capacity) {
                    Some(s) => match self.admit(s, false) {
                        Ok((b, _)) => vec![b],
                        Err(e) => return PipeResponse::err(e),
                    },
                    None => {
                        let reset = req.args["reset"].as_bool().unwrap_or(false);
                        *self.emulation.lock().unwrap() = (!reset).then(|| req.args.clone());
                        self.browsers.iter().collect()
                    }
                };
                let cdps: Vec<_> = targets.iter().filter_map(|b| b.cdp.lock().unwrap().clone()).collect();
                let mut out = PipeResponse::err("CDP not available");
                for cdp in cdps {
                    out = match emulate(&cdp, &req.args) {
                        Ok(v) => PipeResponse::ok(v),
                        Err(e) => return PipeResponse::err(format!("cdp emulate failed: {e}")),
                    };
                }
                out
            }
            "shot" => self.handle_shot(req),
            other => {
                let slot = req.slot.unwrap_or(0);
                if slot >= self.slots.capacity {
                    return PipeResponse::err(format!("slot {slot} out of range (0..{})", self.slots.capacity));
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
                if other == "release" {
                    self.release_scene(slot); // needs no room
                    return PipeResponse::ok(json!({"released": slot}));
                }
                let (b, mut _guard) = match self.admit(slot, other == "open") {
                    Ok(x) => x,
                    Err(e) => return PipeResponse::err(e),
                };
                let mut bench = 0u32;
                if other == "bench" {
                    // the page opens the first n slots itself, all in this browser
                    let n = req.args["slots"].as_u64().unwrap_or(1).min(self.slots.capacity as u64);
                    let new = ((1u32 << n) - 1) & !b.link.open.load(Ordering::Relaxed);
                    bench = new;
                    if new != 0 {
                        _guard = _guard.or_else(|| Some(self.ramp.lock().unwrap()));
                        let m = self.memory();
                        if !slots::fits(new.count_ones() as u64 * m.slot, m.free, m.total) {
                            return PipeResponse::err(format!("not enough free memory for {n} slots in one browser: {} MB free", m.free));
                        }
                        b.link.open.fetch_or(new, Ordering::Relaxed);
                    }
                }
                let reply = b.link.request(Some(slot), other, req.args, timeout);
                for i in (0..self.slots.capacity).filter(|i| bench & (1 << i) != 0) {
                    b.link.open.fetch_and(!(1 << i), Ordering::Relaxed);
                    let _ = b.link.request(Some(i), "release", json!({}), Duration::from_secs(5));
                }
                match reply {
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
        let (b, _slot_guard) = match self.admit(slot, false) {
            Ok(x) => x,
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
            let _guard = b.dom_shot_lock.lock().unwrap();
            let rect_rep = match b.link.request(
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
                    let _ = b.link.request(Some(slot), "rect_restore", json!({}), Duration::from_secs(5));
                }
                return PipeResponse::err("slot DOM tile not visible/mounted");
            }
            let cdp = b.cdp.lock().unwrap().clone();
            let Some(cdp) = cdp else {
                if full_page {
                    let _ = b.link.request(Some(slot), "rect_restore", json!({}), Duration::from_secs(5));
                }
                return PipeResponse::err("CDP not available");
            };
            let cap_res = cdp.capture_clip(x, y, w, h, format, quality);
            if full_page {
                let _ = b.link.request(Some(slot), "rect_restore", json!({}), Duration::from_secs(5));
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
            let rep = match b.link.request(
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
                    if !self.home(slot).is_some_and(|h| std::ptr::eq(h, b)) {
                        // the slot moved on meanwhile: keep this picture out of its cache
                    } else if is_png {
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

fn emulate(cdp: &CdpClient, args: &Value) -> std::io::Result<Value> {
    cdp.emulate(
        args["touch"].as_bool(),
        args["pointer"].as_str(),
        args["reducedMotion"].as_bool(),
        args["reset"].as_bool().unwrap_or(false),
    )
}

fn copy_dir(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)?.flatten() {
        let to = to.join(e.file_name());
        if e.path().is_dir() {
            copy_dir(&e.path(), &to)?;
        } else {
            fs::copy(e.path(), to)?;
        }
    }
    Ok(())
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
    let wide: Vec<u16> = OsStr::new(&pipe_name())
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
    let idle_secs: u64 = parse_arg(&args, "--idle-secs").and_then(|s| s.parse().ok()).unwrap_or(IDLE_DOWN_SECS);

    let boot_t0 = Instant::now();
    let job = win::JobGuard::new();
    // a browser keeps about four threads busy
    let max_browsers = (thread::available_parallelism().map_or(4, |n| n.get()) / 4).clamp(1, MAX_SLOTS / 2);
    let browsers: Arc<Vec<Browser>> = Arc::new((0..max_browsers).map(|_| Browser::new()).collect());

    // Start WS server first so `/tide-host` connects immediately on boot
    if start_ws_server(Arc::clone(&browsers), ws_port).is_err() {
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
    let used = Arc::new(AtomicBool::new(false));
    let _ = start_proxy_server(proxy_port, upstream_host, upstream_port, public_dir, Arc::clone(&used));

    let host_url = if let Some(u) = external_url {
        format!("{}/tide-host?ws=ws://127.0.0.1:{ws_port}/host&slots={slot_count}", u.trim_end_matches('/'))
    } else if dev_mode {
        // `next dev` refuses its live-reload socket from any host but localhost, and the page waits for it
        format!("http://localhost:{upstream_port}/tide-host?ws=ws://127.0.0.1:{ws_port}/host&slots={slot_count}")
    } else {
        format!("http://127.0.0.1:{proxy_port}/tide-host?ws=ws://127.0.0.1:{ws_port}/host&slots={slot_count}")
    };

    let bridge = Arc::new(Bridge {
        repo,
        slots: SlotPool::new(slot_count),
        ramp: Mutex::new(()),
        browsers,
        next_start: Mutex::new(Instant::now()),
        emulation: Mutex::new(None),
        home: std::array::from_fn(|_| AtomicUsize::new(NONE)),
        host_url,
        software,
        next_child: Mutex::new(managed_next),
        job,
        shutdown: AtomicBool::new(false),
        upstream_port,
        proxy_port,
        ws_port,
        cdp_port,
        boot_ms: AtomicU64::new(0),
        started_at: win::now_unix_ms(),
        used,
        idle_down: Duration::from_secs(idle_secs),
    });

    bridge.share_shaders();
    if let Err(e) = bridge.launch(0) {
        bridge.log(&e);
    }
    let b_idle = Arc::clone(&bridge);
    thread::spawn(move || b_idle.close_idle());

    // Wait briefly for host HELLO in background so Named Pipe responds immediately to `status`
    let b_wait = Arc::clone(&bridge);
    thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(120);
        while Instant::now() < deadline {
            if b_wait.browsers[0].is_up() {
                b_wait.boot_ms.store(boot_t0.elapsed().as_millis() as u64, Ordering::Relaxed);
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
    });

    run_pipe_server(bridge);
}
