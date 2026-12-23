//! Interleaved rasters, row 0 at the top. (UV v is up, so a texel row y covers v = 1 - (y + 0.5) / h.)
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Image { pub w: usize, pub h: usize, pub ch: usize, pub px: Vec<u8> }
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ImageF { pub w: usize, pub h: usize, pub ch: usize, pub px: Vec<f32> }
impl Image {
    pub fn new(w: usize, h: usize, ch: usize) -> Image { Image { w, h, ch, px: vec![0; w * h * ch] } }
    #[inline] pub fn at(&self, x: usize, y: usize) -> &[u8] { let i = (y * self.w + x) * self.ch; &self.px[i..i + self.ch] }
}
impl ImageF {
    pub fn new(w: usize, h: usize, ch: usize) -> ImageF { ImageF { w, h, ch, px: vec![0.0; w * h * ch] } }
    #[inline] pub fn at(&self, x: usize, y: usize) -> &[f32] { let i = (y * self.w + x) * self.ch; &self.px[i..i + self.ch] }
}
#[inline] pub fn srgb_to_linear(c: f32) -> f32 { if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) } }
#[inline] pub fn linear_to_srgb(c: f32) -> f32 { if c <= 0.0031308 { c * 12.92 } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 } }
#[inline] pub fn to_u8(c: f32) -> u8 { (c.clamp(0.0, 1.0) * 255.0 + 0.5) as u8 }
