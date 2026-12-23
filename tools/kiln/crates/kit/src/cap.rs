//! Fills flat openings: directed edges to loops, holes joined to their outline, ears clipped.
use base::{bail, Res};
use std::collections::BTreeMap;

type P = [f64; 2];
fn side(a: P, b: P, c: P) -> f64 { (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) }
fn twice_area(p: &[P], l: &[u32]) -> f64 { (0..l.len()).map(|i| { let (a, b) = (p[l[i] as usize], p[l[(i + 1) % l.len()] as usize]); a[0] * b[1] - a[1] * b[0] }).sum() }
fn within(p: &[P], l: &[u32], q: P) -> bool {
    (0..l.len()).filter(|&i| { let (a, b) = (p[l[i] as usize], p[l[(i + 1) % l.len()] as usize]); (a[1] > q[1]) != (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0] }).count() % 2 == 1
}

/// Counter-clockwise triangles over the area that the directed edges enclose; clockwise loops are holes. Edges that do not close are left out.
pub(crate) fn fill(p: &[P], edges: &[(u32, u32)]) -> Res<Vec<[u32; 3]>> {
    if edges.len() > 40_000 { bail!("the cut has {} edges, more than the 40000 that can be closed; decimate the mesh first or pass cap=False", edges.len()); }
    let mut next: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    for e in edges { next.entry(e.0).or_default().push(e.1); }
    let (mut outer, mut holes) = (vec![], vec![]);
    while let Some((&s, _)) = next.iter().find(|n| !n.1.is_empty()) {
        let mut l = vec![s];
        let mut at = s;
        while let Some(to) = next.get_mut(&at).and_then(|n| n.pop()) {
            // a loop that touches itself is two loops
            if let Some(i) = l.iter().position(|&v| v == to) { let ring: Vec<u32> = l.drain(i..).collect(); if ring.len() > 2 { if twice_area(p, &ring) > 0.0 { outer.push(ring) } else { holes.push(ring) } } if l.is_empty() && next.get(&to).is_none_or(|n| n.is_empty()) { break; } }
            l.push(to);
            at = to;
        }
    }
    let x = |v: u32| p[v as usize];
    let right = |h: &Vec<u32>| h.iter().copied().max_by(|a, b| x(*a)[0].total_cmp(&x(*b)[0])).unwrap();
    holes.sort_by(|a, b| x(right(b))[0].total_cmp(&x(right(a))[0]));
    let mut out = vec![];
    let mut inside: Vec<Vec<Vec<u32>>> = vec![vec![]; outer.len()];
    for h in holes {
        let q = x(h[0]);
        // the smallest outline around it
        let home = (0..outer.len()).filter(|&o| within(p, &outer[o], q)).min_by(|&a, &b| twice_area(p, &outer[a]).total_cmp(&twice_area(p, &outer[b])));
        if let Some(o) = home { inside[o].push(h); }
    }
    for (mut o, holes) in outer.into_iter().zip(inside) {
        for (k, h) in holes.iter().enumerate() {
            let m = right(h);
            let cross = |a: u32, b: u32, c: u32, d: u32| a != c && a != d && b != c && b != d && side(x(a), x(b), x(c)) * side(x(a), x(b), x(d)) <= 0.0 && side(x(c), x(d), x(a)) * side(x(c), x(d), x(b)) <= 0.0;
            let blocked = |v: u32| std::iter::once(&o).chain(&holes[k..]).any(|l| (0..l.len()).any(|i| cross(m, v, l[i], l[(i + 1) % l.len()])));
            let far = |v: u32| { let (a, b) = (x(m), x(v)); (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) };
            let mut near: Vec<usize> = (0..o.len()).collect();
            near.sort_by(|&a, &b| far(o[a]).total_cmp(&far(o[b])));
            // a doubled point (an earlier bridge) must see the hole between its own two edges
            let sees = |i: usize| { let (a, v, b) = (x(o[(i + o.len() - 1) % o.len()]), x(o[i]), x(o[(i + 1) % o.len()])); let q = x(m); if side(a, v, b) >= 0.0 { side(a, v, q) >= 0.0 && side(v, b, q) >= 0.0 } else { side(a, v, q) >= 0.0 || side(v, b, q) >= 0.0 } };
            let Some(&i) = near.iter().find(|&&i| sees(i) && !blocked(o[i])) else { bail!("the opening of the cut crosses itself and cannot be closed; pass cap=False or remesh first") };
            let s = h.iter().position(|v| *v == m).unwrap();
            let bridge: Vec<u32> = (0..=h.len()).map(|j| h[(s + j) % h.len()]).chain([o[i]]).collect();
            o.splice(i + 1..i + 1, bridge);
        }
        // ears; when rounding leaves none, the flattest corner goes
        while o.len() > 3 {
            let n = o.len();
            let at = |i: usize| (o[(i + n - 1) % n], o[i], o[(i + 1) % n]);
            let ear = |i: usize| { let (a, b, c) = at(i); side(x(a), x(b), x(c)) > 0.0 && !o.iter().any(|&v| v != a && v != b && v != c && { let q = x(v); side(x(a), x(b), q) >= 0.0 && side(x(b), x(c), q) >= 0.0 && side(x(c), x(a), q) >= 0.0 }) };
            let i = (0..n).find(|&i| ear(i)).unwrap_or_else(|| (0..n).min_by(|&i, &j| { let s = |i| { let (a, b, c) = at(i); side(x(a), x(b), x(c)).abs() }; s(i).total_cmp(&s(j)) }).unwrap());
            let (a, b, c) = at(i);
            if a != c { out.push([a, b, c]); }
            o.remove(i);
        }
        out.push([o[0], o[1], o[2]]);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn square_with_two_holes_and_an_island() {
        let sq = |c: P, h: f64, ccw: bool| { let mut v = vec![[c[0] - h, c[1] - h], [c[0] + h, c[1] - h], [c[0] + h, c[1] + h], [c[0] - h, c[1] + h]]; if !ccw { v.reverse(); } v };
        let (mut p, mut e) = (vec![], vec![]);
        for (c, h, ccw) in [([0., 0.], 10., true), ([-5., 0.], 2., false), ([5., 1.], 3., false), ([5., 1.], 1., true)] { let s = p.len() as u32; p.extend(sq(c, h, ccw)); e.extend((0..4).map(|i| (s + i, s + (i + 1) % 4))); }
        let t = fill(&p, &e).unwrap();
        let areas: Vec<f64> = t.iter().map(|t| side(p[t[0] as usize], p[t[1] as usize], p[t[2] as usize]) / 2.0).collect();
        assert!(areas.iter().all(|a| *a >= 0.0), "{areas:?}");
        assert!((areas.iter().sum::<f64>() - (400. - 16. - 36. + 4.)).abs() < 1e-9, "{areas:?}");
    }
}
