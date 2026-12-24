//! Fast cached static asset server + transparent HTTP reverse proxy to Next.js upstream.
//! Serves all `/models`, `/textures`, `/flora`, `/creatures`, `/items`, `/art`, `/images`, `/scenes`
//! directly from RAM/disk with immutable cache headers, bypassing Node.js completely.

use std::collections::HashMap;
use std::fs;
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::Duration;

const ASSET_PREFIXES: &[&str] = &[
    "/models/",
    "/textures/",
    "/flora/",
    "/creatures/",
    "/items/",
    "/art/",
    "/images/",
    "/scenes/",
];

const MAX_CACHE_BYTES: usize = 256 * 1024 * 1024;

pub fn is_static_asset(path: &str) -> bool {
    ASSET_PREFIXES.iter().any(|p| path.starts_with(p))
}

pub fn mime_for_path(path: &str) -> &'static str {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".glb") {
        "model/gltf-binary"
    } else if lower.ends_with(".gltf") {
        "model/gltf+json"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".json") {
        "application/json"
    } else if lower.ends_with(".wasm") {
        "application/wasm"
    } else if lower.ends_with(".js") {
        "application/javascript"
    } else if lower.ends_with(".css") {
        "text/css"
    } else {
        "application/octet-stream"
    }
}

/// Safely resolve a URL path under `public_dir`, rejecting any `..` or root-escape segments.
pub fn resolve_safe_asset(public_dir: &Path, url_path: &str) -> Option<PathBuf> {
    let clean = url_path.split('?').next().unwrap_or(url_path);
    if !is_static_asset(clean) || clean.contains('\\') || clean.contains('\0') {
        return None;
    }
    let rel = Path::new(clean.trim_start_matches('/'));
    for comp in rel.components() {
        match comp {
            Component::Normal(_) => {}
            _ => return None,
        }
    }
    Some(public_dir.join(rel))
}

struct AssetCache {
    files: HashMap<String, (Vec<u8>, &'static str)>,
    total_bytes: usize,
}

pub fn start_proxy_server(
    bind_port: u16,
    upstream_host: String,
    upstream_port: u16,
    public_dir: PathBuf,
    used: Arc<AtomicBool>,
) -> io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", bind_port))?;
    let cache = Arc::new(RwLock::new(AssetCache {
        files: HashMap::new(),
        total_bytes: 0,
    }));
    thread::spawn(move || {
        for incoming in listener.incoming().flatten() {
            let _ = incoming.set_nodelay(true);
            let cache = Arc::clone(&cache);
            let public_dir = public_dir.clone();
            let upstream_host = upstream_host.clone();
            let used = Arc::clone(&used);
            thread::spawn(move || {
                let _ = handle_http(incoming, &upstream_host, upstream_port, &public_dir, &cache, &used);
            });
        }
    });
    Ok(())
}

fn read_http_head(stream: &mut TcpStream) -> io::Result<(Vec<u8>, usize)> {
    let mut buf = Vec::with_capacity(2048);
    let mut tmp = [0u8; 4096];
    loop {
        let n = stream.read(&mut tmp)?;
        if n == 0 {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "eof"));
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            return Ok((buf, pos + 4));
        }
        if buf.len() > 64 * 1024 {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "header too large"));
        }
    }
}

fn handle_http(
    mut client: TcpStream,
    upstream_host: &str,
    upstream_port: u16,
    public_dir: &Path,
    cache: &RwLock<AssetCache>,
    used: &AtomicBool,
) -> io::Result<()> {
    let _ = client.set_read_timeout(Some(Duration::from_secs(30)));
    let (raw, head_end) = read_http_head(&mut client)?;
    used.store(true, Ordering::Relaxed);
    let head = String::from_utf8_lossy(&raw[..head_end]);
    let mut lines = head.lines();
    let req_line = lines.next().unwrap_or("");
    let mut parts = req_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let target = parts.next().unwrap_or("/");
    let clean_path = target.split('?').next().unwrap_or("/");

    if (method == "GET" || method == "HEAD") && is_static_asset(clean_path) {
        if let Some(entry) = cache.read().ok().and_then(|c| c.files.get(clean_path).cloned()) {
            return write_asset(&mut client, method, entry.1, &entry.0);
        }
        if let Some(disk_path) = resolve_safe_asset(public_dir, clean_path) {
            if let Ok(bytes) = fs::read(&disk_path) {
                let mime = mime_for_path(clean_path);
                let res = write_asset(&mut client, method, mime, &bytes);
                if let Ok(mut c) = cache.write() {
                    if c.total_bytes + bytes.len() <= MAX_CACHE_BYTES {
                        c.total_bytes += bytes.len();
                        c.files.insert(clean_path.to_string(), (bytes, mime));
                    }
                }
                return res;
            }
        }
        let body = b"Not Found";
        let resp = format!(
            "HTTP/1.1 404 Not Found\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        );
        client.write_all(resp.as_bytes())?;
        if method == "GET" {
            client.write_all(body)?;
        }
        return Ok(());
    }

    // Reverse proxy everything else directly to upstream Next.js server
    let mut upstream = TcpStream::connect((upstream_host, upstream_port))?;
    let _ = upstream.set_nodelay(true);
    let _ = upstream.set_read_timeout(Some(Duration::from_secs(60)));
    upstream.write_all(&raw)?;
    upstream.flush()?;

    // Bidirectional relay (works for regular HTTP, chunked responses, AND upgrade/HMR if needed)
    let is_upgrade = head.to_ascii_lowercase().contains("upgrade: websocket");
    if is_upgrade {
        let mut c2 = client.try_clone()?;
        let mut u2 = upstream.try_clone()?;
        let t = thread::spawn(move || {
            let _ = io::copy(&mut c2, &mut u2);
        });
        let _ = io::copy(&mut upstream, &mut client);
        let _ = t.join();
    } else {
        // Simple half-close forward when client sends Content-Length=0 / GET
        let _ = io::copy(&mut upstream, &mut client);
    }
    Ok(())
}

fn write_asset(stream: &mut TcpStream, method: &str, mime: &str, body: &[u8]) -> io::Result<()> {
    let hdr = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: public, max-age=31536000, immutable\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(hdr.as_bytes())?;
    if method == "GET" {
        stream.write_all(body)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mime_types_correct() {
        assert_eq!(mime_for_path("/models/sovereign.glb"), "model/gltf-binary");
        assert_eq!(mime_for_path("/textures/sand.jpg"), "image/jpeg");
        assert_eq!(mime_for_path("/textures/frond.webp"), "image/webp");
        assert_eq!(mime_for_path("/images/a.png"), "image/png");
    }

    #[test]
    fn path_traversal_blocked() {
        let base = Path::new(r"C:\repo\public");
        assert!(resolve_safe_asset(base, "/models/../secrets.txt").is_none());
        assert!(resolve_safe_asset(base, "/models/..\\secrets.txt").is_none());
        assert!(resolve_safe_asset(base, "/api/health").is_none());
        let ok = resolve_safe_asset(base, "/models/sovereign.glb?v=1").unwrap();
        assert_eq!(ok, PathBuf::from(r"C:\repo\public\models\sovereign.glb"));
    }
}
