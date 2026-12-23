//! Shared ground for every kiln crate. No external crates anywhere in the workspace.
pub mod hash;
pub mod image;
pub mod json;
pub mod math;
pub mod mesh;
pub mod par;
pub mod simd;
pub mod sys;

pub use image::{Image, ImageF};
pub use json::Json;
pub use math::{v2, v3, M4, Quat, V2, V3};
pub use mesh::{Attr, Dom, Mesh};

/// One error type: a message an agent can act on. Say what was wrong, where, and what to do.
#[derive(Clone, Debug, PartialEq)]
pub struct Error(pub String);
pub type Res<T> = Result<T, Error>;
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for Error {}
impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error(e.to_string())
    }
}
/// `bail!("chart {i} is empty")`
#[macro_export]
macro_rules! bail { ($($t:tt)*) => { return Err($crate::Error(format!($($t)*))) } }
