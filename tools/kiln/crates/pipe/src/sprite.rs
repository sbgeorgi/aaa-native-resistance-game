//! Rendered pictures packed into one sprite sheet.
use base::{bail, Image, Json, Res};

/// One picture of a sheet, RGBA.
#[derive(Clone, Debug)]
pub struct Frame { pub name: String, pub image: Image }
/// How to pack frames.
#[derive(Clone, Debug)]
pub struct Sheet {
    /// cut transparent borders off; the JSON says where the frame sat ("off", "full")
    pub trim: bool,
    /// empty pixels around each frame
    pub gap: usize,
    /// widest and highest sheet allowed
    pub max: usize,
    /// sides rounded up to powers of two
    pub pow2: bool,
}
impl Default for Sheet { fn default() -> Sheet { Sheet { trim: true, gap: 2, max: 4096, pow2: false } } }

/// Packs frames into one RGBA sheet. JSON: {"w","h","frames":{name:{"rect":[x,y,w,h],"off":[x,y],"full":[w,h]}}} in pixels from the top left.
/// Write the image with `webp::encode` or `img::png_encode`.
pub fn sheet(frames: &[Frame], o: &Sheet) -> Res<(Image, Json)> {
    if frames.is_empty() { bail!("a sprite sheet needs at least one frame"); }
    let mut cut = vec![]; // x, y, w, h within the frame
    for (i, f) in frames.iter().enumerate() {
        let m = &f.image;
        if m.ch != 4 || m.w == 0 || m.h == 0 || m.w.checked_mul(m.h).and_then(|n| n.checked_mul(4)) != Some(m.px.len()) { bail!("frame {}: it must be a filled RGBA image, got {}x{} with {} channels and {} bytes", f.name, m.w, m.h, m.ch, m.px.len()); }
        if frames[..i].iter().any(|g| g.name == f.name) { bail!("two frames are named {:?}", f.name); }
        let (mut a, mut b) = ((m.w, m.h), (0, 0));
        for (k, p) in m.px.chunks_exact(4).enumerate() { if p[3] > 0 || !o.trim { let (x, y) = (k % m.w, k / m.w); a = (a.0.min(x), a.1.min(y)); b = (b.0.max(x + 1), b.1.max(y + 1)); } }
        cut.push(if b.0 == 0 { (0, 0, 1, 1) } else { (a.0, a.1, b.0 - a.0, b.1 - a.1) });
    }
    // rows, tallest frames first; the narrowest sheet that is not higher than wide
    let mut order: Vec<usize> = (0..frames.len()).collect();
    order.sort_by_key(|&i| (std::cmp::Reverse(cut[i].3), i));
    let g = o.gap.min(1024);
    let place = |w: usize| {
        let (mut x, mut y, mut row, mut at) = (g, g, 0, vec![(0, 0); frames.len()]);
        for &i in &order {
            let (fw, fh) = (cut[i].2, cut[i].3);
            if x + fw + g > w { x = g; y += row + g; row = 0; }
            at[i] = (x, y); x += fw + g; row = row.max(fh);
        }
        (at, y + row + g)
    };
    let round = |n: usize| if o.pow2 { n.next_power_of_two() } else { n.next_multiple_of(4) };
    let mut w = round(cut.iter().map(|c| c.2).max().unwrap() + 2 * g);
    let area: usize = cut.iter().map(|c| (c.2 + g) * (c.3 + g)).sum();
    while w * w < area { w = round(w + 1); }
    let (mut at, mut h) = place(w);
    while h > w && w < o.max { w = round(w + w / 16 + 1); (at, h) = place(w); }
    let h = round(h);
    if w > o.max || h > o.max { bail!("over budget: {} frames need a sheet of {w}x{h}, the limit is {}; use fewer or smaller frames", frames.len(), o.max); }
    let mut out = Image::new(w, h, 4);
    let mut list = Json::Obj(vec![]);
    for (i, f) in frames.iter().enumerate() {
        let ((x, y), (cx, cy, cw, ch)) = (at[i], cut[i]);
        for r in 0..ch { let (d, s) = (((y + r) * w + x) * 4, ((cy + r) * f.image.w + cx) * 4); out.px[d..d + cw * 4].copy_from_slice(&f.image.px[s..s + cw * 4]); }
        let n = |v: &[usize]| Json::Arr(v.iter().map(|&v| v.into()).collect());
        list.set(&f.name, Json::obj([("rect", n(&[x, y, cw, ch])), ("off", n(&[cx, cy])), ("full", n(&[f.image.w, f.image.h]))]));
    }
    Ok((out, Json::obj([("w", w.into()), ("h", h.into()), ("frames", list)])))
}
