//! Mesh topology: weld, normals, tangents, decimate, subdivide, smooth, bevel, hull, health.
//!
//! One rule for all of them: a mesh is checked on entry (`Mesh::check`), bad input is an `Err` that says what to change,
//! and the result never depends on the thread count.
mod bevel;
mod decimate;
mod health;
mod hull;
mod near;
mod subdiv;
mod tangent;
mod topo;

pub use bevel::bevel;
pub use decimate::{decimate, Decimate};
pub use health::{check, Health};
pub use hull::hull;
pub use near::distance;
pub use subdiv::{catmull_clark, smooth};
pub use tangent::tangents;
pub use topo::{components, normals, normals_by, orient, split_verts, weld, Weigh};

#[cfg(test)]
pub(crate) mod shapes;
#[cfg(test)]
mod props;
