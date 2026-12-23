//! Tangent space as MikkTSpace defines it (Mikkelsen 2008), so normal maps baked here shade right in three.js, Blender and engines.
//! Arithmetic is ordered like the reference where rounding decides which corners share a tangent.
use crate::topo::{at, edges, nx, pv, wedges, NONE};
use base::{bail, v3, Dom, Mesh, Res, V3};

fn unit(v: V3) -> V3 { let l = v.len(); if l > f32::MIN_POSITIVE { v * (1.0 / l) } else { v } }
fn flat(v: V3, n: V3) -> V3 { unit(v - n * n.dot(v)) }

/// Tangent per corner, four floats: unit direction of growing u, and the bitangent's sign (bitangent = cross(normal, tangent) * w).
/// Needs "uv" and "normal", each per corner or per vertex. With `split_verts` afterwards a GPU mesh gets no needless seams.
pub fn tangents(m: &Mesh) -> Res<Vec<f32>> {
    m.check()?;
    let need = |name: &str, n: usize| match m.attr(name) {
        Some(a) if a.n == n && a.dom != Dom::Face => Ok(a),
        Some(a) => bail!("tangents: attribute {name} is {:?}x{}, needs {n} floats per corner or vertex", a.dom, a.n),
        None => bail!("tangents need attribute {name}: {}", if name == "uv" { "unwrap the mesh first" } else { "set it from normals() first" }),
    };
    let (uv, no) = (need("uv", 2)?, need("normal", 3)?);
    let t = m.tri.as_flattened();
    let of = |a, c: usize| at(a, if a.dom == Dom::Vert { t[c] as usize } else { c });
    // corners are one point when position, normal and uv agree, whatever the indices say
    let posn = crate::weld(&Mesh::new(m.pos.clone(), m.tri.clone()), 0.0)?.pos;
    let mut order: Vec<u32> = (0..posn.len() as u32).collect();
    let key = |p: V3| [p.x + 0.0, p.y + 0.0, p.z + 0.0].map(|x| x.to_bits());
    order.sort_unstable_by_key(|&i| key(posn[i as usize]));
    let place = |v: u32| order[order.binary_search_by_key(&key(m.pos[v as usize]), |&i| key(posn[i as usize])).unwrap()];
    let place: Vec<u32> = (0..m.pos.len() as u32).map(place).collect();
    let tri: Vec<[u32; 3]> = m.tri.iter().map(|t| t.map(|v| place[v as usize])).collect();
    drop((order, posn));
    let (point, rep) = wedges(&tri, m.pos.len(), |a, b| of(uv, a) == of(uv, b) && of(no, a) == of(no, b));
    let nt = tri.len();
    let p = |c: usize| m.pos[t[c] as usize];
    // triangles that collapse to a line take no part; their corners copy a good neighbour at the end
    let dead: Vec<bool> = tri.iter().map(|t| t[0] == t[1] || t[1] == t[2] || t[2] == t[0]).collect();
    // direction of u and v over each triangle; `any` marks triangles whose uv has no area: they join whichever group asks first
    let (mut s, mut r) = (vec![V3::default(); nt], vec![V3::default(); nt]);
    let (mut keeps, mut any) = (vec![false; nt], vec![true; nt]);
    for f in (0..nt).filter(|&f| !dead[f]) {
        let w = [0, 1, 2].map(|k| of(uv, f * 3 + k));
        let (x1, y1, x2, y2) = (w[1][0] - w[0][0], w[1][1] - w[0][1], w[2][0] - w[0][0], w[2][1] - w[0][1]);
        let (d1, d2) = (p(f * 3 + 1) - p(f * 3), p(f * 3 + 2) - p(f * 3));
        let area = x1 * y2 - y1 * x2;
        let (os, ot) = (d1 * y2 - d2 * y1, d1 * -x2 + d2 * x1);
        keeps[f] = area > 0.0;
        if area.abs() > f32::MIN_POSITIVE {
            let (ls, lt, sign) = (os.len(), ot.len(), if keeps[f] { 1.0 } else { -1.0 });
            if ls > f32::MIN_POSITIVE { s[f] = os * (sign / ls); }
            if lt > f32::MIN_POSITIVE { r[f] = ot * (sign / lt); }
            any[f] = !(ls / area.abs() > f32::MIN_POSITIVE && lt / area.abs() > f32::MIN_POSITIVE);
        }
    }
    // neighbours meet across equal points and opposite direction, first come first served on crowded edges
    let ptri: Vec<[u32; 3]> = point.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect();
    let mut opp = vec![NONE; nt * 3];
    edges(&ptri, rep.len(), |_, _, g| for i in 0..g.len() {
        let x = g[i].1 as usize;
        if opp[x] != NONE || dead[x / 3] { continue; }
        if let Some(&(_, y)) = g[i + 1..].iter().find(|&&(_, y)| opp[y as usize] == NONE && !dead[y as usize / 3] && point[y as usize] != point[x]) { opp[x] = y; opp[y as usize] = x as u32; }
    });
    // groups: corners around one point, linked by neighbours of the same handedness
    let mut group = vec![NONE; nt * 3];
    let mut out = vec![0f32; nt * 12];
    for o in out.chunks_exact_mut(4) { o[0] = 1.0; o[3] = -1.0; }
    let (mut stack, mut list) = (vec![], vec![]);
    for c in 0..nt * 3 {
        if dead[c / 3] || any[c / 3] || group[c] != NONE { continue; }
        let hand = keeps[c / 3];
        list.clear();
        stack.push(c);
        while let Some(c) = stack.pop() {
            let f = c / 3;
            if group[c] != NONE { continue; }
            if any[f] && group[f * 3..f * 3 + 3].iter().all(|&g| g == NONE) { keeps[f] = hand; }
            if keeps[f] != hand { continue; }
            group[c] = list.len() as u32;
            list.push(c);
            // across the previous edge second, so it waits on the stack below the first
            if opp[pv(c)] != NONE { stack.push(opp[pv(c)] as usize); }
            if opp[c] != NONE { stack.push(nx(opp[c] as usize)); }
        }
        let n = { let n = of(no, c); v3(n[0], n[1], n[2]) };
        let dirs: Vec<(V3, V3)> = list.iter().map(|&c| (flat(s[c / 3], n), flat(r[c / 3], n))).collect();
        // each corner's share: its direction weighted by the angle seen along the normal
        let share: Vec<V3> = list.iter().zip(&dirs).map(|(&c, d)| {
            if any[c / 3] { return V3::default(); }
            let (a, b) = (flat(p(pv(c)) - p(c), n), flat(p(nx(c)) - p(c), n));
            d.0 * (a.dot(b).clamp(-1.0, 1.0) as f64).acos() as f32
        }).collect();
        let all = unit(share.iter().fold(V3::default(), |a, &b| a + b));
        for (i, &c) in list.iter().enumerate() {
            // Exactly opposite directions do not blend. A fan of thousands skips this quadratic test.
            let apart = |j: usize| !any[c / 3] && !any[list[j] / 3] && list[j] / 3 != c / 3 && !(dirs[i].0.dot(dirs[j].0) > -1.0 && dirs[i].1.dot(dirs[j].1) > -1.0);
            let t = if list.len() <= 2048 && (0..list.len()).any(apart) { unit((0..list.len()).filter(|&j| !apart(j)).fold(V3::default(), |a, j| a + share[j])) } else { all };
            out[c * 4..c * 4 + 4].copy_from_slice(&[t.x, t.y, t.z, if hand { 1.0 } else { -1.0 }]);
        }
    }
    // the first good corner at the same point serves the collapsed triangles
    let mut good = vec![NONE; rep.len()];
    for c in 0..nt * 3 { if !dead[c / 3] && good[point[c] as usize] == NONE { good[point[c] as usize] = c as u32; } }
    for c in (0..nt * 3).filter(|c| dead[c / 3]) {
        let g = good[point[c] as usize];
        if g != NONE { out.copy_within(g as usize * 4..g as usize * 4 + 4, c * 4); }
    }
    Ok(out)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::{normals, shapes::*};
    /// mirrored halves, stretched and collapsed uv, uv seams, hard and soft edges, collapsed triangles
    pub fn sample() -> Mesh {
        let mut m = Mesh::concat(&[&bumpy(12, 8), &grid_box(2)]).unwrap();
        m.tri.push([0, 0, 1]);
        m.tri.push([3, 4, 3]);
        let mut uv = vec![];
        for (c, &v) in m.tri.as_flattened().iter().enumerate() {
            let p = m.pos[v as usize];
            let side = m.cross(c / 3).abs();
            let mut w = if c / 3 < 192 { [p.x.abs() * 0.7, p.y * 0.4 + p.z] } else if side.x > side.y.max(side.z) { [p.y, p.z] } else if side.y > side.z { [p.x, p.z] } else { [-p.x, p.y] };
            if c / 3 % 23 == 7 { w = [0.25, w[1]]; }
            uv.extend(w);
        }
        let l = uv.len();
        uv.copy_within(0..2, l - 12);
        m.set("uv", Dom::Corner, 2, uv);
        let n = normals(&m, 40.0, None).unwrap();
        m.set("normal", Dom::Corner, 3, n);
        m
    }
    #[test]
    fn equals_the_reference() {
        // written by the mikktspace build that three.js ships, from what dump() writes
        let want: Vec<f32> = include_bytes!("mikk.bin").chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
        let m = sample();
        let got = tangents(&m).unwrap();
        assert_eq!(got.len(), want.len());
        let bad: Vec<usize> = (0..m.tri.len() * 3).filter(|&c| (0..4).any(|k| (got[c * 4 + k] - want[c * 4 + k]).abs() > 2e-5)).collect();
        for &c in bad.iter().take(8) { println!("corner {c}: {:?} wanted {:?}", &got[c * 4..c * 4 + 4], &want[c * 4..c * 4 + 4]); }
        assert!(bad.is_empty(), "{} of {} corners differ", bad.len(), m.tri.len() * 3);
    }
    #[test]
    fn says_what_is_missing() {
        assert!(tangents(&grid_box(1)).unwrap_err().0.contains("unwrap"));
    }
    #[test]
    #[ignore = "writes the input for the reference: set KILN_MIKK_OUT"]
    fn dump() {
        let m = sample();
        let mut o: Vec<f32> = m.tri.as_flattened().iter().flat_map(|&v| <[f32; 3]>::from(m.pos[v as usize])).collect();
        o.extend(&m.attr("normal").unwrap().data);
        o.extend(&m.attr("uv").unwrap().data);
        std::fs::write(std::env::var("KILN_MIKK_OUT").unwrap(), o.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<_>>()).unwrap();
    }
}
