//! EXT_meshopt_compression codecs, vertex order and quantisation. Knows nothing about any game or asset kind:
//! everything works on byte strides, index slices and `base::Mesh`.
//!
//! For a small file: `optimize_mesh` (or `optimize_cache` then `optimize_fetch`), quantise, then
//! `encode_vertex` / `encode_index`. Encoding an unordered mesh works but compresses badly.

mod filter;
mod index;
mod order;
mod quant;
#[cfg(test)]
mod tests;
mod vertex;

pub use filter::{decode_filter_exp, decode_filter_oct, decode_filter_quat};
pub use index::{decode_index, decode_index_sequence, encode_index, encode_index_sequence};
pub use order::{optimize_cache, optimize_fetch, optimize_mesh, remap_vertices};
pub use quant::{encode_oct, from_snorm16, from_snorm8, snorm16, snorm8, unorm16, unorm8};
pub use vertex::{decode_vertex, encode_vertex};

/// decoded data larger than this is refused: no asset buffer is that big, and sizes come from files
const MAX_BYTES: usize = 1 << 30;

fn buffer(len: usize) -> base::Res<Vec<u8>> {
    let mut v = Vec::new();
    if v.try_reserve_exact(len).is_err() {
        base::bail!("meshopt: cannot allocate {len} bytes for the decoded data");
    }
    v.resize(len, 0);
    Ok(v)
}
