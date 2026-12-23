//! PNG, JPEG, deflate, resize, image metrics. Std only, nothing game-specific.
//!
//! Decoders return `Err` on bad input. Encoders and pixel operations panic on a malformed image (`px.len() != w*h*ch`,
//! channels outside 1..=4) or an impossible size, which is a caller bug. Channels: 1 grey, 2 grey+alpha, 3 RGB, 4 RGBA.
mod deflate;
mod huff;
mod jpeg_dec;
mod jpeg_enc;
mod ops;
mod png;

pub use deflate::{adler32, crc32, deflate, deflate_level, inflate, inflate_max, unzlib, unzlib_max, zlib, zlib_level};
pub use jpeg_dec::{jpeg_decode, jpeg_orientation};
pub use jpeg_enc::{jpeg_encode, jpeg_encode_opts, JpegOpts};
pub use ops::{convert, from_u16, orient, psnr, resize, resize_with, ssim, to_f32, to_u16, to_u8, Filter, Sampling};
pub use png::{png_decode, png_decode16, png_encode, png_encode16, png_encode_level, Image16};

/// Largest image (width * height) any decoder or resize will produce: 8192 x 8192.
pub const MAX_PIXELS: usize = 1 << 26;

fn check(w: usize, h: usize, ch: usize, len: usize) {
    assert!((1..=4).contains(&ch), "image has {ch} channels; use 1 to 4");
    assert!(w.checked_mul(h).and_then(|n| n.checked_mul(ch)) == Some(len), "image is {w}x{h}x{ch} but holds {len} samples");
}
