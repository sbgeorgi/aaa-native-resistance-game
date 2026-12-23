//! TRIANGLES mode (edge and vertex FIFOs, one code byte for most triangles) and INDICES mode (plain deltas).
use base::{bail, Res};

/// the 16 common "two other vertices" bytes, stored at the end of every stream
const AUX: [u8; 16] = [0x00, 0x76, 0x87, 0x56, 0x67, 0x78, 0xa9, 0x86, 0x65, 0x89, 0x68, 0x98, 0x01, 0x69, 0, 0];
const NONE: u32 = u32::MAX;

/// state both directions keep in step
struct Fifo {
    edge: [[u32; 2]; 16],
    vert: [u32; 16],
    e: usize,
    v: usize,
    next: u32,
    last: u32,
}

impl Fifo {
    fn new() -> Fifo {
        Fifo { edge: [[NONE; 2]; 16], vert: [NONE; 16], e: 0, v: 0, next: 0, last: 0 }
    }
    /// i = 0 is the newest
    #[inline]
    fn edge(&self, i: usize) -> [u32; 2] {
        self.edge[self.e.wrapping_sub(1 + i) & 15]
    }
    #[inline]
    fn vert(&self, i: usize) -> u32 {
        self.vert[self.v.wrapping_sub(1 + i) & 15]
    }
    /// position of `x` among the `range` newest vertices. An empty slot never matches: the encoder empties them
    /// at a restart and the decoder does not, so matching one would corrupt the index u32::MAX.
    #[inline]
    fn find(&self, mut range: std::ops::Range<usize>, x: u32) -> Option<usize> {
        range.find(|&i| x != NONE && self.vert(i) == x)
    }
    #[inline]
    fn push_edge(&mut self, a: u32, b: u32) {
        self.edge[self.e] = [a, b];
        self.e = (self.e + 1) & 15;
    }
    #[inline]
    fn push_vert(&mut self, a: u32) {
        self.vert[self.v] = a;
        self.v = (self.v + 1) & 15;
    }
    #[inline]
    fn fresh(&mut self) -> u32 {
        let n = self.next;
        self.next = n.wrapping_add(1);
        n
    }
}

fn put_varint(out: &mut Vec<u8>, mut v: u32) {
    while v >= 128 {
        out.push(v as u8 | 128);
        v >>= 7;
    }
    out.push(v as u8);
}
fn zig(d: u32) -> u32 {
    (d << 1) ^ ((d as i32 >> 31) as u32)
}
fn unzig(v: u32) -> u32 {
    (v >> 1) ^ (v & 1).wrapping_neg()
}

/// Encodes a triangle list as codec v1, header 0xe1. Winding is kept but a triangle may come back rotated
/// (abc as bca or cab). Run `optimize_cache` and `optimize_fetch` first, or the output is several times larger.
/// Panics if the length is not a multiple of 3.
pub fn encode_index(indices: &[u32]) -> Vec<u8> {
    assert!(indices.len() % 3 == 0, "encode_index: {} indices are not whole triangles", indices.len());
    let mut f = Fifo::new();
    let mut code = Vec::with_capacity(1 + indices.len() / 2);
    code.push(0xe1);
    let mut data = Vec::new();
    let explicit = |f: &mut Fifo, data: &mut Vec<u8>, i: u32| {
        put_varint(data, zig(i.wrapping_sub(f.last)));
        f.last = i;
    };
    for t in indices.chunks_exact(3) {
        let t = [t[0], t[1], t[2]];
        let hit = (0..15).find_map(|i| {
            let e = f.edge(i);
            (0..3).find(|&r| e == [t[r], t[(r + 1) % 3]]).map(|r| (i, r))
        });
        if let Some((fe, r)) = hit {
            let (a, b, c) = (t[r], t[(r + 1) % 3], t[(r + 2) % 3]);
            let fec = match f.find(1..13, c) {
                Some(i) => i as u8,
                None if c == f.next => {
                    f.next = f.next.wrapping_add(1);
                    0
                }
                None if c.wrapping_add(1) == f.last => 13,
                None if c == f.last.wrapping_add(1) => 14,
                None => 15,
            };
            code.push((fe as u8) << 4 | fec);
            match fec {
                13 | 14 => f.last = c,
                15 => explicit(&mut f, &mut data, c),
                _ => {}
            }
            if fec == 0 || fec >= 13 {
                f.push_vert(c);
            }
            f.push_edge(c, b);
            f.push_edge(a, c);
        } else {
            // the decoder can take "next" implicitly only for the first vertex
            let r = if t[1] == f.next { 1 } else if t[2] == f.next { 2 } else { 0 };
            let (a, b, c) = (t[r], t[(r + 1) % 3], t[(r + 2) % 3]);
            // a second stream glued on: restart the counter
            let reset = [a, b, c] == [0, 1, 2] && f.next > 0;
            if reset {
                f.next = 0;
                f.vert = [NONE; 16];
            }
            let (fb, fc) = (f.find(0..14, b), f.find(0..14, c));
            let mut pick = |found: Option<usize>, x: u32| match found {
                Some(i) => i as u8 + 1,
                None if x == f.next => {
                    f.next = f.next.wrapping_add(1);
                    0
                }
                None => 15,
            };
            let fea = pick(None, a);
            let (feb, fec) = (pick(fb, b), pick(fc, c));
            let aux = feb << 4 | fec;
            match AUX[..14].iter().position(|&x| x == aux) {
                Some(i) if fea == 0 && !reset => code.push(0xf0 | i as u8),
                _ => {
                    code.push(0xfe | (fea != 0) as u8);
                    data.push(aux);
                }
            }
            for (fe, x) in [(fea, a), (feb, b), (fec, c)] {
                if fe == 15 {
                    explicit(&mut f, &mut data, x);
                }
            }
            f.push_vert(a);
            if feb == 0 || feb == 15 {
                f.push_vert(b);
            }
            if fec == 0 || fec == 15 {
                f.push_vert(c);
            }
            f.push_edge(b, a);
            f.push_edge(c, b);
            f.push_edge(a, c);
        }
    }
    code.extend_from_slice(&data);
    code.extend_from_slice(&AUX);
    code
}

struct Reader<'a>(&'a [u8]);
impl Reader<'_> {
    fn byte(&mut self) -> Res<u8> {
        let Some((&b, rest)) = self.0.split_first() else {
            bail!("meshopt index data ends early: wrong byteLength or count, or a damaged buffer");
        };
        self.0 = rest;
        Ok(b)
    }
    fn varint(&mut self) -> Res<u32> {
        let mut v = 0;
        for shift in (0..35).step_by(7) {
            let b = self.byte()?;
            v |= ((b & 127) as u32) << shift;
            if b < 128 {
                return Ok(v);
            }
        }
        bail!("meshopt index data has a number longer than 5 bytes")
    }
    fn end(&self) -> Res<()> {
        if !self.0.is_empty() {
            bail!("meshopt index data has {} unused bytes: wrong count or mode", self.0.len());
        }
        Ok(())
    }
}

/// Decodes `count` indices of a TRIANGLES stream (0xe1, or the older 0xe0). The indices are not range checked:
/// check them against the vertex count (`Mesh::check`).
pub fn decode_index(buf: &[u8], count: usize) -> Res<Vec<u32>> {
    let fec_max = match buf.first() {
        Some(0xe1) => 13,
        Some(0xe0) => 15,
        h => bail!("meshopt index header is {h:?}, expected 0xe1 or 0xe0: not TRIANGLES data"),
    };
    if count % 3 != 0 {
        bail!("meshopt triangle count {count} is not a multiple of 3");
    }
    if buf.len() < 17 || count / 3 > buf.len() - 17 {
        bail!("meshopt count {count} needs more than the {} bytes given", buf.len());
    }
    let (codes, data) = buf[1..buf.len() - 16].split_at(count / 3);
    let aux_table = &buf[buf.len() - 16..];
    let mut data = Reader(data);
    let mut f = Fifo::new();
    let mut out = Vec::with_capacity(count);
    let explicit = |f: &mut Fifo, data: &mut Reader| -> Res<u32> {
        f.last = f.last.wrapping_add(unzig(data.varint()?));
        Ok(f.last)
    };
    for &code in codes {
        if code < 0xf0 {
            let [a, b] = f.edge((code >> 4) as usize);
            let fec = code & 15;
            let c = if fec == 0 {
                f.fresh()
            } else if fec < fec_max {
                f.vert(fec as usize)
            } else if fec != 15 {
                f.last = if fec == 13 { f.last.wrapping_sub(1) } else { f.last.wrapping_add(1) };
                f.last
            } else {
                explicit(&mut f, &mut data)?
            };
            if fec == 0 || fec >= fec_max {
                f.push_vert(c);
            }
            f.push_edge(c, b);
            f.push_edge(a, c);
            out.extend_from_slice(&[a, b, c]);
        } else {
            let (aux, fea) = if code < 0xfe {
                (aux_table[(code & 15) as usize], 0)
            } else {
                let aux = data.byte()?;
                if aux == 0 {
                    f.next = 0;
                }
                (aux, if code == 0xfe { 0 } else { 15 })
            };
            let (feb, fec) = (aux >> 4, aux & 15);
            // table entries never mean "explicit"
            if code < 0xfe && (feb == 15 || fec == 15) {
                bail!("meshopt index table holds {aux:#04x}, which the format forbids");
            }
            let mut a = if fea == 0 { f.fresh() } else { 0 };
            let mut b = match feb {
                0 => f.fresh(),
                15 => 0,
                i => f.vert(i as usize - 1),
            };
            let mut c = match fec {
                0 => f.fresh(),
                15 => 0,
                i => f.vert(i as usize - 1),
            };
            if fea == 15 {
                a = explicit(&mut f, &mut data)?;
            }
            if feb == 15 {
                b = explicit(&mut f, &mut data)?;
            }
            if fec == 15 {
                c = explicit(&mut f, &mut data)?;
            }
            f.push_vert(a);
            if feb == 0 || feb == 15 {
                f.push_vert(b);
            }
            if fec == 0 || fec == 15 {
                f.push_vert(c);
            }
            f.push_edge(b, a);
            f.push_edge(c, b);
            f.push_edge(a, c);
            out.extend_from_slice(&[a, b, c]);
        }
    }
    data.end()?;
    Ok(out)
}

/// Encodes any index list (strips, lines, sparse indices) as an INDICES stream, header 0xd1.
/// Panics on an index of 2^30 or more: the format holds 31-bit steps.
pub fn encode_index_sequence(indices: &[u32]) -> Vec<u8> {
    let mut out = vec![0xd1];
    let mut last = [0u32; 2];
    let mut cur = 0;
    for &i in indices {
        assert!(i < 1 << 30, "encode_index_sequence: index {i} is 2^30 or more");
        // two baselines: switch when the step from this one grows, so two interleaved runs stay short
        cur ^= ((i.wrapping_sub(last[cur]) as i32).unsigned_abs() >= 30) as usize;
        put_varint(&mut out, zig(i.wrapping_sub(last[cur])) << 1 | cur as u32);
        last[cur] = i;
    }
    out.extend_from_slice(&[0; 4]);
    out
}

/// Decodes `count` indices of an INDICES stream (0xd1).
pub fn decode_index_sequence(buf: &[u8], count: usize) -> Res<Vec<u32>> {
    if buf.first() != Some(&0xd1) {
        bail!("meshopt index sequence header is {:?}, expected 0xd1: not INDICES data", buf.first());
    }
    if buf.len() < 5 || count > buf.len() - 5 {
        bail!("meshopt count {count} needs more than the {} bytes given", buf.len());
    }
    let mut data = Reader(&buf[1..buf.len() - 4]);
    let mut last = [0u32; 2];
    let mut out = Vec::with_capacity(count);
    for _ in 0..count {
        let v = data.varint()?;
        let cur = (v & 1) as usize;
        last[cur] = last[cur].wrapping_add(unzig(v >> 1));
        out.push(last[cur]);
    }
    data.end()?;
    Ok(out)
}
