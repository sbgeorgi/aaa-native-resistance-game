//! ATTRIBUTES mode: per-byte deltas against the previous element, packed in groups of 16.
use base::{bail, par, Res};

const GROUP: usize = 16;
/// elements per block: the most the format allows for this stride
fn block_len(stride: usize) -> usize {
    ((8192 / stride) & !15).min(256)
}
fn stride_ok(stride: usize) -> bool {
    (4..=256).contains(&stride) && stride % 4 == 0
}

/// Encodes `data` (whole elements of `stride` bytes) as codec v0, header 0xa0, which every meshopt decoder reads.
/// Panics unless `stride` is a multiple of 4 in 4..=256 and divides `data.len()`: both are the caller's own choice.
pub fn encode_vertex(data: &[u8], stride: usize) -> Vec<u8> {
    assert!(stride_ok(stride), "encode_vertex: stride {stride} must be a multiple of 4 in 4..=256");
    assert!(data.len() % stride == 0, "encode_vertex: {} bytes are not whole elements of {stride}", data.len());
    let (count, bl) = (data.len() / stride, block_len(stride));
    let blocks = par::map(count.div_ceil(bl), |b| encode_block(data, stride, b * bl, bl.min(count - b * bl)));
    let tail = stride.max(32);
    let mut out = Vec::with_capacity(1 + blocks.iter().map(Vec::len).sum::<usize>() + tail);
    out.push(0xa0);
    blocks.iter().for_each(|b| out.extend_from_slice(b));
    out.resize(out.len() + tail - stride, 0);
    if count > 0 {
        out.extend_from_slice(&data[..stride]);
    } else {
        out.resize(out.len() + stride, 0);
    }
    out
}

fn encode_block(data: &[u8], stride: usize, start: usize, n: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(n * stride / 2);
    let groups = n.div_ceil(GROUP);
    for k in 0..stride {
        let mut d = [0u8; 256];
        let mut prev = data[start.saturating_sub(1) * stride + k];
        for i in 0..n {
            let v = data[(start + i) * stride + k];
            let s = v.wrapping_sub(prev) as i8;
            d[i] = ((s << 1) ^ (s >> 7)) as u8;
            prev = v;
        }
        let head = out.len();
        out.resize(head + groups.div_ceil(4), 0);
        for (g, v) in d.chunks_exact(GROUP).take(groups).enumerate() {
            let over = |limit: u8| v.iter().filter(|&&x| x >= limit).count();
            let (two, four) = (4 + over(3), 8 + over(15));
            // ties: raw bytes first, then the narrower width
            let code = if over(1) == 0 {
                0
            } else if two < GROUP && two <= four {
                1
            } else if four < GROUP {
                2
            } else {
                3
            };
            out[head + g / 4] |= code << (g % 4 * 2);
            match code {
                1 => pack::<2>(v, &mut out),
                2 => pack::<4>(v, &mut out),
                3 => out.extend_from_slice(v),
                _ => {}
            }
        }
    }
    out
}

/// values of `BITS` bits, first value in the high bits; all ones means "the real byte follows the packed part"
fn pack<const BITS: usize>(v: &[u8], out: &mut Vec<u8>) {
    let max = (1u8 << BITS) - 1;
    for c in v.chunks_exact(8 / BITS) {
        out.push(c.iter().fold(0, |a, &x| (a << BITS) | x.min(max)));
    }
    out.extend(v.iter().filter(|&&x| x >= max));
}

fn take<'a>(data: &mut &'a [u8], n: usize) -> Res<&'a [u8]> {
    if data.len() < n {
        bail!("meshopt vertex data ends early: wrong byteLength, count or byteStride, or a damaged buffer");
    }
    let (a, b) = data.split_at(n);
    *data = b;
    Ok(a)
}

fn unpack<const BITS: usize>(data: &mut &[u8], out: &mut [u8]) -> Res<()> {
    let max = (1u8 << BITS) - 1;
    let packed = take(data, GROUP * BITS / 8)?;
    for (c, &byte) in out.chunks_exact_mut(8 / BITS).zip(packed) {
        for (i, o) in c.iter_mut().enumerate() {
            // 1-bit values are stored low bit first, wider ones high bits first
            let shift = if BITS == 1 { i } else { 8 - BITS * (i + 1) };
            *o = (byte >> shift) & max;
        }
    }
    for o in out.iter_mut() {
        if *o == max {
            *o = take(data, 1)?[0];
        }
    }
    Ok(())
}

/// one byte position of one block: a 2-bit width code per group, then the groups
fn groups(data: &mut &[u8], out: &mut [u8], widths: [u8; 4]) -> Res<()> {
    let head = take(data, (out.len() / GROUP).div_ceil(4))?;
    for (g, o) in out.chunks_exact_mut(GROUP).enumerate() {
        match widths[(head[g / 4] >> (g % 4 * 2)) as usize & 3] {
            0 => o.fill(0),
            1 => unpack::<1>(data, o)?,
            2 => unpack::<2>(data, o)?,
            4 => unpack::<4>(data, o)?,
            _ => o.copy_from_slice(take(data, GROUP)?),
        }
    }
    Ok(())
}

#[inline]
fn unzig8(v: u8) -> u8 {
    (v >> 1) ^ (v & 1).wrapping_neg()
}
#[inline]
fn unzig16(v: u16) -> u16 {
    (v >> 1) ^ (v & 1).wrapping_neg()
}

/// Decodes `count` elements of `stride` bytes from a codec v0 (0xa0) or v1 (0xa1) stream.
/// `buf` must be exactly the compressed view (the glTF extension's byteLength).
pub fn decode_vertex(buf: &[u8], count: usize, stride: usize) -> Res<Vec<u8>> {
    if !stride_ok(stride) {
        bail!("meshopt byteStride {stride} is not a multiple of 4 in 4..=256");
    }
    let v1 = match buf.first() {
        Some(0xa0) => false,
        Some(0xa1) => true,
        h => bail!("meshopt vertex header is {h:?}, expected 0xa0 or 0xa1: not ATTRIBUTES data"),
    };
    let channels = stride / 4;
    let (keep, tail) = if v1 { (stride + channels, (stride + channels).max(24)) } else { (stride, stride.max(32)) };
    if buf.len() < 1 + tail {
        bail!("meshopt vertex data is {} bytes, shorter than its {tail} byte tail", buf.len());
    }
    let mut data = &buf[1..buf.len() - tail];
    let last = &buf[buf.len() - keep..];
    let bl = block_len(stride);
    // smallest a block can be, so a huge count is refused before anything is allocated
    let floor = if v1 { channels } else { stride * bl.div_ceil(GROUP * 4) };
    let fits = count.checked_mul(stride).is_some_and(|n| n <= crate::MAX_BYTES);
    if !fits || (count / bl).saturating_mul(floor) > data.len() {
        bail!("meshopt count {count} x byteStride {stride} is far more than {} bytes can hold", buf.len());
    }
    let mut out = crate::buffer(count * stride)?;
    let mut prev = [0u8; 256];
    prev[..stride].copy_from_slice(&last[..stride]);
    let mut d = [[0u8; 256]; 4];
    for block in out.chunks_mut(bl * stride) {
        let n = block.len() / stride;
        let aligned = n.next_multiple_of(GROUP);
        let control = if v1 { take(&mut data, channels)? } else { &[] };
        for c in 0..channels {
            for (j, d) in d.iter_mut().enumerate() {
                match control.get(c).map(|x| x >> (j * 2) & 3) {
                    None => groups(&mut data, &mut d[..aligned], [0, 2, 4, 8])?,
                    Some(0) => groups(&mut data, &mut d[..aligned], [0, 1, 2, 4])?,
                    Some(1) => groups(&mut data, &mut d[..aligned], [1, 2, 4, 8])?,
                    Some(2) => d[..n].fill(0),
                    _ => d[..n].copy_from_slice(take(&mut data, n)?),
                }
            }
            // low nibble: how deltas combine; high nibble: the xor mode's rotation, ignored by the others
            let mode = if v1 { last[stride + c] } else { 0 };
            let p: &mut [u8; 4] = (&mut prev[c * 4..c * 4 + 4]).try_into().unwrap();
            let elements = block.chunks_exact_mut(stride).map(|e| &mut e[c * 4..c * 4 + 4]);
            match mode & 15 {
                0 => {
                    for (i, e) in elements.enumerate() {
                        for j in 0..4 {
                            p[j] = p[j].wrapping_add(unzig8(d[j][i]));
                        }
                        e.copy_from_slice(p);
                    }
                }
                1 => {
                    for (i, e) in elements.enumerate() {
                        for j in [0, 2] {
                            let v = u16::from_le_bytes([p[j], p[j + 1]]).wrapping_add(unzig16(u16::from_le_bytes([d[j][i], d[j + 1][i]])));
                            [p[j], p[j + 1]] = v.to_le_bytes();
                        }
                        e.copy_from_slice(p);
                    }
                }
                2 => {
                    for (i, e) in elements.enumerate() {
                        let delta = u32::from_le_bytes([d[0][i], d[1][i], d[2][i], d[3][i]]).rotate_right(mode as u32 >> 4);
                        *p = (u32::from_le_bytes(*p) ^ delta).to_le_bytes();
                        e.copy_from_slice(p);
                    }
                }
                _ => bail!("meshopt channel mode {mode:#04x} is invalid"),
            }
        }
    }
    if !data.is_empty() {
        bail!("meshopt vertex data has {} unused bytes: wrong count or byteStride", data.len());
    }
    Ok(out)
}
