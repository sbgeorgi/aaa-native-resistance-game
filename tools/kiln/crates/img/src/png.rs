//! PNG (ISO 15948): every colour type and bit depth, Adam7 and tRNS on read; 8 and 16 bit on write.
use crate::deflate::zlib_filtered;
use crate::{check, crc32, unzlib_max, MAX_PIXELS};
use base::{bail, par, Image, Res};

const SIG: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

/// 16-bit raster with the layout of `base::Image`, for height maps and other data that needs the precision.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Image16 { pub w: usize, pub h: usize, pub ch: usize, pub px: Vec<u16> }

/// decoded samples: one byte each, or big-endian pairs when `wide`
struct Raw { w: usize, h: usize, ch: usize, wide: bool, px: Vec<u8> }

/// Decodes a PNG to 8 bits a channel (16-bit files are rounded). Palettes expand and tRNS becomes an alpha channel.
pub fn png_decode(data: &[u8]) -> Res<Image> {
    let r = read(data)?;
    let px = if r.wide { r.px.chunks_exact(2).map(|p| ((u16::from_be_bytes([p[0], p[1]]) as u32 * 255 + 32895) >> 16) as u8).collect() } else { r.px };
    Ok(Image { w: r.w, h: r.h, ch: r.ch, px })
}

/// Decodes a PNG to 16 bits a channel (8-bit files are scaled by 257).
pub fn png_decode16(data: &[u8]) -> Res<Image16> {
    let r = read(data)?;
    let px = if r.wide { r.px.chunks_exact(2).map(|p| u16::from_be_bytes([p[0], p[1]])).collect() } else { r.px.iter().map(|&x| x as u16 * 257).collect() };
    Ok(Image16 { w: r.w, h: r.h, ch: r.ch, px })
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let p = a as i16 + b as i16 - c as i16;
    let (pa, pb, pc) = ((p - a as i16).abs(), (p - b as i16).abs(), (p - c as i16).abs());
    if pa <= pb && pa <= pc { a } else if pb <= pc { b } else { c }
}

/// the three filters that look left, one pixel (B bytes) at a time so the lanes run side by side
fn unfilter_left<const B: usize>(kind: u8, row: &mut [u8], up: &[u8]) {
    let (mut a, mut c) = ([0u8; B], [0u8; B]);
    for (r, u) in row.chunks_exact_mut(B).zip(up.chunks_exact(B)) {
        for k in 0..B {
            let guess = match kind { 1 => a[k], 3 => ((a[k] as u16 + u[k] as u16) / 2) as u8, _ => paeth(a[k], u[k], c[k]) };
            r[k] = r[k].wrapping_add(guess);
            (a[k], c[k]) = (r[k], u[k]);
        }
    }
}

fn unfilter(kind: u8, row: &mut [u8], up: &[u8], bpp: usize) -> Res<()> {
    match kind {
        0 => {}
        2 => for (r, &u) in row.iter_mut().zip(up) { *r = r.wrapping_add(u); },
        1 | 3 | 4 => match bpp {
            1 => unfilter_left::<1>(kind, row, up),
            2 => unfilter_left::<2>(kind, row, up),
            3 => unfilter_left::<3>(kind, row, up),
            4 => unfilter_left::<4>(kind, row, up),
            6 => unfilter_left::<6>(kind, row, up),
            _ => unfilter_left::<8>(kind, row, up),
        },
        _ => bail!("PNG row has filter type {kind}; only 0 to 4 exist"),
    }
    Ok(())
}

fn read(d: &[u8]) -> Res<Raw> {
    if !d.starts_with(SIG) { bail!("not a PNG file (bad signature)"); }
    let (mut ihdr, mut plte, mut trns, mut idat) = (None, &d[..0], &d[..0], Vec::new());
    let mut i = 8;
    loop {
        let Some(h) = d.get(i..i + 8) else { bail!("PNG is truncated (no IEND chunk)") };
        let n = u32::from_be_bytes(h[..4].try_into().unwrap()) as usize;
        let kind = &h[4..8];
        let Some(body) = d.get(i + 4..).and_then(|r| r.get(..n.checked_add(8)?)) else { bail!("PNG chunk runs past the end of the file (truncated)") };
        let data = &body[4..4 + n];
        // ancillary chunks (lowercase first letter) may be damaged without harming the pixels, except tRNS, which is alpha
        if (kind[0] & 32 == 0 || kind == b"tRNS") && crc32(&body[..4 + n]).to_be_bytes() != body[4 + n..] { bail!("PNG {} chunk fails its CRC (corrupt file)", String::from_utf8_lossy(kind)); }
        if ihdr.is_none() && kind != b"IHDR" { bail!("PNG does not start with IHDR"); }
        match kind {
            b"IHDR" => {
                if n != 13 || ihdr.is_some() { bail!("PNG has a malformed IHDR"); }
                ihdr = Some(data);
            }
            b"PLTE" => plte = data,
            b"tRNS" => trns = data,
            b"IDAT" => idat.extend_from_slice(data),
            b"IEND" => break,
            _ if kind[0] & 32 == 0 => bail!("PNG needs an unknown chunk {}", String::from_utf8_lossy(kind)),
            _ => {}
        }
        i += n + 12;
    }
    let hd = ihdr.unwrap();
    let w = u32::from_be_bytes(hd[..4].try_into().unwrap()) as usize;
    let h = u32::from_be_bytes(hd[4..8].try_into().unwrap()) as usize;
    let (depth, colour, interlace) = (hd[8] as usize, hd[9], hd[12]);
    if w == 0 || h == 0 || w.saturating_mul(h) > MAX_PIXELS { bail!("PNG is {w}x{h}; sizes from 1x1 up to {MAX_PIXELS} pixels are read"); }
    let ok = match colour { 0 => [1, 2, 4, 8, 16].contains(&depth), 3 => [1, 2, 4, 8].contains(&depth), 2 | 4 | 6 => depth == 8 || depth == 16, _ => false };
    if !ok || hd[10] != 0 || hd[11] != 0 || interlace > 1 { bail!("PNG has an invalid header (colour type {colour}, depth {depth}, interlace {interlace})"); }
    let chin = match colour { 2 => 3, 4 => 2, 6 => 4, _ => 1 };
    if colour == 3 && (plte.is_empty() || plte.len() % 3 != 0 || plte.len() > 768) { bail!("PNG palette is missing or malformed"); }
    let keyed = !trns.is_empty() && matches!(colour, 0 | 2 | 3);
    if keyed && colour != 3 && trns.len() != chin * 2 { bail!("PNG tRNS chunk has the wrong size"); }
    let ch = if colour == 3 { 3 } else { chin } + keyed as usize;
    let wide = depth == 16;
    let passes: &[(usize, usize, usize, usize)] =
        if interlace == 0 { &[(0, 0, 1, 1)] } else { &[(0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2), (0, 1, 1, 2)] };
    let size = |p: &(usize, usize, usize, usize)| {
        let (pw, ph) = ((w + p.2 - 1 - p.0) / p.2, (h + p.3 - 1 - p.1) / p.3);
        (pw, if pw == 0 { 0 } else { ph }, (pw * chin * depth).div_ceil(8))
    };
    let need: usize = passes.iter().map(|p| { let (_, ph, rb) = size(p); ph * (rb + 1) }).sum();
    // deflate cannot expand more than 1032:1, so a bigger claim is a lie and is not worth allocating for
    if need > idat.len().saturating_mul(1032) { bail!("PNG claims {w}x{h} but holds far too little pixel data (truncated or forged)"); }
    let mut raw = unzlib_max(&idat, need).map_err(|e| base::Error(format!("PNG pixel data: {e}")))?;
    drop(idat);
    if raw.len() != need { bail!("PNG pixel data is {} bytes, {need} expected", raw.len()); }

    let bps = 1 + wide as usize;
    let mut px = vec![0u8; w * h * ch * bps];
    let bpp = (chin * depth / 8).max(1);
    let key: Vec<u16> = if keyed && colour != 3 { trns.chunks(2).map(|p| u16::from_be_bytes([p[0], p[1]])).collect() } else { vec![] };
    let direct = interlace == 0 && depth >= 8 && colour != 3 && !keyed;
    let mut at = 0;
    for p in passes {
        let (pw, ph, rb) = size(p);
        let mut up = vec![0u8; rb];
        for y in 0..ph {
            let kind = raw[at];
            let row = &mut raw[at + 1..at + 1 + rb];
            unfilter(kind, row, &up, bpp)?;
            up.copy_from_slice(row);
            at += rb + 1;
            let oy = p.1 + y * p.3;
            if direct {
                px[oy * rb..(oy + 1) * rb].copy_from_slice(&up);
                continue;
            }
            let sample = |k: usize| -> u16 {
                match depth {
                    16 => u16::from_be_bytes([up[2 * k], up[2 * k + 1]]),
                    8 => up[k] as u16,
                    _ => ((up[k * depth / 8] >> (8 - depth - k * depth % 8)) & ((1 << depth) - 1)) as u16,
                }
            };
            for x in 0..pw {
                let out = &mut px[(oy * w + p.0 + x * p.2) * ch * bps..][..ch * bps];
                if colour == 3 {
                    let v = sample(x) as usize;
                    let Some(rgb) = plte.get(v * 3..v * 3 + 3) else { bail!("PNG pixel uses palette entry {v}, past the palette's end") };
                    out[..3].copy_from_slice(rgb);
                    if keyed { out[3] = trns.get(v).copied().unwrap_or(255); }
                    continue;
                }
                let mut clear = keyed;
                for c in 0..chin {
                    let v = sample(x * chin + c);
                    clear &= key.get(c) == Some(&v);
                    if wide { out[2 * c..2 * c + 2].copy_from_slice(&v.to_be_bytes()); } else { out[c] = if depth < 8 { (v as u32 * 255 / ((1 << depth) - 1)) as u8 } else { v as u8 }; }
                }
                if keyed { out[chin * bps..].fill(if clear { 0 } else { 255 }); }
            }
        }
    }
    Ok(Raw { w, h, ch, wide, px })
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend((data.len() as u32).to_be_bytes());
    let at = out.len();
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let crc = crc32(&out[at..]);
    out.extend(crc.to_be_bytes());
}

/// filters one row five ways and keeps the one with the smallest sum of signed magnitudes (the heuristic the spec suggests)
fn filter(row: &[u8], up: &[u8], bpp: usize, tmp: &mut [u8], out: &mut [u8]) {
    let n = row.len();
    let mut best = u64::MAX;
    for kind in 0..5u8 {
        let head = bpp.min(n);
        match kind {
            0 => tmp.copy_from_slice(row),
            1 => { tmp[..head].copy_from_slice(&row[..head]); for i in head..n { tmp[i] = row[i].wrapping_sub(row[i - bpp]); } }
            2 => for i in 0..n { tmp[i] = row[i].wrapping_sub(up[i]); },
            3 => {
                for i in 0..head { tmp[i] = row[i].wrapping_sub(up[i] / 2); }
                for i in head..n { tmp[i] = row[i].wrapping_sub(((row[i - bpp] as u16 + up[i] as u16) / 2) as u8); }
            }
            _ => {
                for i in 0..head { tmp[i] = row[i].wrapping_sub(up[i]); }
                for i in head..n { tmp[i] = row[i].wrapping_sub(paeth(row[i - bpp], up[i], up[i - bpp])); }
            }
        }
        let cost: u64 = tmp.iter().map(|&x| (x as i8).unsigned_abs() as u64).sum();
        if cost < best {
            best = cost;
            out[0] = kind;
            out[1..].copy_from_slice(tmp);
        }
    }
}

fn write(w: usize, h: usize, ch: usize, depth: u8, px: &[u8], level: u8) -> Vec<u8> {
    assert!(w > 0 && h > 0 && w <= u32::MAX as usize >> 1 && h <= u32::MAX as usize >> 1, "PNG cannot hold a {w}x{h} image");
    let bpp = ch * depth as usize / 8;
    let rb = w * bpp;
    let mut raw = vec![0u8; h * (rb + 1)];
    let zero = vec![0u8; rb];
    par::chunks(&mut raw, (rb + 1) * 16, |c, rows| {
        let mut tmp = vec![0u8; rb];
        for (k, out) in rows.chunks_mut(rb + 1).enumerate() {
            let y = c * 16 + k;
            let up = if y == 0 { &zero[..] } else { &px[(y - 1) * rb..y * rb] };
            filter(&px[y * rb..(y + 1) * rb], up, bpp, &mut tmp, out);
        }
    });
    let z = zlib_filtered(&raw, level);
    let mut out = SIG.to_vec();
    let mut hd = [(w as u32).to_be_bytes(), (h as u32).to_be_bytes()].concat();
    hd.extend([depth, [0, 4, 2, 6][ch - 1], 0, 0, 0]);
    chunk(&mut out, b"IHDR", &hd);
    for part in z.chunks(1 << 30) { chunk(&mut out, b"IDAT", part); }
    chunk(&mut out, b"IEND", &[]);
    out
}

/// Encodes an 8-bit PNG (grey, grey+alpha, RGB or RGBA by channel count) at deflate level 6.
pub fn png_encode(img: &Image) -> Vec<u8> { png_encode_level(img, 6) }

/// Like `png_encode` with a deflate level: 1 for fast scratch files, 9 for the smallest shipped ones.
pub fn png_encode_level(img: &Image, level: u8) -> Vec<u8> {
    check(img.w, img.h, img.ch, img.px.len());
    write(img.w, img.h, img.ch, 8, &img.px, level)
}

/// Encodes a 16-bit PNG.
pub fn png_encode16(img: &Image16) -> Vec<u8> {
    check(img.w, img.h, img.ch, img.px.len());
    let be: Vec<u8> = img.px.iter().flat_map(|v| v.to_be_bytes()).collect();
    write(img.w, img.h, img.ch, 16, &be, 6)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn picture(w: usize, h: usize, ch: usize) -> Image {
        let px = (0..w * h * ch).map(|i| { let (x, y) = (i / ch % w, i / ch / w); (x * 3 + y * 5 + i % ch * 40 + (x * y % 7)) as u8 }).collect();
        Image { w, h, ch, px }
    }
    #[test]
    fn round_trips_every_layout() {
        for ch in 1..=4 {
            for (w, h) in [(1, 1), (7, 3), (64, 40), (300, 2)] {
                let a = picture(w, h, ch);
                for level in [0, 1, 6] { assert_eq!(png_decode(&png_encode_level(&a, level)).unwrap(), a, "{w}x{h}x{ch}"); }
                let b = Image16 { w, h, ch, px: a.px.iter().map(|&v| v as u16 * 251 + 3).collect() };
                assert_eq!(png_decode16(&png_encode16(&b)).unwrap(), b);
            }
        }
    }
    /// builds a PNG by hand: rows already hold their filter bytes
    fn hand(w: u32, h: u32, depth: u8, colour: u8, interlace: u8, extra: &[(&[u8; 4], &[u8])], rows: &[u8]) -> Vec<u8> {
        let mut out = SIG.to_vec();
        let mut hd = [w.to_be_bytes(), h.to_be_bytes()].concat();
        hd.extend([depth, colour, 0, 0, interlace]);
        chunk(&mut out, b"IHDR", &hd);
        for (k, d) in extra { chunk(&mut out, k, d); }
        chunk(&mut out, b"IDAT", &crate::zlib(rows));
        chunk(&mut out, b"IEND", &[]);
        out
    }
    #[test]
    fn palettes_low_depths_and_transparency() {
        let p = hand(3, 2, 2, 3, 0, &[(b"PLTE", &[10, 20, 30, 40, 50, 60]), (b"tRNS", &[0])], &[0, 0b00_01_00_00, 0, 0b01_00_01_00]);
        let a = png_decode(&p).unwrap();
        assert_eq!((a.ch, a.at(0, 0), a.at(1, 0), a.at(0, 1)), (4, &[10, 20, 30, 0][..], &[40, 50, 60, 255][..], &[40, 50, 60, 255][..]));
        let g = png_decode(&hand(9, 1, 1, 0, 0, &[], &[0, 0b1010_1010, 0b1000_0000])).unwrap();
        assert_eq!(g.px, [255, 0, 255, 0, 255, 0, 255, 0, 255]);
        let k = png_decode(&hand(2, 1, 8, 0, 0, &[(b"tRNS", &[0, 9])], &[0, 9, 8])).unwrap();
        assert_eq!((k.ch, k.px), (2, vec![9, 0, 8, 255]));
        // damaged transparency must not decode to silently different pixels
        let mut bad = p;
        let at = bad.windows(4).position(|w| w == b"tRNS").unwrap() + 4;
        bad[at] ^= 1;
        assert!(png_decode(&bad).unwrap_err().0.contains("CRC"));
    }
    #[test]
    fn adam7_interlace() {
        let (w, h) = (9usize, 11usize);
        let v = |x: usize, y: usize| (y * w + x) as u8;
        let mut rows = vec![];
        for (x0, y0, dx, dy) in [(0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2), (0, 1, 1, 2)] {
            for y in (y0..h).step_by(dy) {
                if x0 >= w { break; }
                rows.push(0);
                rows.extend((x0..w).step_by(dx).map(|x| v(x, y)));
            }
        }
        let a = png_decode(&hand(w as u32, h as u32, 8, 0, 1, &[], &rows)).unwrap();
        assert!((0..h).all(|y| (0..w).all(|x| a.at(x, y)[0] == v(x, y))));
    }
    #[test]
    fn garbage_is_an_error() {
        let good = png_encode(&picture(17, 9, 3));
        for n in 0..good.len() { assert!(png_decode(&good[..n]).is_err(), "cut at {n}"); }
        for i in 0..good.len() { let mut g = good.clone(); g[i] ^= 0x10; let _ = png_decode(&g); }
        // a header claiming a huge image with a few bytes of data must fail before allocating
        let e = png_decode(&hand(8000, 8000, 16, 6, 0, &[], &[0])).unwrap_err();
        assert!(e.0.contains("too little"), "{e}");
        assert!(png_decode(&hand(70000, 70000, 8, 0, 0, &[], &[0])).is_err());
        assert!(png_decode(&hand(1, 1, 8, 0, 0, &[], &[9, 0])).unwrap_err().0.contains("filter"));
    }
}
