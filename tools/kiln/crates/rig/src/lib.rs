//! Skeletons and motion for any creature, character or prop. Names, hierarchy and clips are data.
//!
//! Model space is the authoring space (metres, z up, front -y); every function that cares about "up" takes it as an argument.
//! A pose is absolute parent-relative TRS per bone (as glTF stores it). Angles are radians, times are seconds.
//! Typical flow: `Skeleton::from_defs` -> `Influences::by_distance` -> `Clip::from_frames` -> `Influences::skin(&skel.matrices(&clip.sample(&skel, t)), pos)`.

mod clip;
mod motion;
mod skeleton;
mod solve;
mod weights;

pub use clip::{blend, keep_clips, Channel, Clip, Frame, Seam, Track, MAX_FRAMES};
pub use motion::{Stride, Travel};
pub use skeleton::{align_roll, rest_rotation, to_ypr, ypr, Bone, BoneDef, Pose, Skeleton, Xf, MAX_BONES};
pub use solve::{look_at, two_bone_ik};
pub use weights::Influences;

#[cfg(test)]
mod tests;
