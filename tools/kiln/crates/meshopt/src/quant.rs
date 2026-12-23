//! Normalised integers as glTF (and KHR_mesh_quantization) reads them. NaN becomes 0, out of range is clamped.
use base::V3;

/// -1..=1 to -127..=127.
#[inline]
pub fn snorm8(v: f32) -> i8 {
    (v.clamp(-1.0, 1.0) * 127.0).round() as i8
}
/// -1..=1 to -32767..=32767.
#[inline]
pub fn snorm16(v: f32) -> i16 {
    (v.clamp(-1.0, 1.0) * 32767.0).round() as i16
}
/// 0..=1 to 0..=255.
#[inline]
pub fn unorm8(v: f32) -> u8 {
    (v.clamp(0.0, 1.0) * 255.0).round() as u8
}
/// 0..=1 to 0..=65535.
#[inline]
pub fn unorm16(v: f32) -> u16 {
    (v.clamp(0.0, 1.0) * 65535.0).round() as u16
}
/// The value a decoder sees for a normalised i8 (-128 also reads as -1).
#[inline]
pub fn from_snorm8(v: i8) -> f32 {
    (v as f32 / 127.0).max(-1.0)
}
/// The value a decoder sees for a normalised i16 (-32768 also reads as -1).
#[inline]
pub fn from_snorm16(v: i16) -> f32 {
    (v as f32 / 32767.0).max(-1.0)
}

/// Unit vector to the OCTAHEDRAL filter's input `[x, y, one]` at `bits` (2..=16) precision; the fourth value of the
/// element is the caller's (a tangent's sign). Store as i8 (byteStride 4) if `bits <= 8`, else i16 (byteStride 8).
pub fn encode_oct(n: V3, bits: u32) -> [i16; 3] {
    let one = ((1i32 << (bits.clamp(2, 16) - 1)) - 1) as f32;
    let sum = n.x.abs() + n.y.abs() + n.z.abs();
    let s = if sum > 0.0 { 1.0 / sum } else { 0.0 };
    let (mut x, mut y) = (n.x * s, n.y * s);
    if n.z < 0.0 {
        (x, y) = ((1.0 - y.abs()) * 1f32.copysign(x), (1.0 - x.abs()) * 1f32.copysign(y));
    }
    [(x.clamp(-1.0, 1.0) * one).round() as i16, (y.clamp(-1.0, 1.0) * one).round() as i16, one as i16]
}
