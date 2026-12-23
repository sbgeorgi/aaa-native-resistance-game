//! Balanced k-d tree over points, eight to a block. The tree has no pointers: a range of blocks splits at its middle block, and the
//! plane is stored under that block's number.
use crate::near::square;
use base::{par, simd::F8, V3};

/// Points prepared for nearest and radius queries. Keeps its own copy; numbers are those of the input. Non-finite points are left out.
pub struct Points {
    /// x, y, z of 8 points; unused lanes are NaN, which no comparison accepts
    blocks: Vec<[[f32; 8]; 3]>,
    ids: Vec<u32>,
    /// split[m]: axis and plane between blocks ..m and m.. of the range whose middle is m
    split: Vec<(u32, f32)>,
}
#[derive(Clone, Copy)]
struct P { p: V3, id: u32 }

impl Points {
    /// Builds in parallel.
    pub fn new(pos: &[V3]) -> Points {
        assert!(pos.len() < u32::MAX as usize, "too many points for 32-bit numbers");
        let mut pts: Vec<P> = pos.iter().enumerate().filter(|p| p.1.finite()).map(|(i, &p)| P { p, id: i as u32 }).collect();
        let nb = pts.len().div_ceil(8);
        let mut split = vec![(0, 0.0); nb];
        // one level at a time: points and planes of each range
        type Job<'a> = (&'a mut [P], &'a mut [(u32, f32)]);
        let mut level: Vec<std::sync::Mutex<Option<Job>>> = vec![std::sync::Mutex::new(Some((&mut pts[..], &mut split[..])))];
        while !level.is_empty() {
            // small ranges finish here, big ones hand their halves to the next level
            let halves = par::map(level.len(), |i| {
                let (p, s) = level[i].lock().unwrap().take().unwrap();
                if s.len() <= 512 { finish(p, s); return vec![]; }
                let m = halve(p, s);
                let ((p0, p1), (s0, s1)) = (p.split_at_mut(m * 8), s.split_at_mut(m));
                vec![(p0, s0), (p1, s1)]
            });
            level = halves.into_iter().flatten().map(|j| std::sync::Mutex::new(Some(j))).collect();
        }
        let blocks = pts.chunks(8).map(|c| std::array::from_fn(|a| std::array::from_fn(|i| c.get(i).map_or(f32::NAN, |p| p.p[a])))).collect();
        Points { blocks, ids: pts.iter().map(|p| p.id).collect(), split }
    }
    /// Closest point within `max` (inclusive, may be infinite) as (number, distance). Equal distances go to the lower number.
    pub fn nearest(&self, p: V3, max: f32) -> Option<(u32, f32)> {
        if !p.finite() || !(max >= 0.0) { return None; }
        let mut best = (u32::MAX, square(max));
        self.walk(p, best.1, |b, d| {
            let mut m = d.le(F8::splat(best.1)).bits();
            let d = d.arr();
            while m != 0 {
                let i = m.trailing_zeros() as usize;
                m &= m - 1;
                let id = self.ids[b * 8 + i];
                if d[i] < best.1 || d[i] == best.1 && id < best.0 { best = (id, d[i]); }
            }
            best.1
        });
        (best.0 != u32::MAX).then_some((best.0, best.1.sqrt()))
    }
    /// Replaces `out` with the numbers of all points at most `r` away, ascending.
    pub fn within(&self, p: V3, r: f32, out: &mut Vec<u32>) {
        out.clear();
        if !p.finite() || !(r >= 0.0) { return; }
        let r2 = square(r);
        self.walk(p, r2, |b, d| {
            let mut m = d.le(F8::splat(r2)).bits();
            while m != 0 { out.push(self.ids[b * 8 + m.trailing_zeros() as usize]); m &= m - 1; }
            r2
        });
        out.sort_unstable();
    }
    /// calls f(block, squared distances) for the blocks that may hold a point with squared distance <= far, closest side first; f returns the new far
    #[inline(always)]
    fn walk(&self, p: V3, mut far: f32, mut f: impl FnMut(usize, F8) -> f32) {
        // the tree is balanced, so its depth is at most 30
        let (mut st, mut n) = ([(0u32, 0u32, 0f32); 32], 1);
        st[0] = (0, self.blocks.len() as u32, 0.0);
        while n > 0 {
            n -= 1;
            let (mut a, mut b, gap) = st[n];
            if gap > far || a == b { continue; }
            while b - a > 1 {
                let m = a + (b - a) / 2;
                let (axis, at) = self.split[m as usize];
                let d = p[axis as usize] - at;
                let (near, other) = if d < 0.0 { ((a, m), (m, b)) } else { ((m, b), (a, m)) };
                st[n] = (other.0, other.1, d * d);
                n += 1;
                (a, b) = near;
            }
            let k = &self.blocks[a as usize];
            let d: [F8; 3] = std::array::from_fn(|i| F8::load(&k[i]) - F8::splat(p[i]));
            far = f(a as usize, d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
        }
    }
}
/// orders p around the middle block along its widest axis and stores the plane; returns the middle
fn halve(p: &mut [P], split: &mut [(u32, f32)]) -> usize {
    let m = split.len() / 2;
    let (lo, hi) = p.iter().fold((V3::splat(f32::INFINITY), V3::splat(f32::NEG_INFINITY)), |(l, h), q| (l.min(q.p), h.max(q.p)));
    let e = hi - lo;
    let a = if e.x >= e.y && e.x >= e.z { 0 } else if e.y >= e.z { 1 } else { 2 };
    let at = p.select_nth_unstable_by(m * 8, |x, y| x.p[a].total_cmp(&y.p[a]).then(x.id.cmp(&y.id))).1.p[a];
    split[m] = (a as u32, at);
    m
}
fn finish(p: &mut [P], split: &mut [(u32, f32)]) {
    if split.len() < 2 { return; }
    let m = halve(p, split);
    let ((p0, p1), (s0, s1)) = (p.split_at_mut(m * 8), split.split_at_mut(m));
    finish(p0, s0);
    finish(p1, s1);
}
