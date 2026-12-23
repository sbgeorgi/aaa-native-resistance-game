//! Decode filters: applied in place to the bytes `decode_vertex` returned.
use base::{bail, par, Res};

/// elements per task
const GRAIN: usize = 8192;

fn elements(data: &mut [u8], stride: usize, f: impl Fn(&mut [u8]) + Sync) -> Res<()> {
    if data.len() % stride != 0 {
        bail!("meshopt filter: {} bytes are not whole elements of {stride}", data.len());
    }
    par::chunks(data, GRAIN * stride, |_, part| part.chunks_exact_mut(stride).for_each(&f));
    Ok(())
}

/// The float-to-int trick of meshoptimizer's SIMD decoders (three.js runs those): add 3 * 2^22 and keep the low bits.
/// Ties go to even, and results match the JS decoder bit for bit, which plain `round` does not.
#[inline]
fn snap(v: f32) -> i32 {
    (v + 12_582_912.0).to_bits() as i32
}

fn oct(x: i32, y: i32, one: i32, max: f32) -> [i32; 3] {
    let (x, y) = (x as f32, y as f32);
    let z = one as f32 - (x.abs() + y.abs());
    let t = z.min(0.0);
    let x = x + if x >= 0.0 { t } else { -t };
    let y = y + if y >= 0.0 { t } else { -t };
    // the order of the sum is the decoder's; a zero vector (never produced by an encoder) comes out zero
    let s = max / (x * x + (y * y + z * z)).sqrt();
    [snap(x * s), snap(y * s), snap(z * s)]
}

/// OCTAHEDRAL: elements of 4 x i8 (`stride` 4) or 4 x i16 (`stride` 8) become snorm xyz; the fourth value is kept.
pub fn decode_filter_oct(data: &mut [u8], stride: usize) -> Res<()> {
    match stride {
        4 => elements(data, 4, |e| {
            let v = oct(e[0] as i8 as i32, e[1] as i8 as i32, e[2] as i8 as i32, 127.0);
            for k in 0..3 {
                e[k] = v[k] as u8;
            }
        }),
        8 => elements(data, 8, |e| {
            let at = |k: usize| i16::from_le_bytes([e[k * 2], e[k * 2 + 1]]) as i32;
            let v = oct(at(0), at(1), at(2), 32767.0);
            for k in 0..3 {
                e[k * 2..k * 2 + 2].copy_from_slice(&(v[k] as i16).to_le_bytes());
            }
        }),
        _ => bail!("meshopt OCTAHEDRAL filter needs byteStride 4 or 8, not {stride}"),
    }
}

/// QUATERNION: elements of 4 x i16 (stride 8), three small components plus which one was dropped, become snorm xyzw.
pub fn decode_filter_quat(data: &mut [u8]) -> Res<()> {
    elements(data, 8, |e| {
        let q: [i16; 4] = std::array::from_fn(|k| i16::from_le_bytes([e[k * 2], e[k * 2 + 1]]));
        // operation order as in the SIMD decoder, for the same bits
        let s = std::f32::consts::FRAC_1_SQRT_2 / (q[3] | 3) as f32;
        let [x, y, z] = [q[0] as f32 * s, q[1] as f32 * s, q[2] as f32 * s];
        let w = (1.0 - (x * x + (y * y + z * z))).max(0.0).sqrt();
        let max = (q[3] & 3) as usize;
        for (k, v) in [w, x, y, z].into_iter().enumerate() {
            let at = (max + k) % 4 * 2;
            e[at..at + 2].copy_from_slice(&(snap(v * 32767.0) as i16).to_le_bytes());
        }
    })
}

/// EXPONENTIAL: each u32 is an 8-bit exponent and a signed 24-bit mantissa and becomes the f32 `m * 2^e`.
pub fn decode_filter_exp(data: &mut [u8]) -> Res<()> {
    elements(data, 4, |e| {
        let v = i32::from_le_bytes([e[0], e[1], e[2], e[3]]);
        // valid exponents are -100..=100; clamping keeps damaged input from wrapping into the sign bit
        let scale = f32::from_bits((((v >> 24) + 127).clamp(0, 254) as u32) << 23);
        e.copy_from_slice(&(((v << 8) >> 8) as f32 * scale).to_le_bytes());
    })
}
