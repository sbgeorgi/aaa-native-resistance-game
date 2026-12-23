//! Triangle and vertex order: what makes the codecs (and a GPU's vertex cache) work well.
//! Greedy best-score ordering after Tom Forsyth's "Linear-Speed Vertex Cache Optimisation", with weights
//! tuned for compressed size rather than for cache misses alone.
use base::{bail, Dom, Mesh, Res};

const CACHE: usize = 16;
/// score by position in the simulated cache; the first three are the last triangle
const RECENT: [f32; CACHE] = [1.12, 1.12, 1.12, 0.36, 0.35, 0.35, 0.34, 0.34, 0.33, 0.33, 0.32, 0.31, 0.30, 0.29, 0.27, 0.25];
/// score by triangles still waiting on the vertex, so that nearly finished ones are closed off
const VALENCE: [f32; 8] = [0.0, 2.0, 1.41, 1.15, 1.0, 0.89, 0.82, 0.76];
/// a fan with thousands of triangles must not make the search quadratic
const SEARCH: usize = 64;

fn check(indices: &[u32], vertex_count: usize) -> Res<()> {
    if indices.len() % 3 != 0 {
        bail!("{} indices are not whole triangles", indices.len());
    }
    if vertex_count > u32::MAX as usize || indices.len() > u32::MAX as usize {
        bail!("mesh is too large for 32-bit indices");
    }
    if let Some(i) = indices.iter().position(|&i| i as usize >= vertex_count) {
        bail!("index {i} is {}, past the {vertex_count} vertices", indices[i]);
    }
    Ok(())
}

/// triangle numbers in the order to draw them; indices are already checked
fn triangle_order(indices: &[u32], vertex_count: usize) -> Vec<u32> {
    let count = indices.len() / 3;
    // vertex -> triangles, as one array cut at `start`; `len` shrinks as drawn ones are dropped
    let mut live = vec![0u32; vertex_count];
    indices.iter().for_each(|&v| live[v as usize] += 1);
    let mut start = Vec::with_capacity(vertex_count);
    let mut sum = 0u32;
    for &n in &live {
        start.push(sum);
        sum += n;
    }
    let mut len = vec![0u32; vertex_count];
    let mut around = vec![0u32; indices.len()];
    for (i, &v) in indices.iter().enumerate() {
        let v = v as usize;
        around[(start[v] + len[v]) as usize] = (i / 3) as u32;
        len[v] += 1;
    }
    let mut score: Vec<f32> = live.iter().map(|&n| VALENCE[(n as usize).min(7)]).collect();
    let mut done = vec![false; count];
    let mut cache: Vec<u32> = Vec::with_capacity(CACHE + 3);
    let mut next: Vec<u32> = Vec::with_capacity(CACHE + 3);
    let mut order = Vec::with_capacity(count);
    let (mut best, mut cursor) = (None, 0);
    while order.len() < count {
        let t = best.unwrap_or_else(|| {
            while done[cursor] {
                cursor += 1;
            }
            cursor
        });
        done[t] = true;
        order.push(t as u32);
        let tri = &indices[t * 3..t * 3 + 3];
        next.clear();
        for &v in tri {
            live[v as usize] -= 1;
            if !next.contains(&v) {
                next.push(v);
            }
        }
        next.extend(cache.iter().filter(|v| !tri.contains(v)));
        for (i, &v) in next.iter().enumerate() {
            let v = v as usize;
            score[v] = RECENT.get(i).copied().unwrap_or(0.0) + VALENCE[(live[v] as usize).min(7)];
        }
        next.truncate(CACHE);
        std::mem::swap(&mut cache, &mut next);

        best = None;
        let mut top = f32::MIN;
        for &v in &cache {
            let v = v as usize;
            let (mut i, mut seen) = (0, 0);
            while i < len[v] as usize && seen < SEARCH {
                let at = start[v] as usize + i;
                let t = around[at] as usize;
                if done[t] {
                    len[v] -= 1;
                    around[at] = around[start[v] as usize + len[v] as usize];
                    continue;
                }
                let s: f32 = indices[t * 3..t * 3 + 3].iter().map(|&v| score[v as usize]).sum();
                if s > top {
                    (top, best) = (s, Some(t));
                }
                i += 1;
                seen += 1;
            }
        }
    }
    order
}

/// The same triangles, reordered so that each reuses recently used vertices. Run `optimize_fetch` afterwards.
pub fn optimize_cache(indices: &[u32], vertex_count: usize) -> Res<Vec<u32>> {
    check(indices, vertex_count)?;
    let mut out = Vec::with_capacity(indices.len());
    for t in triangle_order(indices, vertex_count) {
        out.extend_from_slice(&indices[t as usize * 3..][..3]);
    }
    Ok(out)
}

/// Renumbers vertices in order of first use, rewriting `indices`, and returns `remap[old] = new`
/// (`u32::MAX` for a vertex no triangle uses). Move vertex data with `remap_vertices`.
pub fn optimize_fetch(indices: &mut [u32], vertex_count: usize) -> Res<Vec<u32>> {
    check(indices, vertex_count)?;
    let mut remap = vec![u32::MAX; vertex_count];
    let mut used = 0;
    for i in indices {
        let r = &mut remap[*i as usize];
        if *r == u32::MAX {
            *r = used;
            used += 1;
        }
        *i = *r;
    }
    Ok(remap)
}

/// Applies an `optimize_fetch` remap to vertex data of `n` items per vertex, dropping unused vertices.
/// Panics if `data` does not hold `n * remap.len()` items.
pub fn remap_vertices<T: Copy + Default>(data: &[T], n: usize, remap: &[u32]) -> Vec<T> {
    assert_eq!(data.len(), n * remap.len(), "remap_vertices: {n} per vertex, {} vertices", remap.len());
    let used = remap.iter().filter(|&&r| r != u32::MAX).count();
    let mut out = vec![T::default(); used * n];
    for (old, &new) in remap.iter().enumerate() {
        if new != u32::MAX {
            out[new as usize * n..][..n].copy_from_slice(&data[old * n..][..n]);
        }
    }
    out
}

/// Cache and fetch order for a whole mesh: triangles, vertices and every attribute move together, unused
/// vertices are dropped. Split by material first if each material is written as its own primitive.
pub fn optimize_mesh(mesh: &mut Mesh) -> Res<()> {
    mesh.check()?;
    let order = triangle_order(mesh.tri.as_flattened(), mesh.pos.len());
    let mut tri: Vec<[u32; 3]> = order.iter().map(|&t| mesh.tri[t as usize]).collect();
    let remap = optimize_fetch(tri.as_flattened_mut(), mesh.pos.len())?;
    mesh.tri = tri;
    mesh.pos = remap_vertices(&mesh.pos, 1, &remap);
    for a in &mut mesh.attrs {
        let per_face = match a.dom {
            Dom::Vert => {
                a.data = remap_vertices(&a.data, a.n, &remap);
                continue;
            }
            Dom::Corner => a.n * 3,
            Dom::Face => a.n,
        };
        a.data = order.iter().flat_map(|&t| &a.data[t as usize * per_face..][..per_face]).copied().collect();
    }
    Ok(())
}
