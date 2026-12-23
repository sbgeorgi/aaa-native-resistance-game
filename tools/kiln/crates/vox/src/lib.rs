//! Closed manifold meshes from triangle soup and from functions.
//!
//! Both ways sample a sparse lattice of 8^3 blocks along the surface and build one vertex per surface cell (dual contouring).
//! Results are closed, 2-manifold and carry no attributes. Parts and gaps thinner than about one voxel are lost.
mod adapt;
mod field;
mod grid;
mod soup;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod shapes;
mod util;

use base::{bail, Mesh, Res, V3};

/// How to build the surface. `default()` is what Blender's voxel remesh does: uniform, rounded, cavities filled.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Remesh {
    /// how far each cell's surface may move, in voxels (rms), to save triangles on flat areas; 0 = uniform, 0.05 is invisible, 0.3 is coarse
    pub adaptivity: f32,
    /// true keeps edges and corners exactly where they are, false rounds them by about a voxel
    pub keep_sharp: bool,
    /// drops closed cavities inside the solid, and anything floating in them
    pub fill_inside: bool,
}
impl Default for Remesh { fn default() -> Remesh { Remesh { adaptivity: 0.0, keep_sharp: false, fill_inside: true } } }

/// The union of all shells in `m` as one closed manifold skin with cells of `voxel` metres.
/// Takes overlapping shells, unwelded or two-sided faces, mixed winding and holes (closed flat). Open sheets and parts thinner than
/// a voxel vanish; more than 5% of the surface lost that way is an error that names the voxel to use.
pub fn remesh(m: &Mesh, voxel: f32, o: &Remesh) -> Res<Mesh> {
    check(o)?;
    let s = soup::Soup::new(m, voxel)?;
    let (g, cross) = s.grid()?;
    if cross.iter().all(|c| c.h.is_empty()) { bail!("remesh: no lattice point lies inside at voxel {voxel}: the faces are wound at random or cancel out; make them closed shells or use a smaller voxel"); }
    let frame = s.into_frame();
    build(&g, cross, &frame, o)
}

/// The surface f = 0 inside `bounds` as a closed manifold with sharp edges kept; f < 0 is inside. Where the bounds cut the solid it gets a flat lid.
/// `f` fills one value per point, called from many threads with a few hundred points at a time. It should grow like a distance
/// (any constant slope); it is sampled only near the surface, so a separate part smaller than 8 voxels may be missed if it does not.
pub fn mesh_field(bounds: (V3, V3), voxel: f32, f: &(dyn Fn(&[V3], &mut [f32]) + Sync)) -> Res<Mesh> {
    mesh_field_with(bounds, voxel, &Remesh { adaptivity: 0.0, keep_sharp: true, fill_inside: false }, f)
}

/// `mesh_field` with the options of `remesh`
pub fn mesh_field_with(bounds: (V3, V3), voxel: f32, o: &Remesh, f: &(dyn Fn(&[V3], &mut [f32]) + Sync)) -> Res<Mesh> {
    check(o)?;
    let (g, cross, frame) = field::grid(bounds, voxel, f)?;
    build(&g, cross, &frame, o)
}

fn check(o: &Remesh) -> Res<()> {
    if !(o.adaptivity >= 0.0 && o.adaptivity.is_finite()) { bail!("adaptivity is a distance in voxels, 0 or more, got {}", o.adaptivity); }
    Ok(())
}

fn build(g: &grid::Grid, cross: Vec<grid::Cross>, frame: &grid::Frame, o: &Remesh) -> Res<Mesh> {
    let (mut pos, mut tri) = grid::surface(g, &cross, frame, o.keep_sharp, o.adaptivity);
    drop(cross);
    let cut = o.fill_inside && util::fill_cavities(&pos, &mut tri);
    if cut || o.adaptivity > 0.0 { util::compact(&mut pos, &mut tri); }
    Ok(Mesh::new(pos, tri))
}
