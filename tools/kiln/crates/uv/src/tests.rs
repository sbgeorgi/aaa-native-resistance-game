#[path = "../examples/shapes/check.rs"]
mod check;
#[path = "../examples/shapes/mod.rs"]
mod shapes;
use crate::*;
use shapes::*;

fn cut(m: &Mesh, o: &Unwrap) -> (Vec<V2>, Vec<u32>, usize) {
    let (uv, id) = unwrap(m, o).unwrap();
    let n = id.iter().max().map_or(0, |&k| k as usize + 1);
    (uv, id, n)
}
fn tri(uv: &[V2], t: usize) -> [V2; 3] { [uv[t * 3], uv[t * 3 + 1], uv[t * 3 + 2]] }
fn dist(a: &[V2; 3], b: &[V2; 3]) -> f32 {
    if overlap(a, b, 0.0) { return 0.0; }
    let mut d = f32::INFINITY;
    for (a, b) in [(a, b), (b, a)] { for p in a { for i in 0..3 {
        let (s, e) = (b[i], b[(i + 1) % 3] - b[i]);
        d = d.min((*p - s - e * ((*p - s).dot(e) / e.len2().max(1e-30)).clamp(0.0, 1.0)).len());
    } } }
    d
}

#[test]
fn charts_are_flat_unflipped_and_do_not_overlap() {
    for (name, m) in [("ball", blob(1.0, 12, 16, 0.0)), ("rock", blob(1.0, 14, 18, 0.25)), ("horn", horn(2.0, 0.2, 0.05, 1.6, 12, 9)), ("vase", lathe(1.0, 14, 16, |t| 0.3 + 0.12 * (t * 6.0).sin())),
        ("cylinder", cylinder(2.0, 0.3, 4, 16)), ("crate", cuboid(1.0, 1.0, 1.0))] {
        for limit in [1.1, 1.25] {
            let (uv, id, n) = cut(&m, &Unwrap { max_stretch: limit, ..Default::default() });
            let (mean, max) = stretch(&m, &uv).unwrap();
            assert!(max <= limit * 1.001 && mean <= max && mean >= 0.999, "{name}: stretch {mean} {max}");
            assert!(n * 8 < m.tri.len() || n <= 6, "{name}: {n} charts for {} triangles", m.tri.len());
            for a in 0..m.tri.len() {
                assert!(area(&tri(&uv, a)) > 0.0, "{name}: triangle {a} flipped");
                for b in 0..a { if id[a] == id[b] { assert!(!overlap(&tri(&uv, a), &tri(&uv, b), 2e-3), "{name}: triangles {a} and {b} overlap"); } }
            }
        }
    }
}

#[test]
fn a_tube_is_one_straight_strip_cut_at_the_back() {
    let m = cylinder(2.0, 0.3, 5, 24);
    for (hide, back) in [(v3(0.0, -1.0, 0.0), v3(0.0, 1.0, 0.0)), (v3(1.0, 0.0, 0.0), v3(-1.0, 0.0, 0.0))] {
        let (uv, id, n) = cut(&m, &Unwrap { hide: Some(hide), ..Default::default() });
        assert_eq!(n, 3);
        let side = 4 * 24 * 2;
        assert!(id[..side].iter().all(|&c| c == id[0]));
        let hi = uv[..side * 3].iter().fold(V2::default(), |h, p| h.max(*p));
        assert!((hi.y - 2.0).abs() < 0.01 && (hi.x - 48.0 * 0.3 * (std::f32::consts::PI / 24.0).sin()).abs() < 0.01, "not upright and flat: {hi:?}");
        // corners on the strip's left edge are on the far side of the tube
        for c in (0..side * 3).filter(|&c| uv[c].x < 1e-3) { assert!(m.pos[m.tri[c / 3][c % 3] as usize].dot(back) > 0.28, "seam at {:?}", m.pos[m.tri[c / 3][c % 3] as usize]); }
    }
}

#[test]
fn a_curved_strip_becomes_a_rectangle_when_stretch_allows() {
    let one = grid(4, 40, false, |t, a| { let (s, c) = (a * 2.0).sin_cos(); v3(c, s, 0.0) * -(3.0 + 0.3 * t) + v3(0.0, 0.0, 0.1 * a) });
    let m = Mesh::concat(&(0..16).map(|i| place(one.clone(), Quat::axis_angle(v3(0.0, 0.0, 1.0), 0.0), v3(0.0, 0.0, i as f32))).collect::<Vec<_>>().iter().collect::<Vec<_>>()).unwrap();
    let (uv, _, n) = cut(&m, &Unwrap::default());
    assert_eq!(n, 16);
    let uv = &uv[..one.tri.len() * 3];
    let hi = uv.iter().fold(V2::default(), |h, p| h.max(*p));
    let flat: f32 = (0..one.tri.len()).map(|t| area(&tri(uv, t))).sum();
    assert!(flat > 0.985 * hi.x * hi.y, "{flat} in {hi:?}");
}

#[test]
fn planks_are_strips_and_crates_are_faces() {
    let many = |m: Mesh| Mesh::concat(&(0..12).map(|i| place(m.clone(), Quat::axis_angle(v3(0.0, 0.6, 0.8), i as f32), v3(i as f32 * 3.0, 0.0, 0.0))).collect::<Vec<_>>().iter().collect::<Vec<_>>()).unwrap();
    assert_eq!(cut(&many(cuboid(1.5, 0.2, 0.1)), &Unwrap::default()).2, 12 * 3);
    assert_eq!(cut(&many(cuboid(1.0, 1.0, 1.0)), &Unwrap::default()).2, 12 * 6);
}

#[test]
fn odd_input_is_an_error_or_handled() {
    let good = cuboid(1.0, 1.0, 1.0);
    let o = Unwrap::default();
    assert_eq!(unwrap(&Mesh::default(), &o).unwrap(), (vec![], vec![]));
    let mut m = good.clone();
    m.tri[3][1] = 99;
    assert!(unwrap(&m, &o).unwrap_err().0.contains("triangle 3"));
    m = good.clone();
    m.pos[2].x = f32::NAN;
    assert!(unwrap(&m, &o).is_err());
    assert!(unwrap(&good, &Unwrap { angle_deg: f32::NAN, ..o.clone() }).is_err() && unwrap(&good, &Unwrap { max_stretch: 0.5, ..o.clone() }).is_err());
    assert!(stretch(&good, &[]).is_err() && charts(&good, &[]).is_err());
    // collapsed, zero-area, doubled, mirrored-double and fan-of-many triangles, and a vertex split along an edge
    m = good.clone();
    let k = m.pos.len() as u32;
    m.pos.extend([v3(0.5, 0.0, 0.0), v3(0.0, 0.0, 0.0), v3(0.2, 3.0, 1.0), v3(-3.0, 0.0, 2.0)]);
    m.tri.extend([[0, 0, 1], [0, k, 1], [0, 1, 5], [0, 5, 1], [0, 1, k + 2], [0, 1, k + 3], [k + 1, 0, k + 1], [k + 2, k + 2, k + 2]]);
    let (uv, id, n) = cut(&m, &o);
    assert!(uv.iter().all(|p| p.finite()) && id.iter().all(|&c| (c as usize) < n));
    assert!(pack(&mut uv.clone(), &id, &vec![1.0; n], &Pack::default()).unwrap().fill > 0.2);
    m.tri = vec![[1, 1, 1]; 3];
    assert_eq!(unwrap(&m, &o).unwrap().1, [0, 0, 0]);
    // random soup
    let mut s = 1u32;
    let mut rnd = |n: u32| { s = s.wrapping_mul(1664525).wrapping_add(1013904223); (s >> 8) % n };
    let pos = (0..60).map(|_| v3(rnd(9) as f32, rnd(9) as f32, rnd(4) as f32)).collect();
    let soup = Mesh::new(pos, (0..300).map(|_| [rnd(60), rnd(60), rnd(60)]).collect());
    let (uv, _, _) = cut(&soup, &o);
    assert!(uv.iter().all(|p| p.finite()));
}

#[test]
fn packing_keeps_margin_shape_and_density() {
    let (src, id) = mixed(40);
    let density: Vec<f32> = (0..40).map(|c| if c % 3 == 0 { 2.0 } else { 1.0 }).collect();
    for (rotate, margin) in [(true, 6), (false, 3)] {
        let o = Pack { size_px: 512, margin_px: margin, rotate, fill_target: 0.6 };
        let mut uv = src.clone();
        let p = pack(&mut uv, &id, &density, &o).unwrap();
        let mut again = src.clone();
        assert_eq!((pack(&mut again, &id, &density, &o).unwrap(), &again), (p, &uv), "not repeatable");
        assert_eq!(p.overlaps, 0);
        assert!(p.fill > 0.5, "fill {}", p.fill);
        let edge = margin as f32 * 0.5 - 0.02;
        for (c, q) in uv.iter().enumerate() {
            let px = *q * 512.0;
            assert!(px.x >= edge && px.y >= edge && px.x <= 512.0 - edge && px.y <= 512.0 - edge, "{px:?} too close to the border");
            let (a, b) = ((src[c] - src[c / 3 * 3]).len() * density[id[c / 3] as usize] * p.px_per_m, (*q - uv[c / 3 * 3]).len() * 512.0);
            assert!((a - b).abs() < 0.02, "corner {c}: {a} px became {b}");
            if !rotate { assert!(((src[c] - src[c / 3 * 3]) * density[id[c / 3] as usize] * p.px_per_m - (*q - uv[c / 3 * 3]) * 512.0).len() < 0.02); }
        }
        for a in 0..id.len() {
            assert!(area(&tri(&uv, a)) >= 0.0 || area(&tri(&src, a)) <= 0.0, "mirrored");
            for b in 0..a { if id[a] != id[b] {
                let d = dist(&tri(&uv, a), &tri(&uv, b)) * 512.0;
                assert!(d >= margin as f32 - 0.02, "charts {} and {} are {d} px apart", id[a], id[b]);
            } }
        }
    }
}

#[test]
fn pack_reports_what_is_wrong() {
    let t = [v2(0.0, 0.0), v2(1.0, 0.0), v2(0.0, 1.0)];
    let o = Pack::default();
    let e = |uv: &[V2], id: &[u32], d: &[f32], o: &Pack| pack(&mut uv.to_vec(), id, d, o).unwrap_err().0;
    assert!(e(&t, &[0, 0], &[1.0], &o).contains("one uv per corner"));
    assert!(e(&t, &[7], &[1.0], &o).contains("chart 7"));
    assert!(e(&t, &[0], &[0.0], &o).contains("density of chart 0"));
    assert!(e(&[t[0], t[1], v2(f32::NAN, 0.0)], &[0], &[1.0], &o).contains("triangle 0"));
    assert!(e(&t, &[0], &[1.0], &Pack { size_px: 0, ..o.clone() }).contains("size_px"));
    assert!(e(&t, &[0], &[1.0], &Pack { margin_px: u32::MAX / 8, ..o.clone() }).contains("margin_px"));
    let (uv, id) = (t.repeat(500), (0..500).collect::<Vec<u32>>());
    assert!(e(&uv, &id, &vec![1.0; 500], &Pack { size_px: 64, margin_px: 8, ..o.clone() }).contains("raise size_px"));
    assert_eq!(pack(&mut [], &[], &[], &o).unwrap().fill, 0.0);
    let mut point = [v2(3.0, 3.0); 3];
    assert_eq!(pack(&mut point, &[0], &[1.0], &o).unwrap().fill, 0.0);
    assert_eq!(point, [v2(0.5, 0.5); 3]);
}

#[test]
fn overlaps_count_texels_once_per_shared_edge() {
    let quad = |x: f32, y: f32, s: f32| [v2(x, y), v2(x + s, y), v2(x + s, y + s), v2(x, y), v2(x + s, y + s), v2(x, y + s)];
    // edges run exactly through texel centres
    assert_eq!(pack::overlaps(&[quad(0.5 / 64.0, 0.5 / 64.0, 0.25), quad(16.5 / 64.0, 0.5 / 64.0, 0.25)].concat(), 64), 0);
    assert_eq!(pack::overlaps(&[quad(0.0, 0.0, 0.5), quad(0.25, 0.25, 0.5)].concat(), 64), 16 * 16);
}

#[test]
fn stretch_and_charts_read_any_uvs() {
    let m = grid(3, 3, false, |r, c| v3(c, r, 0.0));
    let at = |k: V2| m.tri.iter().flatten().map(|&i| { let p = m.pos[i as usize]; v2(p.x * k.x, p.y * k.y) }).collect::<Vec<_>>();
    assert_eq!(charts(&m, &at(v2(1.0, 1.0))).unwrap(), [0; 8]);
    let (mean, max) = stretch(&m, &at(v2(8.0, 2.0))).unwrap();
    assert!((mean - 2.0).abs() < 1e-3 && (max - 2.0).abs() < 1e-3);
    let mut uv = at(v2(1.0, 1.0));
    for p in &mut uv[..12] { p.x += 5.0; }
    assert_eq!(charts(&m, &uv).unwrap(), [0, 0, 0, 0, 1, 1, 1, 1]);
}

/// every nasty mesh, judged by code that shares nothing with the crate
#[test]
fn nasty_meshes_survive() {
    let mut bad = vec![];
    for (i, (name, make)) in nasty().into_iter().enumerate() {
        let m = make(1);
        for (limit, angle_deg, margin) in [(1.25, 66.0, 4), ([1.05, 1.6, 4.0][i % 3], [25.0, 180.0][i % 2], [0, 1, 7][i % 3])] {
            let (src, id, n) = cut(&m, &Unwrap { max_stretch: limit, angle_deg, hide: None });
            let mut wrong = check::unwrapped(&m, &src, &id, limit as f64).0;
            let density: Vec<f32> = (0..n).map(|c| [1.0, 1.5, 0.4][c % 3]).collect();
            let mut uv = src.clone();
            let size = if n > 1500 { 4096 } else if n > 250 { 2048 } else { 1024 };
            match pack(&mut uv, &id, &density, &Pack { size_px: size, margin_px: margin, rotate: i % 4 > 0, fill_target: 0.3 }) {
                Ok(p) => {
                    wrong.extend(check::packed(&src, &uv, &id, &density, size, margin, p.px_per_m, p.fill));
                    if p.overlaps > 0 { wrong.push(format!("{} overlaps reported", p.overlaps)); }
                }
                Err(e) => wrong.push(e.0),
            }
            bad.extend(wrong.into_iter().map(|w| format!("{name}, stretch {limit}, {angle_deg} degrees, margin {margin}: {w}")));
        }
    }
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

/// four times the triangles may take about four times as long; the old pairwise searches took ten to twenty times
#[test]
fn time_grows_with_the_triangles() {
    for (name, make) in nasty().into_iter().filter(|n| ["fan", "drill", "tiny"].contains(&n.0)) {
        let time = |k: usize| { let m = make(k); (0..3).map(|_| { let t = std::time::Instant::now(); unwrap(&m, &Unwrap::default()).unwrap(); t.elapsed().as_secs_f32() }).fold(f32::INFINITY, f32::min) };
        let (one, four) = (time(1), time(4));
        // generous: other builds share the machine
        assert!(four < one * 14.0 + 0.3, "{name}: {one} s became {four} s");
    }
}

#[test]
fn thread_count_does_not_change_the_result() {
    let m = kit(1);
    let run = || { let (mut uv, id, n) = cut(&m, &Unwrap::default()); let p = pack(&mut uv, &id, &vec![1.0; n], &Pack { fill_target: 0.7, ..Pack::default() }).unwrap(); (uv, id, p) };
    let all = run();
    par::set_threads(1);
    let one = run();
    par::set_threads(0);
    assert!(all == one);
}

/// floors a little under what the packer reaches (0.75, 0.71): a change that loses density shows here
#[test]
fn an_asset_of_many_parts_fills_the_atlas() {
    let o = Pack { fill_target: 0.7, ..Pack::default() };
    let (kit_uv, kit_id, _) = cut(&kit(1), &Unwrap::default());
    for (what, (mut uv, id), floor) in [("kit", (kit_uv, kit_id), 0.72), ("200 mixed", mixed(200), 0.7)] {
        let n = *id.iter().max().unwrap() as usize + 1;
        let p = pack(&mut uv, &id, &vec![1.0; n], &o).unwrap();
        assert!(p.fill >= floor && p.overlaps == 0, "{what}: {p:?}");
    }
}

/// more charts than the margins leave room for: an answer, not a long search
#[test]
fn hopeless_packs_fail_at_once() {
    let n = 50_000;
    let mut uv = [v2(0.0, 0.0), v2(1.0, 0.0), v2(0.0, 1.0)].repeat(n);
    let id: Vec<u32> = (0..n as u32).collect();
    for (size_px, margin_px) in [(256, 8), (64, 16), (1024, 1 << 30)] {
        let t = std::time::Instant::now();
        let e = pack(&mut uv, &id, &vec![1.0; n], &Pack { size_px, margin_px, ..Pack::default() }).unwrap_err().to_string();
        assert!(e.contains("margin") && t.elapsed().as_secs_f32() < 5.0, "{e}");
    }
}

#[test]
fn small_parts_keep_their_shape_whatever_else_is_there() {
    let ball = blob(0.02, 32, 64, 0.0);
    let o = Unwrap::default();
    let lost = |m: &Mesh| { let (uv, _) = unwrap(m, &o).unwrap(); assert!(stretch(m, &uv).unwrap().1 <= 1.26); (0..ball.tri.len()).filter(|&t| !(area(&tri(&uv, t)) > 0.0)).count() };
    assert_eq!(lost(&ball), 0);
    let mut far = ball.clone();
    far.pos.push(v3(1e5, 0.0, 0.0));
    assert_eq!(unwrap(&far, &o).unwrap(), unwrap(&ball, &o).unwrap(), "a vertex no triangle uses changed the result");
    let mut both = ball.clone();
    let k = both.pos.len() as u32;
    both.pos.extend([v3(-500.0, -500.0, -1.0), v3(500.0, -500.0, -1.0), v3(500.0, 500.0, -1.0)]);
    both.tri.push([k, k + 1, k + 2]);
    assert_eq!(lost(&both), 0);
    // corners a rounding apart are still one place, also away from the origin
    let (cube, mut soup) = (cuboid(1.0, 1.0, 1.0), Mesh::default());
    for (i, t) in cube.tri.iter().enumerate() {
        soup.tri.push([0, 1, 2].map(|k| (i * 3 + k) as u32));
        soup.pos.extend(t.iter().map(|&v| cube.pos[v as usize] + V3::splat(100.0 + 1e-5 * (i % 2) as f32)));
    }
    assert_eq!(cut(&soup, &o).2, 6);
}

#[test]
fn any_size_is_cut_alike() {
    let ball = blob(1.0, 16, 24, 0.1);
    let charts = |m: &Mesh, s: f32| 1 + *unwrap(&Mesh::new(m.pos.iter().map(|p| *p * s).collect(), m.tri.clone()), &Unwrap::default()).unwrap().1.iter().max().unwrap() as i32;
    let want = charts(&ball, 1.0);
    for s in [1e-9f32, 1e-6, 1e-3, 1e3, 3e6, 1e10] {
        assert_eq!(charts(&cuboid(1.0, 1.0, 1.0), s), 6, "box of {s} m");
        assert!((charts(&ball, s) - want).abs() <= 1, "ball of {s} m: {} charts, {want} at 1 m", charts(&ball, s));
    }
}

#[test]
fn overlaps_of_far_and_broken_uvs() {
    let t = |s: f32| [v2(-s, -s), v2(s, -s), v2(0.0, s)];
    for s in [4.0, 1e6, 1e10, 1e20, 1e38] { assert_eq!((overlaps(&[t(s), t(s)].concat(), 64), overlaps(&t(s), 64)), (64 * 64, 0), "{s}"); }
    assert_eq!(overlaps(&[t(4.0), [v2(f32::INFINITY, 0.0), v2(f32::NAN, 1.0), v2(0.0, 1.0)]].concat(), 64), 0);
}

#[test]
fn squeezed_charts_are_not_adopted() {
    // two squares; the uvs of the second are squeezed to a hair, as decimation can leave them
    let m = Mesh::new((0..8).map(|i| v3((i % 2) as f32 + (i / 4 * 3) as f32, (i / 2 % 2) as f32, 0.0)).collect(), vec![[0, 1, 3], [0, 3, 2], [4, 5, 7], [4, 7, 6]]);
    let map = |f: &dyn Fn(usize, V3) -> V2| m.tri.iter().flatten().map(|&i| f(i as usize, m.pos[i as usize])).collect::<Vec<V2>>();
    let mut uv = map(&|i, p| if i < 4 { v2(p.x, p.y) * 0.1 } else { v2(0.5 + p.x * 0.01, 0.5 + p.y * 1e-6) });
    assert_eq!(adopt(&m, &mut uv).unwrap(), (vec![0, 0, 1, 1], vec![2, 3]));
    assert!((area(&tri(&uv, 0)) - 0.5).abs() < 1e-5, "not at true size");
    // a stretch of 10:1 may be what the author wants
    assert!(adopt(&m, &mut map(&|_, p| v2(p.x * 0.01, p.y * 0.1))).unwrap().1.is_empty());
}
