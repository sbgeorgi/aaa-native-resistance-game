//! WebP reader and writer: VP8 (lossy), VP8L (lossless) and ALPH, from RFC 6386 and RFC 9649.
use base::{bail, Image, Res};
mod alpha;
mod bits;
mod dec;
mod enc;
mod tables;
mod vp8;
mod vp8l_dec;
mod vp8l_enc;
mod yuv;

/// Writer settings. Use `Opts { quality: 80.0, ..Default::default() }`.
#[derive(Clone, Debug, PartialEq)]
pub struct Opts {
    /// 0..100, the same scale as libwebp and sharp; lossy colour only
    pub quality: f32,
    /// keep every pixel, colour under transparent pixels included
    pub lossless: bool,
    /// 0 (fast) ..6 (small); 4 is the balance point
    pub effort: u8,
    /// 0..100; 100 keeps alpha exact, less reduces its number of levels. Lossy colour only
    pub alpha_quality: u8,
    /// refine chroma against what a reader shows; best for normal maps and hard colour edges, costs a little time
    pub sharp: bool,
}
impl Default for Opts {
    fn default() -> Opts { Opts { quality: 80.0, lossless: false, effort: 4, alpha_quality: 100, sharp: true } }
}

/// Encodes a 1 (grey), 2 (grey + alpha), 3 (RGB) or 4 (RGBA) channel image, at most 16383 pixels a side.
/// An alpha channel that is 255 everywhere is dropped.
pub fn encode(im: &Image, o: &Opts) -> Res<Vec<u8>> {
    let (w, h) = (im.w, im.h);
    if w == 0 || h == 0 || w > 16383 || h > 16383 { bail!("cannot write a {w}x{h} WebP: each side must be 1 to 16383 pixels"); }
    if !(1..=4).contains(&im.ch) { bail!("cannot write a WebP with {} channels: use 1 to 4", im.ch); }
    if im.px.len() != w * h * im.ch { bail!("the image says {w}x{h}x{} but holds {} bytes", im.ch, im.px.len()); }
    if !(0.0..=100.0).contains(&o.quality) { bail!("WebP quality {} is outside 0..100", o.quality); }
    let has_alpha = im.ch % 2 == 0 && im.px.chunks_exact(im.ch).any(|p| p[im.ch - 1] != 255);
    let effort = o.effort.min(6);
    let mut out = b"RIFF\0\0\0\0WEBP".to_vec();
    if o.lossless {
        let argb: Vec<u32> = im.px.chunks_exact(im.ch).map(|p| {
            let a = if has_alpha { p[im.ch - 1] } else { 255 };
            let c = if im.ch < 3 { [p[0]; 3] } else { [p[0], p[1], p[2]] };
            u32::from_be_bytes([a, c[0], c[1], c[2]])
        }).collect();
        let mut d = vec![0x2f];
        d.extend_from_slice(&((w - 1) as u32 | ((h - 1) as u32) << 14 | (has_alpha as u32) << 28).to_le_bytes());
        d.extend(vp8l_enc::encode(argb, w, h, effort));
        chunk(&mut out, b"VP8L", &d);
    } else {
        let frame = enc::encode(&yuv::from_rgb(im, o.sharp), o.quality, effort)?;
        if has_alpha {
            let mut x = vec![0x10, 0, 0, 0];
            x.extend_from_slice(&(w as u32 - 1).to_le_bytes()[..3]);
            x.extend_from_slice(&(h as u32 - 1).to_le_bytes()[..3]);
            chunk(&mut out, b"VP8X", &x);
            let a: Vec<u8> = im.px.chunks_exact(im.ch).map(|p| p[im.ch - 1]).collect();
            chunk(&mut out, b"ALPH", &alpha::encode(a, w, h, o.alpha_quality, effort));
        }
        chunk(&mut out, b"VP8 ", &frame);
    }
    let n = out.len() as u32 - 8;
    out[4..8].copy_from_slice(&n.to_le_bytes());
    Ok(out)
}
fn chunk(out: &mut Vec<u8>, id: &[u8; 4], d: &[u8]) {
    out.extend_from_slice(id);
    out.extend_from_slice(&(d.len() as u32).to_le_bytes());
    out.extend_from_slice(d);
    if d.len() % 2 == 1 { out.push(0); }
}

/// Decodes a still WebP to 3 channels, or 4 when the file has alpha. Animations are refused.
pub fn decode(d: &[u8]) -> Res<Image> {
    if d.len() < 20 || &d[..4] != b"RIFF" || &d[8..12] != b"WEBP" { bail!("this is not a WebP file: it does not start with RIFF....WEBP"); }
    let (mut at, mut alph, mut canvas) = (12, None, None);
    while at + 8 <= d.len() {
        let id = &d[at..at + 4];
        let n = u32::from_le_bytes(d[at + 4..at + 8].try_into().unwrap()) as usize;
        let body = &d[at + 8..];
        if n > body.len() { bail!("the WebP file is cut off: chunk '{}' needs {n} bytes and {} are left", String::from_utf8_lossy(id), body.len()); }
        let body = &body[..n];
        match id {
            b"ANIM" | b"ANMF" => bail!("this WebP is an animation; only still images are supported"),
            b"VP8X" => {
                if n < 10 { bail!("the WebP header chunk is {n} bytes, 10 are needed; the file is damaged"); }
                if body[0] & 2 != 0 { bail!("this WebP is an animation; only still images are supported"); }
                let v = |i: usize| (body[i] as usize | (body[i + 1] as usize) << 8 | (body[i + 2] as usize) << 16) + 1;
                canvas = Some((v(4), v(7)));
            }
            b"ALPH" => alph = Some(body),
            b"VP8 " => {
                same_size(canvas, dec::size(body)?)?;
                // libwebp lets the last partition run into the pad byte
                let p = dec::decode(&d[at + 8..(at + 8 + n + n % 2).min(d.len())])?;
                let mut im = yuv::to_rgb(&p, if alph.is_some() { 4 } else { 3 });
                if let Some(a) = alph { alpha::decode(a, &mut im)?; }
                return Ok(im);
            }
            b"VP8L" => {
                if n < 5 || body[0] != 0x2f { bail!("the VP8L chunk has no signature; the file is damaged"); }
                let v = u32::from_le_bytes(body[1..5].try_into().unwrap());
                if v >> 29 != 0 { bail!("VP8L version {} is not known", v >> 29); }
                let (w, h) = ((v & 0x3fff) as usize + 1, (v >> 14 & 0x3fff) as usize + 1);
                same_size(canvas, (w, h))?;
                let ch = 3 + (v >> 28 & 1) as usize;
                let mut im = Image { w, h, ch, px: Vec::new() };
                let argb = vp8l_dec::decode(&body[5..], w, h)?;
                im.px.reserve_exact(argb.len() * ch);
                for p in argb { let b = p.to_be_bytes(); im.px.extend_from_slice(&[b[1], b[2], b[3], b[0]][..ch]); }
                return Ok(im);
            }
            _ => {}
        }
        at += 8 + n + n % 2;
    }
    bail!("the WebP file holds no picture")
}
fn same_size(canvas: Option<(usize, usize)>, size: (usize, usize)) -> Res<()> {
    match canvas {
        Some(c) if c != size => bail!("the WebP canvas is {}x{} but its picture is {}x{}; the file is damaged", c.0, c.1, size.0, size.1),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests;
