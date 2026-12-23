//! JPEG reader (ITU-T T.81): baseline, extended and progressive Huffman, 8 bit, 1, 3 or 4 components.
use crate::jpeg_enc::{dct, ZIGZAG};
use crate::MAX_PIXELS;
use base::{bail, par, Image, Res};

struct Huff { fast: [u16; 512], max: [i32; 17], delta: [i32; 17], sym: Vec<u8> }
impl Huff {
    fn new(count: &[u8], sym: &[u8]) -> Res<Huff> {
        let mut h = Huff { fast: [0; 512], max: [-1; 17], delta: [0; 17], sym: sym.to_vec() };
        let (mut code, mut k) = (0i32, 0usize);
        for l in 1..=16 {
            let n = count[l - 1] as usize;
            if code as usize + n > 1 << l { bail!("JPEG has an over-subscribed Huffman table"); }
            h.delta[l] = k as i32 - code;
            for _ in 0..n {
                if l <= 9 {
                    let at = (code as usize) << (9 - l);
                    h.fast[at..at + (1 << (9 - l))].fill((l as u16) << 8 | sym[k] as u16);
                }
                code += 1;
                k += 1;
            }
            h.max[l] = if n > 0 { code - 1 } else { -1 };
            code <<= 1;
        }
        Ok(h)
    }
}

/// entropy-coded bits, MSB first; past a marker or the end it feeds zeros and remembers whether any were used
struct Bits<'a> { d: &'a [u8], pos: usize, buf: u64, n: u32, pad: u32, short: bool }
impl Bits<'_> {
    #[inline]
    fn fill(&mut self) {
        while self.n <= 56 {
            let b = match self.d.get(self.pos) {
                Some(&0xff) if self.d.get(self.pos + 1) == Some(&0) => { self.pos += 2; 0xff }
                Some(&0xff) | None => { self.pad += 8; 0 }
                Some(&b) => { self.pos += 1; b }
            };
            self.buf |= (b as u64) << (56 - self.n);
            self.n += 8;
        }
    }
    #[inline]
    fn drop_bits(&mut self, k: u32) {
        if k + self.pad > self.n { self.short = true; }
        self.buf <<= k;
        self.n -= k;
        self.pad = self.pad.min(self.n);
    }
    #[inline]
    fn get(&mut self, k: u32) -> i32 {
        if k == 0 { return 0; }
        if self.n < k { self.fill(); }
        let v = (self.buf >> (64 - k)) as i32;
        self.drop_bits(k);
        v
    }
    /// a k-bit magnitude, sign-extended as T.81 F.2.2.1 defines
    #[inline]
    fn signed(&mut self, k: u32) -> Res<i32> {
        if k > 16 { bail!("JPEG data is corrupt (coefficient of {k} bits)"); }
        let v = self.get(k);
        Ok(if k > 0 && v < 1 << (k - 1) { v - (1 << k) + 1 } else { v })
    }
    #[inline]
    fn decode(&mut self, h: &Huff) -> Res<u8> {
        if self.n < 16 { self.fill(); }
        let e = h.fast[(self.buf >> 55) as usize];
        if e != 0 {
            self.drop_bits((e >> 8) as u32);
            return Ok(e as u8);
        }
        for l in 10..=16 {
            let code = (self.buf >> (64 - l)) as i32;
            if code <= h.max[l] {
                self.drop_bits(l as u32);
                return Ok(h.sym[(code + h.delta[l]) as usize]);
            }
        }
        bail!("JPEG data is corrupt (no such Huffman code)")
    }
}

struct Comp {
    id: u8,
    h: usize,
    v: usize,
    tq: usize,
    /// blocks allocated across and down (whole MCUs)
    bw: usize,
    bh: usize,
    /// real size in samples
    w: usize,
    ht: usize,
    coef: Vec<i16>,
    /// latched at the component's first scan
    q: Option<[u16; 64]>,
}
struct Frame { w: usize, h: usize, hmax: usize, vmax: usize, progressive: bool, comps: Vec<Comp> }
struct Scan { comps: Vec<(usize, usize, usize)>, ss: usize, se: usize, ah: u8, al: u8 }

struct Tables { q: [Option<[u16; 64]>; 4], dc: [Option<Huff>; 4], ac: [Option<Huff>; 4], restart: usize }

fn be(d: &[u8]) -> usize { (d[0] as usize) << 8 | d[1] as usize }

/// next marker at or after `i`: (marker, position after it)
fn marker(d: &[u8], mut i: usize) -> Option<(u8, usize)> {
    while i + 1 < d.len() {
        if d[i] == 0xff && d[i + 1] != 0 && d[i + 1] != 0xff { return Some((d[i + 1], i + 2)); }
        i += 1;
    }
    None
}

/// the body of the length-prefixed segment at `i`
fn body(d: &[u8], i: usize) -> Res<&[u8]> {
    let n = d.get(i..i + 2).map(be).unwrap_or(0);
    match d.get(i + 2..i + n.max(2)) {
        Some(b) if n >= 2 => Ok(b),
        _ => bail!("JPEG is truncated inside a marker segment"),
    }
}

fn exif_orientation(b: &[u8]) -> Option<u8> {
    let t = b.strip_prefix(b"Exif\0\0")?;
    let le = match t.get(..2)? { b"II" => true, b"MM" => false, _ => return None };
    let u16_at = |i: usize| t.get(i..i.checked_add(2)?).map(|b| if le { u16::from_le_bytes([b[0], b[1]]) } else { u16::from_be_bytes([b[0], b[1]]) });
    let u32_at = |i: usize| t.get(i..i.checked_add(4)?).map(|b| { let a = [b[0], b[1], b[2], b[3]]; if le { u32::from_le_bytes(a) } else { u32::from_be_bytes(a) } });
    let ifd = u32_at(4)? as usize;
    for k in 0..u16_at(ifd)? as usize {
        let e = ifd.checked_add(2 + 12 * k)?;
        if u16_at(e)? == 0x112 { return u16_at(e + 8).filter(|v| (1..=8).contains(v)).map(|v| v as u8); }
    }
    None
}

/// EXIF orientation of a JPEG, 1 (upright) when it says nothing. `jpeg_decode` returns stored pixels; `orient` turns them.
pub fn jpeg_orientation(d: &[u8]) -> u8 {
    let mut i = 2;
    while let Some((m, at)) = marker(d, i) {
        if m == 0xda || m == 0xd9 { break; }
        let Ok(b) = body(d, at) else { break };
        if m == 0xe1 { if let Some(o) = exif_orientation(b) { return o; } }
        i = at + 2 + b.len();
    }
    1
}

fn frame(b: &[u8], len: usize, progressive: bool) -> Res<Frame> {
    if b.len() < 6 || b.len() != 6 + 3 * b[5] as usize { bail!("JPEG has a malformed frame header"); }
    if b[0] != 8 { bail!("JPEG has {} bits a sample; only 8 is read", b[0]); }
    let (h, w, n) = (be(&b[1..]), be(&b[3..]), b[5] as usize);
    if w == 0 || h == 0 || w * h > MAX_PIXELS { bail!("JPEG is {w}x{h}; sizes from 1x1 up to {MAX_PIXELS} pixels are read"); }
    if n != 1 && n != 3 && n != 4 { bail!("JPEG has {n} components; 1, 3 and 4 are read"); }
    let mut comps: Vec<Comp> = vec![];
    for c in b[6..].chunks(3) {
        let (hs, vs, tq) = ((c[1] >> 4) as usize, (c[1] & 15) as usize, c[2] as usize);
        if !(1..=4).contains(&hs) || !(1..=4).contains(&vs) || tq > 3 { bail!("JPEG has invalid sampling factors or table number"); }
        comps.push(Comp { id: c[0], h: hs, v: vs, tq, bw: 0, bh: 0, w: 0, ht: 0, coef: vec![], q: None });
    }
    // a single component is always one block per MCU, whatever it declares
    if n == 1 { (comps[0].h, comps[0].v) = (1, 1); }
    let (hmax, vmax) = (comps.iter().map(|c| c.h).max().unwrap(), comps.iter().map(|c| c.v).max().unwrap());
    let (mx, my) = (w.div_ceil(8 * hmax), h.div_ceil(8 * vmax));
    let blocks: usize = comps.iter().map(|c| mx * c.h * my * c.v).sum();
    // every block costs at least one bit, so a bigger claim is a lie and is not worth allocating for
    if blocks > len.saturating_mul(8) { bail!("JPEG claims {w}x{h} but holds far too little data (truncated or forged)"); }
    for c in &mut comps {
        (c.bw, c.bh, c.w, c.ht) = (mx * c.h, my * c.v, (w * c.h).div_ceil(hmax), (h * c.v).div_ceil(vmax));
        c.coef = vec![0; c.bw * c.bh * 64];
    }
    Ok(Frame { w, h, hmax, vmax, progressive, comps })
}

fn refine(c: &mut i16, b: &mut Bits, p: i16) {
    if b.get(1) != 0 && *c & p == 0 { *c = c.wrapping_add(if *c >= 0 { p } else { -p }); }
}

fn block(b: &mut Bits, s: &Scan, progressive: bool, dc: Option<&Huff>, ac: Option<&Huff>, coef: &mut [i16], pred: &mut i32, eob: &mut u32) -> Res<()> {
    if s.ss == 0 {
        if s.ah == 0 {
            let t = b.decode(dc.unwrap())?;
            *pred = pred.wrapping_add(b.signed(t as u32)?);
            coef[0] = (*pred << s.al) as i16;
        } else if b.get(1) != 0 {
            coef[0] |= 1 << s.al;
        }
        if progressive { return Ok(()); }
    }
    let ac = ac.unwrap();
    let mut k = s.ss.max(1);
    if s.ah == 0 {
        if *eob > 0 {
            *eob -= 1;
            return Ok(());
        }
        while k <= s.se {
            let rs = b.decode(ac)?;
            let (r, n) = ((rs >> 4) as usize, (rs & 15) as u32);
            if n == 0 {
                if r == 15 { k += 16; continue; }
                if progressive { *eob = (1u32 << r) - 1 + b.get(r as u32) as u32; }
                break;
            }
            k += r;
            if k > s.se { bail!("JPEG data is corrupt (run past the end of a block)"); }
            coef[ZIGZAG[k]] = (b.signed(n)? << s.al) as i16;
            k += 1;
        }
        return Ok(());
    }
    // successive approximation refinement (T.81 G.1.2.3)
    let p = 1i16 << s.al;
    if *eob == 0 {
        while k <= s.se {
            let rs = b.decode(ac)?;
            let (mut r, n) = (rs >> 4, rs & 15);
            let mut new = 0;
            if n == 0 {
                if r < 15 {
                    *eob = (1u32 << r) + b.get(r as u32) as u32;
                    break;
                }
            } else {
                new = if b.get(1) != 0 { p } else { -p };
            }
            while k <= s.se {
                let c = &mut coef[ZIGZAG[k]];
                if *c != 0 {
                    refine(c, b, p);
                } else {
                    if r == 0 { break; }
                    r -= 1;
                }
                k += 1;
            }
            if new != 0 && k <= s.se { coef[ZIGZAG[k]] = new; }
            k += 1;
        }
    }
    if *eob > 0 {
        while k <= s.se {
            let c = &mut coef[ZIGZAG[k]];
            if *c != 0 { refine(c, b, p); }
            k += 1;
        }
        *eob -= 1;
    }
    Ok(())
}

/// decodes one scan whose data starts at `pos`; returns where it stopped reading
fn scan(d: &[u8], pos: usize, f: &mut Frame, s: &Scan, t: &Tables) -> Res<usize> {
    let single = s.comps.len() == 1;
    let (mx, my) = if single {
        let c = &f.comps[s.comps[0].0];
        (c.w.div_ceil(8), c.ht.div_ceil(8))
    } else {
        (f.w.div_ceil(8 * f.hmax), f.h.div_ceil(8 * f.vmax))
    };
    let need_dc = s.ss == 0 && s.ah == 0;
    let need_ac = s.se > 0;
    let mut huffs = vec![];
    for &(_, dc, ac) in &s.comps {
        let (dc, ac) = (t.dc[dc].as_ref(), t.ac[ac].as_ref());
        if need_dc && dc.is_none() || need_ac && ac.is_none() { bail!("JPEG scan uses a Huffman table that was never defined"); }
        huffs.push((dc, ac));
    }
    let mut b = Bits { d, pos, buf: 0, n: 0, pad: 0, short: false };
    let mut pred = [0i32; 4];
    let mut eob = 0u32;
    for m in 0..mx * my {
        if t.restart > 0 && m > 0 && m % t.restart == 0 {
            let mut i = b.pos;
            while d.get(i) == Some(&0xff) && d.get(i + 1) == Some(&0xff) { i += 1; }
            if d.get(i) != Some(&0xff) || !d.get(i + 1).is_some_and(|m| (0xd0..=0xd7).contains(m)) { bail!("JPEG restart marker is missing (corrupt or truncated)"); }
            b = Bits { d, pos: i + 2, buf: 0, n: 0, pad: 0, short: false };
            (pred, eob) = ([0; 4], 0);
        }
        for (k, &(ci, ..)) in s.comps.iter().enumerate() {
            let c = &mut f.comps[ci];
            let (nx, ny) = if single { (1, 1) } else { (c.h, c.v) };
            for v in 0..ny {
                for u in 0..nx {
                    let (x, y) = (m % mx * nx + u, m / mx * ny + v);
                    let coef = &mut c.coef[(y * c.bw + x) * 64..][..64];
                    block(&mut b, s, f.progressive, huffs[k].0, huffs[k].1, coef, &mut pred[k], &mut eob)?;
                }
            }
        }
        if b.short { bail!("JPEG image data ends early (truncated or corrupt)"); }
    }
    Ok(b.pos)
}

fn scan_header(b: &[u8], f: &mut Frame, t: &Tables) -> Res<Scan> {
    let n = b.first().copied().unwrap_or(0) as usize;
    if n == 0 || n > f.comps.len() || b.len() != 4 + 2 * n { bail!("JPEG has a malformed scan header"); }
    let mut comps: Vec<(usize, usize, usize)> = vec![];
    for c in b[1..1 + 2 * n].chunks(2) {
        let Some(i) = f.comps.iter().position(|x| x.id == c[0]) else { bail!("JPEG scan names component {} that the frame lacks", c[0]) };
        let (dc, ac) = ((c[1] >> 4) as usize, (c[1] & 15) as usize);
        if dc > 3 || ac > 3 || comps.iter().any(|x| x.0 == i) { bail!("JPEG has a malformed scan header"); }
        comps.push((i, dc, ac));
        let comp = &mut f.comps[i];
        if comp.q.is_none() {
            comp.q = t.q[comp.tq];
            if comp.q.is_none() { bail!("JPEG uses a quantisation table that was never defined"); }
        }
    }
    let s = &b[1 + 2 * n..];
    let s = Scan { comps, ss: s[0] as usize, se: s[1] as usize, ah: s[2] >> 4, al: s[2] & 15 };
    let ok = if f.progressive {
        s.se < 64 && s.ss <= s.se && (s.ss == 0) == (s.se == 0) && (s.ss == 0 || n == 1) && s.al < 14 && (s.ah == 0 || s.ah == s.al + 1)
    } else {
        s.ss == 0 && s.se == 63 && s.ah == 0 && s.al == 0
    };
    if !ok { bail!("JPEG has invalid scan parameters"); }
    Ok(s)
}

/// samples of one component, `bw * 8` wide
fn plane(c: &mut Comp) -> Vec<u8> {
    let q = c.q.unwrap();
    let mut out = vec![0u8; c.coef.len()];
    let stride = c.bw * 8;
    par::chunks(&mut out, stride * 8, |by, rows| {
        for bx in 0..c.bw {
            let coef = &c.coef[(by * c.bw + bx) * 64..][..64];
            let mut f = [0.0f32; 64];
            for k in 0..64 { f[k] = coef[k] as f32; }
            for k in 0..64 { f[ZIGZAG[k]] *= q[k] as f32; }
            let s = dct(&f, false);
            for y in 0..8 {
                for x in 0..8 { rows[y * stride + bx * 8 + x] = (s[y * 8 + x] + 128.5).clamp(0.0, 255.0) as u8; }
            }
        }
    });
    // the coefficients are twice the size of the samples: free them before the next component
    c.coef = Vec::new();
    out
}

/// one full-width row of a component. 2x factors use the triangle filter libjpeg calls fancy and everything else replicates,
/// including (as libjpeg does) 2x across a component too narrow to have an inner sample
fn upsample(p: &[u8], c: &Comp, f: &Frame, y: usize, out: &mut [u8], sum: &mut Vec<u16>) {
    let stride = c.bw * 8;
    let row = |y: usize| &p[y * stride..][..c.w];
    let (fy, fx) = (f.vmax / c.v, f.hmax / c.h);
    let cy = (y * c.v / f.vmax).min(c.ht - 1);
    let cur = row(cy);
    let exact = f.vmax % c.v == 0 && f.hmax % c.h == 0;
    let across = exact && fx == 2 && fy <= 2 && c.w > 2;
    // the neighbouring row on the side of this output row, weighted 1 against 3
    let vert = exact && fy == 2 && (fx == 1 || across);
    let near = if !vert { cur } else if y % 2 == 0 { row(cy.saturating_sub(1)) } else { row((cy + 1).min(c.ht - 1)) };
    sum.clear();
    sum.extend(cur.iter().zip(near).map(|(&a, &b)| 3 * a as u16 + b as u16));
    if across {
        for (x, o) in out.iter_mut().enumerate() {
            let i = (x / 2).min(c.w - 1);
            let j = if x % 2 == 0 { i.saturating_sub(1) } else { (i + 1).min(c.w - 1) };
            let v = 3 * sum[i] + sum[j];
            *o = if vert { (v + if x % 2 == 0 { 8 } else { 7 }) >> 4 } else { (v / 4 + if x % 2 == 0 { 1 } else { 2 }) >> 2 } as u8;
        }
    } else {
        let bias = if y % 2 == 0 { 1 } else { 2 };
        for (x, o) in out.iter_mut().enumerate() {
            let i = (x * c.h / f.hmax).min(c.w - 1);
            *o = if vert { ((sum[i] + bias) >> 2) as u8 } else { cur[i] };
        }
    }
}

fn pixels(f: &mut Frame, adobe: Option<u8>) -> Image {
    let planes: Vec<Vec<u8>> = f.comps.iter_mut().map(plane).collect();
    let n = f.comps.len();
    let ids: Vec<u8> = f.comps.iter().map(|c| c.id).collect();
    let ycc = match adobe { Some(t) => t != 0, None => ids != b"RGB" };
    let ch = if n == 1 { 1 } else { 3 };
    let mut img = Image::new(f.w, f.h, ch);
    par::chunks(&mut img.px, f.w * ch * 16, |band, out| {
        let mut rows = vec![vec![0u8; f.w]; n];
        let mut sum = Vec::new();
        for (dy, out) in out.chunks_mut(f.w * ch).enumerate() {
            let y = band * 16 + dy;
            for i in 0..n { upsample(&planes[i], &f.comps[i], f, y, &mut rows[i], &mut sum); }
            for x in 0..f.w {
                let o = &mut out[x * ch..][..ch];
                if n == 1 {
                    o[0] = rows[0][x];
                    continue;
                }
                let mut p = [rows[0][x], rows[1][x], rows[2][x]];
                if ycc && (n == 3 || adobe == Some(2)) {
                    let (l, cb, cr) = (p[0] as i32, p[1] as i32 - 128, p[2] as i32 - 128);
                    let clip = |v: i32| v.clamp(0, 255) as u8;
                    p = [
                        clip(l + ((91881 * cr + 32768) >> 16)),
                        clip(l - ((22554 * cb + 46802 * cr - 32768) >> 16)),
                        clip(l + ((116130 * cb + 32768) >> 16)),
                    ];
                    // YCCK stores inverted CMY as YCbCr of RGB, so converting back gives CMY = 255 - RGB
                    if n == 4 { p = p.map(|v| 255 - v); }
                }
                if n == 4 {
                    // Adobe writers store CMYK inverted (255 = no ink); plain ones do not
                    let k = rows[3][x] as u32;
                    p = p.map(|v| {
                        let (v, k) = if adobe.is_some() { (v as u32, k) } else { (255 - v as u32, 255 - k) };
                        ((v * k + 127) / 255) as u8
                    });
                }
                o.copy_from_slice(&p);
            }
        }
    });
    img
}

/// Decodes a JPEG to greyscale or RGB (CMYK and YCCK are converted). EXIF orientation is not applied, see `jpeg_orientation`.
pub fn jpeg_decode(d: &[u8]) -> Res<Image> {
    if !d.starts_with(&[0xff, 0xd8]) { bail!("not a JPEG file (no SOI marker)"); }
    let mut t = Tables { q: [None; 4], dc: Default::default(), ac: Default::default(), restart: 0 };
    let mut f: Option<Frame> = None;
    let mut adobe = None;
    let (mut i, mut scans, mut ended) = (2, 0, false);
    while let Some((m, at)) = marker(d, i) {
        if m == 0xd9 {
            ended = true;
            break;
        }
        if (0xd0..=0xd8).contains(&m) || m == 1 {
            i = at;
            continue;
        }
        let b = body(d, at)?;
        i = at + 2 + b.len();
        match m {
            0xc0..=0xc2 => {
                if f.is_some() { bail!("JPEG has two frame headers"); }
                f = Some(frame(b, d.len(), m == 0xc2)?);
            }
            0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf => bail!("JPEG uses lossless, hierarchical or arithmetic coding; re-save it as baseline or progressive"),
            0xc4 => {
                let mut b = b;
                while !b.is_empty() {
                    let n: usize = b.get(1..17).map_or(usize::MAX, |c| c.iter().map(|&x| x as usize).sum());
                    if n > 256 || b.len() < 17 + n || b[0] >> 4 > 1 || b[0] & 15 > 3 { bail!("JPEG has a malformed Huffman table"); }
                    let table = Some(Huff::new(&b[1..17], &b[17..17 + n])?);
                    if b[0] >> 4 == 0 { t.dc[(b[0] & 3) as usize] = table; } else { t.ac[(b[0] & 3) as usize] = table; }
                    b = &b[17 + n..];
                }
            }
            0xdb => {
                let mut b = b;
                while !b.is_empty() {
                    let wide = (b[0] >> 4) as usize;
                    if wide > 1 || b[0] & 15 > 3 || b.len() < 65 + 64 * wide { bail!("JPEG has a malformed quantisation table"); }
                    t.q[(b[0] & 3) as usize] = Some(std::array::from_fn(|k| if wide == 1 { be(&b[1 + 2 * k..]) as u16 } else { b[1 + k] as u16 }));
                    b = &b[65 + 64 * wide..];
                }
            }
            0xdd => {
                if b.len() != 2 { bail!("JPEG has a malformed restart interval"); }
                t.restart = be(b);
            }
            0xee if b.len() >= 12 && b.starts_with(b"Adobe") => adobe = Some(b[11]),
            0xda => {
                let Some(f) = f.as_mut() else { bail!("JPEG has a scan before its frame header") };
                // each scan walks every block, so a file of thousands of them is only an attack
                scans += 1;
                if scans > 100 { bail!("JPEG has more than 100 scans"); }
                let s = scan_header(b, f, &t)?;
                i = scan(d, i, f, &s, &t)?;
            }
            _ => {}
        }
    }
    let Some(mut f) = f else { bail!("JPEG has no frame (truncated?)") };
    if f.comps.iter().any(|c| c.q.is_none()) || (f.progressive && !ended) { bail!("JPEG is truncated: not all of its scans are there"); }
    Ok(pixels(&mut f, adobe))
}
