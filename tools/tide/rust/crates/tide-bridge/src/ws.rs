//! RFC 6455 WebSocket handshake and frame I/O (server & client).

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use sha1::{Digest, Sha1};
use std::io::{self, Read, Write};
use std::net::TcpStream;

const WS_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_WS_PAYLOAD: usize = 64 * 1024 * 1024;

pub const OP_TEXT: u8 = 0x1;
pub const OP_BINARY: u8 = 0x2;
pub const OP_CLOSE: u8 = 0x8;
pub const OP_PING: u8 = 0x9;
pub const OP_PONG: u8 = 0xA;

pub fn ws_accept_key(client_key: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(client_key.trim().as_bytes());
    hasher.update(WS_GUID.as_bytes());
    STANDARD.encode(hasher.finalize())
}

pub fn ws_send_server_frame(stream: &mut TcpStream, opcode: u8, payload: &[u8]) -> io::Result<()> {
    let mut hdr = [0u8; 10];
    hdr[0] = 0x80 | (opcode & 0x0F);
    let hlen = if payload.len() < 126 {
        hdr[1] = payload.len() as u8;
        2
    } else if payload.len() < 65536 {
        hdr[1] = 126;
        hdr[2..4].copy_from_slice(&(payload.len() as u16).to_be_bytes());
        4
    } else {
        hdr[1] = 127;
        hdr[2..10].copy_from_slice(&(payload.len() as u64).to_be_bytes());
        10
    };
    stream.write_all(&hdr[..hlen])?;
    if !payload.is_empty() {
        stream.write_all(payload)?;
    }
    Ok(())
}

/// RFC 6455 client frame (always masked; used for CDP WebSocket).
pub fn ws_send_client_frame(stream: &mut TcpStream, opcode: u8, payload: &[u8]) -> io::Result<()> {
    let mask = [0x37u8, 0xFA, 0x21, 0x3D];
    let mut hdr = [0u8; 14];
    hdr[0] = 0x80 | (opcode & 0x0F);
    let hlen = if payload.len() < 126 {
        hdr[1] = 0x80 | (payload.len() as u8);
        2
    } else if payload.len() < 65536 {
        hdr[1] = 0x80 | 126;
        hdr[2..4].copy_from_slice(&(payload.len() as u16).to_be_bytes());
        4
    } else {
        hdr[1] = 0x80 | 127;
        hdr[2..10].copy_from_slice(&(payload.len() as u64).to_be_bytes());
        10
    };
    hdr[hlen..hlen + 4].copy_from_slice(&mask);
    stream.write_all(&hdr[..hlen + 4])?;
    if !payload.is_empty() {
        let mut masked = vec![0u8; payload.len()];
        for (i, &b) in payload.iter().enumerate() {
            masked[i] = b ^ mask[i & 3];
        }
        stream.write_all(&masked)?;
    }
    Ok(())
}

pub fn ws_recv_frame(stream: &mut TcpStream) -> io::Result<(u8, Vec<u8>)> {
    let mut out = Vec::new();
    let mut first_op = 0u8;
    let mut first = true;
    loop {
        let mut h = [0u8; 2];
        stream.read_exact(&mut h)?;
        let fin = (h[0] & 0x80) != 0;
        let op = h[0] & 0x0F;
        if first {
            first_op = op;
            first = false;
        }
        let masked = (h[1] & 0x80) != 0;
        let mut plen = (h[1] & 0x7F) as usize;
        if plen == 126 {
            let mut ext = [0u8; 2];
            stream.read_exact(&mut ext)?;
            plen = u16::from_be_bytes(ext) as usize;
        } else if plen == 127 {
            let mut ext = [0u8; 8];
            stream.read_exact(&mut ext)?;
            plen = u64::from_be_bytes(ext) as usize;
        }
        if plen > MAX_WS_PAYLOAD || out.len().saturating_add(plen) > MAX_WS_PAYLOAD {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "ws frame too large"));
        }
        let mut mask = [0u8; 4];
        if masked {
            stream.read_exact(&mut mask)?;
        }
        let start = out.len();
        out.resize(start + plen, 0);
        if plen > 0 {
            stream.read_exact(&mut out[start..])?;
            if masked {
                for (i, b) in out[start..].iter_mut().enumerate() {
                    *b ^= mask[i & 3];
                }
            }
        }
        if fin {
            return Ok((first_op, out));
        }
    }
}

/// Encode `[reqId:u32 BE][seq:u64 BE][payload]` decoder helper for host binary shot replies.
pub fn decode_binary_shot(data: &[u8]) -> Option<(u32, u64, &[u8])> {
    if data.len() < 12 {
        return None;
    }
    let req_id = u32::from_be_bytes([data[0], data[1], data[2], data[3]]);
    let seq = u64::from_be_bytes([
        data[4], data[5], data[6], data[7], data[8], data[9], data[10], data[11],
    ]);
    Some((req_id, seq, &data[12..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc6455_accept_vector() {
        assert_eq!(ws_accept_key("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }

    #[test]
    fn binary_shot_header() {
        let mut buf = Vec::new();
        buf.extend_from_slice(&42u32.to_be_bytes());
        buf.extend_from_slice(&9999u64.to_be_bytes());
        buf.extend_from_slice(b"JPEGDATA");
        let (id, seq, payload) = decode_binary_shot(&buf).unwrap();
        assert_eq!(id, 42);
        assert_eq!(seq, 9999);
        assert_eq!(payload, b"JPEGDATA");
    }

    #[test]
    fn binary_shot_too_short() {
        assert!(decode_binary_shot(&[1, 2, 3]).is_none());
    }
}
