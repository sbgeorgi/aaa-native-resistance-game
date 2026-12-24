//! Fast native Win64 CLI for Tideborn shared-instance multi-slot GPU testing (`tide.exe`).
//! Talks to `tidebridge.exe` over `\\.\pipe\tide-bridge` Named Pipe IPC (<2ms overhead).

use serde_json::{json, Value};
use std::env;
use std::ffi::OsStr;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tide_proto::{
    decode_pipe_response, encode_json_line, parse_viewport, split_chains, PipeRequest,
    PipeResponse, DEFAULT_CDP_PORT, DEFAULT_PROXY_PORT, DEFAULT_UPSTREAM_PORT, MAX_SLOTS,
    DEFAULT_WS_PORT, pipe_name,
};
use windows_sys::Win32::Foundation::{GetLastError, ERROR_PIPE_BUSY};
use windows_sys::Win32::System::Pipes::WaitNamedPipeW;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;
#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x00000008;

fn open_pipe() -> Option<File> {
    const ERROR_FILE_NOT_FOUND: u32 = 2;
    let name = pipe_name();
    let wide: Vec<u16> = OsStr::new(&name)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    for attempt in 0..8 {
        match OpenOptions::new().read(true).write(true).open(&name) {
            Ok(f) => return Some(f),
            Err(_) => unsafe {
                let err = GetLastError();
                if err == ERROR_PIPE_BUSY || attempt == 0 {
                    WaitNamedPipeW(wide.as_ptr(), 150);
                } else if err == ERROR_FILE_NOT_FOUND && attempt < 5 {
                    thread::sleep(Duration::from_millis(20 * (attempt + 1) as u64));
                } else {
                    return None;
                }
            },
        }
    }
    None
}

fn send_pipe(pipe: &mut File, req: &PipeRequest) -> Result<PipeResponse, String> {
    let raw = encode_json_line(req);
    pipe.write_all(&raw).map_err(|e| format!("pipe write: {e}"))?;
    pipe.flush().map_err(|e| format!("pipe flush: {e}"))?;
    let mut reader = BufReader::new(pipe.try_clone().map_err(|e| format!("pipe clone: {e}"))?);
    let mut line = String::new();
    let n = reader.read_line(&mut line).map_err(|e| format!("pipe read: {e}"))?;
    if n == 0 {
        return Err("pipe closed by bridge".into());
    }
    decode_pipe_response(&line)
}

fn find_repo_root() -> PathBuf {
    let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    if cwd.join("package.json").is_file() && cwd.join("tools").is_dir() {
        return cwd;
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(p) = exe.parent().and_then(|d| d.parent()).and_then(|d| d.parent()) {
            if p.join("package.json").is_file() {
                return p.to_path_buf();
            }
        }
    }
    cwd
}

fn find_bridge_exe() -> Option<PathBuf> {
    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            let cand = dir.join("tidebridge.exe");
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    let repo = find_repo_root();
    let c = repo.join("tools").join("tide").join("tidebridge.exe");
    if c.is_file() {
        return Some(c);
    }
    None
}

fn parse_flag_val<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
    args.windows(2).find(|w| w[0] == name).map(|w| w[1].as_str())
}

/// What a fresh checkout still needs before the game can be served, as the command to run.
fn not_ready(repo: &std::path::Path, dev: bool, external: bool) -> Option<&'static str> {
    if external {
        None
    } else if !repo.join("node_modules").is_dir() {
        Some("the game's packages are missing. Run: npm install")
    } else if !dev && !repo.join(".next/BUILD_ID").is_file() {
        Some("the game is not built. Run (PowerShell): $env:NEXT_PUBLIC_TIDE_HOST='1'; npm run build    or start with: tide.exe up --dev")
    } else {
        None
    }
}

fn cmd_up(args: &[String]) -> ExitCode {
    let repo = find_repo_root();
    let slots = parse_flag_val(args, "--slots")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(MAX_SLOTS);
    let port = parse_flag_val(args, "--port")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(DEFAULT_UPSTREAM_PORT);
    let proxy_port = parse_flag_val(args, "--proxy-port")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(DEFAULT_PROXY_PORT);
    let ws_port = parse_flag_val(args, "--ws-port")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(DEFAULT_WS_PORT);
    let cdp_port = parse_flag_val(args, "--cdp-port")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(DEFAULT_CDP_PORT);
    let software = args.iter().any(|a| a == "--software");
    let dev = args.iter().any(|a| a == "--dev");
    let url = parse_flag_val(args, "--url");

    // Check if already running
    if let Some(mut p) = open_pipe() {
        if let Ok(resp) = send_pipe(
            &mut p,
            &PipeRequest {
                slot: None,
                cmd: "status".into(),
                args: json!({"up": true}), // counts as use, so a runner about to stop for idleness stays
            },
        ) {
            if resp.ok {
                println!("{}", serde_json::to_string_pretty(&resp.data.unwrap_or(Value::Null)).unwrap());
                return ExitCode::SUCCESS;
            }
        }
    }

    if let Some(todo) = not_ready(&repo, dev, url.is_some() || std::net::TcpStream::connect(("127.0.0.1", port)).is_ok()) {
        eprintln!("{todo}");
        return ExitCode::from(1);
    }

    let Some(bridge_exe) = find_bridge_exe() else {
        eprintln!("tidebridge.exe not found next to tide.exe");
        return ExitCode::from(1);
    };
    let mut cmd = Command::new(&bridge_exe);
    cmd.args([
        "--repo",
        &repo.display().to_string(),
        "--slots",
        &slots.to_string(),
        "--port",
        &port.to_string(),
        "--proxy-port",
        &proxy_port.to_string(),
        "--ws-port",
        &ws_port.to_string(),
        "--cdp-port",
        &cdp_port.to_string(),
    ]);
    if software {
        cmd.arg("--software");
    }
    if dev {
        cmd.arg("--dev");
    }
    if let Some(u) = url {
        cmd.args(["--url", u]);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS);

    if let Err(e) = cmd.spawn() {
        eprintln!("failed to spawn tidebridge.exe: {e}");
        return ExitCode::from(1);
    }

    let t0 = Instant::now();
    let deadline = t0 + Duration::from_secs(120);
    while Instant::now() < deadline {
        if let Some(mut p) = open_pipe() {
            if let Ok(resp) = send_pipe(
                &mut p,
                &PipeRequest {
                    slot: None,
                    cmd: "status".into(),
                    args: json!({}),
                },
            ) {
                if let Some(d) = resp.data {
                    if d["hostConnected"].as_bool() == Some(true) && !d["gpu"].is_null() {
                        println!(
                            "tide ready in {}ms | gpu={} | browser={} ({} procs, WS={}MB, Priv={}MB) | bridge RSS={}MB | slots={}",
                            t0.elapsed().as_millis(),
                            d["gpu"].as_str().unwrap_or("unknown"),
                            d["browserKind"].as_str().unwrap_or("?"),
                            d["browserProcs"],
                            d["browserWsMB"],
                            d["browserPrivMB"],
                            d["bridgeRssMB"],
                            d["slotCapacity"]
                        );
                        return ExitCode::SUCCESS;
                    }
                }
            }
        }
        thread::sleep(Duration::from_millis(120));
    }
    eprintln!("timeout waiting for tide host WebSocket HELLO (120s)");
    ExitCode::from(1)
}

/// Runs all matching `tools/*-check.cjs` tests in parallel across CPU cores.
fn cmd_test(filter: Option<&str>) -> ExitCode {
    let repo = find_repo_root();
    let tools_dir = repo.join("tools");
    let Ok(rd) = fs::read_dir(&tools_dir) else {
        eprintln!("tools dir not found: {}", tools_dir.display());
        return ExitCode::from(1);
    };
    let mut files: Vec<PathBuf> = rd
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("");
            name.ends_with("-check.cjs") && filter.map_or(true, |f| name.contains(f))
        })
        .collect();
    files.sort();
    if files.is_empty() {
        eprintln!("no matching *-check.cjs files");
        return ExitCode::from(1);
    }

    let workers = thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .min(files.len());
    let queue = Arc::new(Mutex::new(files));
    let results = Arc::new(Mutex::new(Vec::<(String, bool, u128, String)>::new()));
    let t0 = Instant::now();

    let handles: Vec<_> = (0..workers)
        .map(|_| {
            let q = Arc::clone(&queue);
            let res = Arc::clone(&results);
            let repo = repo.clone();
            thread::spawn(move || loop {
                let next = q.lock().unwrap().pop();
                let Some(path) = next else { break };
                let name = path.file_name().unwrap().to_string_lossy().to_string();
                let st = Instant::now();
                let out = Command::new("node")
                    .arg(&path)
                    .current_dir(&repo)
                    .output();
                let ms = st.elapsed().as_millis();
                match out {
                    Ok(o) => {
                        let ok = o.status.success();
                        let msg = if ok {
                            String::new()
                        } else {
                            format!(
                                "{}{}",
                                String::from_utf8_lossy(&o.stdout),
                                String::from_utf8_lossy(&o.stderr)
                            )
                        };
                        res.lock().unwrap().push((name, ok, ms, msg));
                    }
                    Err(e) => {
                        res.lock().unwrap().push((name, false, ms, e.to_string()));
                    }
                }
            })
        })
        .collect();
    for h in handles {
        let _ = h.join();
    }

    let mut list = results.lock().unwrap().clone();
    list.sort_by(|a, b| a.0.cmp(&b.0));
    let mut passed = 0usize;
    let mut failed = 0usize;
    for (name, ok, ms, msg) in &list {
        if *ok {
            passed += 1;
            println!("PASS  {:<28} {:>5}ms", name, ms);
        } else {
            failed += 1;
            println!("FAIL  {:<28} {:>5}ms\n{}", name, ms, msg.trim());
        }
    }
    println!(
        "TIDE TEST: passed={passed} failed={failed} total={} workers={workers} wall={}ms",
        list.len(),
        t0.elapsed().as_millis()
    );
    if failed == 0 {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn build_request(slot: Option<usize>, tokens: &[String]) -> Result<PipeRequest, String> {
    if tokens.is_empty() {
        return Err("empty command".into());
    }
    let verb = tokens[0].as_str();
    let rest = &tokens[1..];
    match verb {
        "ping" | "status" | "down" => Ok(PipeRequest {
            slot: None,
            cmd: verb.into(),
            args: json!({}),
        }),
        "logs" => Ok(PipeRequest {
            slot: None,
            cmd: "logs".into(),
            args: json!({"n": rest.first().and_then(|s| s.parse::<u64>().ok()).unwrap_or(50)}),
        }),
        "slot" => {
            let sub = rest.first().map(|s| s.as_str()).unwrap_or("list");
            match sub {
                "list" => Ok(PipeRequest { slot: None, cmd: "slot_list".into(), args: json!({}) }),
                "warm" => Ok(PipeRequest {
                    slot: None,
                    cmd: "slot_warm".into(),
                    args: json!({"count": rest.get(1).and_then(|s| s.parse::<u64>().ok()).unwrap_or(8)}),
                }),
                "acquire" => {
                    let owner = parse_flag_val(rest, "--owner").unwrap_or("agent");
                    let mode = parse_flag_val(rest, "--mode").unwrap_or("duel");
                    let quality = parse_flag_val(rest, "--quality").unwrap_or("Balanced");
                    let (w, h) = parse_flag_val(rest, "--viewport")
                        .map(parse_viewport)
                        .transpose()?
                        .unwrap_or((1280, 720));
                    Ok(PipeRequest {
                        slot: None,
                        cmd: "slot_acquire".into(),
                        args: json!({"owner": owner, "mode": mode, "quality": quality, "width": w, "height": h}),
                    })
                }
                "release" => {
                    let target = rest.get(1).map(|s| s.as_str()).unwrap_or("--all");
                    if target == "--all" || target == "all" {
                        Ok(PipeRequest { slot: None, cmd: "slot_release".into(), args: json!({"all": true}) })
                    } else {
                        let s: usize = target.parse().map_err(|_| format!("invalid slot '{target}'"))?;
                        Ok(PipeRequest { slot: Some(s), cmd: "slot_release".into(), args: json!({}) })
                    }
                }
                _ => Err(format!("unknown slot subcommand '{sub}'")),
            }
        }
        "open" => {
            let mode = rest.first().map(|s| s.as_str()).unwrap_or("duel");
            let quality = parse_flag_val(rest, "--quality").unwrap_or("Balanced");
            let (w, h) = parse_flag_val(rest, "--viewport")
                .map(parse_viewport)
                .transpose()?
                .unwrap_or((1280, 720));
            let mut args = json!({"mode": mode, "quality": quality, "width": w, "height": h});
            if let Some(pos) = parse_flag_val(rest, "--pos") {
                if let Some((xs, zs)) = pos.split_once(',') {
                    if let (Ok(x), Ok(z)) = (xs.parse::<f64>(), zs.parse::<f64>()) {
                        args["pos"] = json!([x, z]);
                    }
                }
            }
            if let Some(hr) = parse_flag_val(rest, "--hour").and_then(|s| s.parse::<f64>().ok()) {
                args["hour"] = json!(hr);
            }
            if let Some(wth) = parse_flag_val(rest, "--weather") {
                args["weather"] = json!(wth);
            }
            if rest.iter().any(|a| a == "--seed-armory") {
                args["seedArmory"] = json!(true);
            }
            if let Some(p) = parse_flag_val(rest, "--panel") {
                args["panel"] = json!(p);
            }
            Ok(PipeRequest { slot, cmd: "open".into(), args })
        }
        "viewport" => {
            let vp = rest.first().ok_or("viewport requires <WxH>")?;
            let (w, h) = parse_viewport(vp)?;
            Ok(PipeRequest { slot, cmd: "viewport".into(), args: json!({"width": w, "height": h}) })
        }
        "emulate" => {
            let mut args = json!({});
            if rest.iter().any(|a| a == "--reset") {
                args["reset"] = json!(true);
            }
            if rest.iter().any(|a| a == "--touch") {
                args["touch"] = json!(true);
            } else if rest.iter().any(|a| a == "--no-touch") {
                args["touch"] = json!(false);
            }
            if let Some(p) = parse_flag_val(rest, "--pointer") {
                args["pointer"] = json!(p);
            }
            if rest.iter().any(|a| a == "--reduced-motion") {
                args["reducedMotion"] = json!(true);
            } else if rest.iter().any(|a| a == "--no-reduced-motion") {
                args["reducedMotion"] = json!(false);
            }
            Ok(PipeRequest { slot, cmd: "emulate".into(), args })
        }
        "scroll" => {
            let mut args = json!({});
            if let Some(by) = parse_flag_val(rest, "--by").and_then(|s| s.parse::<f64>().ok()) {
                args["dy"] = json!(by);
            }
            if let Some(sel) = parse_flag_val(rest, "--sel") {
                args["selector"] = json!(sel);
            }
            if let Some(first) = rest.first() {
                if first == "top" || first == "bottom" {
                    args["to"] = json!(first);
                } else if !first.starts_with("--") {
                    if let Ok(y) = first.parse::<f64>() {
                        args["y"] = json!(y);
                    }
                }
            }
            Ok(PipeRequest { slot, cmd: "scroll".into(), args })
        }
        "step" => {
            let frames = rest.first().and_then(|s| s.parse::<u64>().ok()).unwrap_or(1);
            let dt = parse_flag_val(rest, "--dt").and_then(|s| s.parse::<f64>().ok()).unwrap_or(1.0 / 60.0);
            let render = !rest.iter().any(|a| a == "--no-render");
            Ok(PipeRequest { slot, cmd: "step".into(), args: json!({"frames": frames, "dt": dt, "render": render}) })
        }
        "key" => {
            let action = rest.first().map(|s| s.as_str()).unwrap_or("tap");
            let control = rest.get(1).map(|s| s.as_str()).ok_or("key requires <down|up|tap> <control>")?;
            Ok(PipeRequest { slot, cmd: "key".into(), args: json!({"action": action, "control": control}) })
        }
        "move" => {
            let x = rest.first().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
            let z = rest.get(1).and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
            let frames = rest.get(2).and_then(|s| s.parse::<u64>().ok()).unwrap_or(10);
            Ok(PipeRequest { slot, cmd: "move".into(), args: json!({"x": x, "z": z, "frames": frames}) })
        }
        "look" => {
            let yaw = rest.first().and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
            let pitch = rest.get(1).and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
            Ok(PipeRequest { slot, cmd: "look".into(), args: json!({"yaw": yaw, "pitch": pitch}) })
        }
        "click" => {
            let sel = rest.join(" ");
            Ok(PipeRequest { slot, cmd: "click".into(), args: json!({"selector": sel}) })
        }
        "hover" => {
            let sel = rest.join(" ");
            Ok(PipeRequest { slot, cmd: "hover".into(), args: json!({"selector": sel}) })
        }
        "fill" => {
            let sel = rest.first().ok_or("fill requires <selector> <value>")?;
            let val = if rest.len() > 1 { rest[1..].join(" ") } else { String::new() };
            Ok(PipeRequest { slot, cmd: "fill".into(), args: json!({"selector": sel, "value": val}) })
        }
        "dom" => {
            let sel = rest.join(" ");
            let args = if sel.is_empty() { json!({}) } else { json!({"selector": sel}) };
            Ok(PipeRequest { slot, cmd: "dom".into(), args })
        }
        "audit" => {
            let full = rest.iter().any(|a| a == "--full");
            Ok(PipeRequest { slot, cmd: "audit".into(), args: json!({"full": full}) })
        }
        "panel" => {
            let action = rest.first().map(|s| s.as_str()).unwrap_or("open");
            let name = rest.get(1).map(|s| s.as_str()).unwrap_or("pause");
            Ok(PipeRequest { slot, cmd: "panel".into(), args: json!({"action": action, "name": name}) })
        }
        "state" | "errors" | "release" | "rect" => Ok(PipeRequest {
            slot,
            cmd: verb.into(),
            args: json!({}),
        }),
        "eval" => {
            let expr = rest.join(" ");
            Ok(PipeRequest { slot, cmd: "eval".into(), args: json!({"expr": expr}) })
        }
        "shot" => {
            let mut path_str = "";
            let mut i = 0;
            while i < rest.len() {
                if rest[i] == "--q" {
                    i += 2;
                    continue;
                }
                if !rest[i].starts_with("--") && path_str.is_empty() {
                    path_str = &rest[i];
                }
                i += 1;
            }
            if path_str.is_empty() {
                return Err("shot requires output path".into());
            }
            let abs = absolutize(path_str);
            let dom = rest.iter().any(|a| a == "--dom");
            let full_page = rest.iter().any(|a| a == "--full-page");
            let fresh = rest.iter().any(|a| a == "--fresh");
            let q = parse_flag_val(rest, "--q").and_then(|s| s.parse::<u8>().ok()).unwrap_or(85);
            Ok(PipeRequest {
                slot,
                cmd: "shot".into(),
                args: json!({"path": abs, "dom": dom, "fullPage": full_page, "fresh": fresh, "quality": q}),
            })
        }
        "bench" => {
            let frames = parse_flag_val(rest, "--frames").and_then(|s| s.parse::<u64>().ok()).unwrap_or(120);
            let slots = parse_flag_val(rest, "--slots").and_then(|s| s.parse::<u64>().ok()).unwrap_or(1);
            Ok(PipeRequest { slot, cmd: "bench".into(), args: json!({"frames": frames, "slots": slots}) })
        }
        _ => Err(format!("unknown verb '{verb}'")),
    }
}

fn absolutize(p: &str) -> String {
    let path = Path::new(p);
    if path.is_absolute() {
        p.to_string()
    } else {
        env::current_dir()
            .map(|c| c.join(path).display().to_string())
            .unwrap_or_else(|_| p.to_string())
    }
}

fn print_resp(resp: &PipeResponse) -> bool {
    if resp.ok {
        if let Some(d) = &resp.data {
            println!("{}", serde_json::to_string(d).unwrap_or_default());
        } else {
            println!("{{\"ok\":true}}");
        }
        true
    } else {
        eprintln!("ERR: {}", resp.error.as_deref().unwrap_or("unknown"));
        false
    }
}

fn main() -> ExitCode {
    let raw_args: Vec<String> = env::args().skip(1).collect();
    if raw_args.is_empty() {
        eprintln!("usage: tide [--slot N] [--batch] <up|down|status|slot|open|viewport|emulate|scroll|step|key|move|look|click|hover|fill|dom|audit|panel|state|eval|shot|bench|logs|errors|test> ...");
        return ExitCode::from(1);
    }

    // Parse leading flags
    let mut slot: Option<usize> = None; // the bridge takes 0, but `emulate` then means every browser
    let mut batch = false;
    let mut idx = 0;
    while idx < raw_args.len() {
        match raw_args[idx].as_str() {
            "--slot" => {
                if let Some(v) = raw_args.get(idx + 1) {
                    slot = v.parse::<usize>().ok();
                    idx += 2;
                    continue;
                }
            }
            "--batch" => {
                batch = true;
                idx += 1;
                continue;
            }
            _ => break,
        }
        break;
    }
    let args = &raw_args[idx..];
    if !batch {
        if let Some(first) = args.first() {
            if first == "up" {
                return cmd_up(&args[1..]);
            }
            if first == "test" {
                return cmd_test(args.get(1).map(|s| s.as_str()));
            }
        }
    }

    let Some(mut pipe) = open_pipe() else {
        eprintln!("tidebridge is not running (start with: tide.exe up)");
        return ExitCode::from(1);
    };

    if batch {
        let stdin = io::stdin();
        let mut all_ok = true;
        for line in stdin.lock().lines().flatten() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let toks: Vec<String> = trimmed.split_whitespace().map(|s| s.to_string()).collect();
            let req = match build_request(slot, &toks) {
                Ok(r) => r,
                Err(e) => {
                    eprintln!("ERR: {e}");
                    all_ok = false;
                    continue;
                }
            };
            match send_pipe(&mut pipe, &req) {
                Ok(resp) => {
                    if !print_resp(&resp) {
                        all_ok = false;
                    }
                }
                Err(e) => {
                    eprintln!("ERR: {e}");
                    return ExitCode::from(1);
                }
            }
        }
        return if all_ok { ExitCode::SUCCESS } else { ExitCode::from(1) };
    }

    let chains = split_chains(args);
    for toks in chains {
        let req = match build_request(slot, &toks) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("ERR: {e}");
                return ExitCode::from(1);
            }
        };
        match send_pipe(&mut pipe, &req) {
            Ok(resp) => {
                if !print_resp(&resp) {
                    return ExitCode::from(1);
                }
            }
            Err(e) => {
                eprintln!("ERR: {e}");
                return ExitCode::from(1);
            }
        }
    }
    ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::*;

    fn toks(xs: &[&str]) -> Vec<String> {
        xs.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn fresh_checkout_says_what_is_missing() {
        let dir = env::temp_dir().join(format!("tide-fresh-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(not_ready(&dir, false, false).unwrap().contains("npm install"));
        std::fs::create_dir_all(dir.join("node_modules")).unwrap();
        assert!(not_ready(&dir, false, false).unwrap().contains("npm run build"));
        assert!(not_ready(&dir, true, false).is_none() && not_ready(&dir, false, true).is_none());
        std::fs::create_dir_all(dir.join(".next")).unwrap();
        std::fs::write(dir.join(".next/BUILD_ID"), "x").unwrap();
        assert!(not_ready(&dir, false, false).is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn parse_responsive_verbs() {
        let r = build_request(Some(2), &toks(&["open", "duel", "--seed-armory", "--panel", "inventory", "--viewport", "390x844"])).unwrap();
        assert_eq!(r.slot, Some(2));
        assert_eq!(r.cmd, "open");
        assert_eq!(r.args["panel"], "inventory");
        assert_eq!(r.args["seedArmory"], true);
        assert_eq!(r.args["width"], 390);
        assert_eq!(r.args["height"], 844);

        let vp = build_request(Some(1), &toks(&["viewport", "844x390"])).unwrap();
        assert_eq!(vp.cmd, "viewport");
        assert_eq!(vp.args["width"], 844);
        assert_eq!(vp.args["height"], 390);

        let em = build_request(Some(1), &toks(&["emulate", "--touch", "--pointer", "coarse", "--reduced-motion"])).unwrap();
        assert_eq!(em.cmd, "emulate");
        assert_eq!(em.args["touch"], true);
        assert_eq!(em.args["pointer"], "coarse");
        assert_eq!(em.args["reducedMotion"], true);

        let sc = build_request(Some(0), &toks(&["scroll", "--by", "400"])).unwrap();
        assert_eq!(sc.cmd, "scroll");
        assert_eq!(sc.args["dy"], 400.0);

        let sc2 = build_request(Some(0), &toks(&["scroll", "bottom"])).unwrap();
        assert_eq!(sc2.args["to"], "bottom");

        let hv = build_request(Some(0), &toks(&["hover", "text=Playtest"])).unwrap();
        assert_eq!(hv.cmd, "hover");
        assert_eq!(hv.args["selector"], "text=Playtest");

        let fl = build_request(Some(0), &toks(&["fill", "#search", "coral", "blade"])).unwrap();
        assert_eq!(fl.cmd, "fill");
        assert_eq!(fl.args["selector"], "#search");
        assert_eq!(fl.args["value"], "coral blade");

        let au = build_request(Some(3), &toks(&["audit", "--full"])).unwrap();
        assert_eq!(au.cmd, "audit");
        assert_eq!(au.args["full"], true);

        let sh = build_request(Some(0), &toks(&["shot", "out.jpg", "--full-page"])).unwrap();
        assert_eq!(sh.cmd, "shot");
        assert_eq!(sh.args["fullPage"], true);
    }
}
