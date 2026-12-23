//! The one mesh type the kernels pass around: triangles plus named float attributes.
use crate::{math::*, Res};

/// what an attribute has one value per
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dom { Vert, Corner, Face }

#[derive(Clone, Debug, PartialEq)]
pub struct Attr {
    pub name: String,
    pub dom: Dom,
    /// floats per element (1..=16)
    pub n: usize,
    /// element-major: element i is data[i*n..(i+1)*n]; corner i = triangle i/3, corner i%3
    pub data: Vec<f32>,
}

/// Names with a fixed meaning: "uv" (Corner or Vert, 2, v up), "normal" (Vert or Corner, 3, unit),
/// "tangent" (4, w = bitangent sign), "mat" (Face, 1, index), "chart" (Face, 1, index),
/// "joints"/"weights" (Vert, 4), "color" (3 or 4, linear). Anything else is the caller's and is carried through.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mesh {
    pub pos: Vec<V3>,
    /// counter-clockwise seen from outside
    pub tri: Vec<[u32; 3]>,
    pub attrs: Vec<Attr>,
}

impl Mesh {
    pub fn new(pos: Vec<V3>, tri: Vec<[u32; 3]>) -> Mesh { Mesh { pos, tri, attrs: vec![] } }
    pub fn attr(&self, name: &str) -> Option<&Attr> { self.attrs.iter().find(|a| a.name == name) }
    pub fn count(&self, d: Dom) -> usize { match d { Dom::Vert => self.pos.len(), Dom::Corner => self.tri.len() * 3, Dom::Face => self.tri.len() } }
    /// add or replace
    pub fn set(&mut self, name: &str, dom: Dom, n: usize, data: Vec<f32>) {
        assert_eq!(data.len(), self.count(dom) * n, "attribute {name}: wrong length");
        self.attrs.retain(|a| a.name != name);
        self.attrs.push(Attr { name: name.into(), dom, n, data });
    }
    #[inline] pub fn corners(&self, f: usize) -> [V3; 3] { self.tri[f].map(|i| self.pos[i as usize]) }
    /// length = twice the area
    #[inline] pub fn cross(&self, f: usize) -> V3 { let [a, b, c] = self.corners(f); (b - a).cross(c - a) }
    pub fn bounds(&self) -> (V3, V3) {
        self.pos.iter().fold((V3::splat(f32::INFINITY), V3::splat(f32::NEG_INFINITY)), |(l, h), &p| (l.min(p), h.max(p)))
    }
    /// indices in range, finite positions, attribute lengths right: call it on anything that came from outside
    pub fn check(&self) -> Res<()> {
        let n = self.pos.len() as u32;
        if let Some(i) = self.tri.iter().position(|t| t.iter().any(|&i| i >= n)) { crate::bail!("triangle {i} points past the {n} vertices"); }
        if let Some(i) = self.pos.iter().position(|p| !p.finite()) { crate::bail!("vertex {i} is not finite: {:?}", self.pos[i]); }
        for a in &self.attrs { if a.data.len() != self.count(a.dom) * a.n { crate::bail!("attribute {} has {} floats, needs {}", a.name, a.data.len(), self.count(a.dom) * a.n); } }
        Ok(())
    }
    /// joins meshes; an attribute missing from one part is filled with zeros there. Same-named attributes must agree on dom and n.
    pub fn concat(parts: &[&Mesh]) -> Res<Mesh> {
        let mut out = Mesh::default();
        for p in parts {
            let base = out.pos.len() as u32;
            for a in &p.attrs {
                match out.attr(&a.name) {
                    Some(b) if (b.dom, b.n) != (a.dom, a.n) => crate::bail!("cannot join meshes: attribute {} is {:?}x{} in one and {:?}x{} in another", a.name, b.dom, b.n, a.dom, a.n),
                    Some(_) => {}
                    None => { let z = vec![0.0; out.count(a.dom) * a.n]; out.set(&a.name, a.dom, a.n, z); }
                }
            }
            out.pos.extend_from_slice(&p.pos);
            out.tri.extend(p.tri.iter().map(|t| t.map(|i| i + base)));
            for i in 0..out.attrs.len() {
                let want = out.count(out.attrs[i].dom) * out.attrs[i].n;
                let a = &mut out.attrs[i];
                if let Some(s) = p.attr(&a.name) { a.data.extend_from_slice(&s.data); }
                a.data.resize(want, 0.0);
            }
        }
        Ok(out)
    }
}

#[test]
fn concat_fills_missing_attributes() {
    let t = |x: f32| Mesh::new(vec![v3(x, 0.0, 0.0), v3(x + 1.0, 0.0, 0.0), v3(x, 1.0, 0.0)], vec![[0, 1, 2]]);
    let (a, mut b) = (t(0.0), t(5.0));
    b.set("sway", Dom::Vert, 1, vec![1.0, 2.0, 3.0]);
    let m = Mesh::concat(&[&a, &b]).unwrap();
    m.check().unwrap();
    assert_eq!(m.attr("sway").unwrap().data, [0.0, 0.0, 0.0, 1.0, 2.0, 3.0]);
    assert_eq!(m.tri[1], [3, 4, 5]);
}
