//! Functions of position as SIMD programs: build a [`Graph`], compile the outputs you need into a [`Program`], run it over columns.
//!
//! ```
//! use field::*;
//! let mut g = Graph::default();
//! let p = g.p();
//! let grain = g.op(Op::Fbm(Fractal { detail: 4.0, ..Default::default() }), &p);
//! let prog = Program::new(&g, &[grain]);
//! let (x, y, z) = ([0.1, 0.2], [0.0, 0.0], [0.5, 0.5]);
//! let mut out = [0.0; 2];
//! // columns go in the order of prog.inputs(): here P(0), P(1), P(2)
//! prog.eval(&[&x, &y, &z], 2, &mut [&mut out]);
//! ```
//! Numbers are f32 and follow IEEE (1/0 = inf, sqrt(-1) = NaN) unless an op says otherwise. A comparison gives 1 or 0.
//! Results depend only on the graph and the inputs, never on batch size, thread count or position in the column.
mod kern;
mod prog;
mod shape;
#[cfg(test)]
mod naive;
#[cfg(test)]
mod tests;

use base::{bail, Image, ImageF, Res, V3};
pub use prog::Program;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::sync::Arc;

/// index of a node in its [`Graph`]; only valid in the graph that made it
pub type Id = u32;
/// three nodes: a point, a direction or a linear rgb colour
pub type Id3 = [Id; 3];

/// What a program reads. The caller fills one f32 column for each entry of [`Program::inputs`].
#[derive(Clone, Debug, PartialEq)]
pub enum In {
    /// position axis 0..2, metres
    P(u8),
    /// surface normal axis 0..2
    N(u8),
    /// texture coordinate 0 = u, 1 = v (up)
    Uv(u8),
    /// mesh attribute and its component
    Attr(String, u8),
    /// ambient occlusion, 1 = open; `inside` looks into the solid, `local` sees only the own piece
    Ao { radius: f32, inside: bool, local: bool },
    /// seconds
    Time,
}

/// Lattice of the noise ops: `seed` picks another pattern; `period` makes it repeat after that many units on each axis (0 = never).
#[derive(Clone, Copy, Debug, Default, PartialEq, Hash)]
pub struct Lattice { pub seed: u32, pub period: [u16; 3] }
/// Octave stack as in Blender's Noise Texture: floor(detail)+1 octaves, each twice as fine and `rough` times as strong; the fraction of
/// `detail` fades in one more. detail is clamped to 0..15, rough to 0..1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fractal { pub detail: f32, pub rough: f32, pub at: Lattice }
impl Default for Fractal { fn default() -> Self { Fractal { detail: 2.0, rough: 0.5, at: Lattice::default() } } }
/// Voronoi cells, one feature point in each unit cube; `jitter` 0 = regular grid, 1 = anywhere in the cube.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cells { pub out: Cell, pub jitter: f32, pub at: Lattice }
impl Default for Cells { fn default() -> Self { Cells { out: Cell::F1, jitter: 1.0, at: Lattice::default() } } }
/// Which value of the cell pattern. Asking for several outputs of the same pattern costs one evaluation.
#[derive(Clone, Copy, Debug, PartialEq, Hash)]
pub enum Cell {
    /// distance to the nearest feature point
    F1,
    /// distance to the second nearest
    F2,
    /// distance to the wall between the two nearest cells, 0 on the wall
    Edge,
    /// random number 0..1, constant in a cell
    Id,
    /// position of the nearest feature point, in the space of the input
    X, Y, Z,
}
/// Shape of [`Op::Wave`]; every one is 0 at phase 0 and has period 1.
#[derive(Clone, Copy, Debug, PartialEq, Hash)]
pub enum Wave {
    /// 0.5 - 0.5 cos(2 pi x)
    Sine,
    /// fract(x)
    Saw,
    /// 1 at phase 0.5, straight between
    Tri,
}
/// How a table blends between two stops.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Interp { Linear, /** smoothstep between stops */ Ease, /** holds the lower stop */ Step }

/// One operation. Arguments are a, b, c in order; the comment gives the exact value.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Op {
    /// -a
    Neg,
    /// |a|
    Abs,
    /// square root, NaN below 0
    Sqrt,
    /// largest whole number <= a
    Floor,
    /// smallest whole number >= a
    Ceil,
    /// nearest whole number, ties to even (as numpy)
    Round,
    /// a - floor(a), 0..1
    Fract,
    /// -1, 0 or 1
    Sign,
    /// e^a, relative error < 3e-7; a is clamped to -87.33..88.37, so never 0 or inf
    Exp,
    /// natural log, relative error < 2e-7 (absolute 1e-7 near 1); 0 gives -inf, below 0 NaN
    Ln,
    /// sine of radians, error < 3e-7; from |a| = 2e7 on, where neighbouring floats are a radian apart, it is sin(0)
    Sin,
    /// cosine of radians, as Sin
    Cos,
    /// a + b
    Add,
    /// a - b
    Sub,
    /// a * b
    Mul,
    /// a / b
    Div,
    /// remainder with the sign of b, as Python's %, never b itself: 0 where rounding would reach it; b = 0 gives NaN
    Mod,
    /// smaller one; b when either is NaN
    Min,
    /// larger one; b when either is NaN
    Max,
    /// a^b, relative error < 3e-7 (1 + |b ln a|). a <= 0 with a whole b is libm's pow, so signs, overflow and -0 are numpy's;
    /// a < 0 with a broken b gives 0; anything^0 = 1; 0 to a negative power is inf.
    /// Constant whole powers up to 16 are multiplied out.
    Pow,
    /// a rounded towards zero
    Trunc,
    /// remainder with the sign of a, as C's fmod; b = 0 gives NaN
    Fmod,
    /// cube root
    Cbrt,
    /// ln(1 + a), accurate near 0; NaN below -1
    Log1p,
    /// e^a - 1, accurate near 0
    Expm1,
    /// hyperbolic sine
    Sinh,
    /// hyperbolic cosine
    Cosh,
    /// angle of the vector (x = b, y = a), -pi..pi, error < 4e-7; 0 for the null vector, NaN when both are infinite
    Atan2,
    /// a < b
    Lt,
    /// a <= b
    Le,
    /// a > b
    Gt,
    /// a >= b; also "step": 1 once a reaches the edge b
    Ge,
    /// a == b
    Eq,
    /// a != b
    Ne,
    /// a * b + c with one rounding
    MulAdd,
    /// b where a != 0, else c
    Select,
    /// 0 at a <= b, 1 at a >= c, 3t^2 - 2t^3 between; b > c runs downhill; b = c is a step; NaN gives 0
    Smoothstep,
    /// periodic 0..1 of the phase a, in cycles
    Wave(Wave),
    /// gradient noise at (a, b, c), -1..1, mean 0, one feature per unit; 0 at whole coordinates
    Noise(Lattice),
    /// octaves of Noise, weighted mean mapped to 0..1 (mean 0.5), as Blender's normalized fBM. Input warp: [`Graph::fbm`]
    Fbm(Fractal),
    /// sharp crests: octaves of (1 - |Noise|)^2, each masked by twice the one above, weighted mean, 0..1
    Ridged(Fractal),
    /// Voronoi cells at (a, b, c)
    Cells(Cells),
    /// white noise: a random number in 0..1 from the exact values (a, b, c); -0 counts as 0
    Hash { seed: u32 },
    /// column `ch` of a table from [`Graph::table`] at position a; flat outside the stops
    Ramp { table: u32, ch: u8 },
    /// column `ch` of row floor(a) of a table from [`Graph::array`]; the row is clamped to the table
    Lookup { table: u32, ch: u8 },
    /// channel `ch` of an image from [`Graph::image`] at (u, v), v up, bilinear; `repeat` tiles, else the border extends
    Image { image: u32, ch: u8, repeat: bool },
}
impl Op {
    /// number of arguments
    pub fn arity(self) -> usize {
        use Op::*;
        match self {
            Neg | Abs | Sqrt | Floor | Ceil | Round | Fract | Sign | Exp | Ln | Sin | Cos | Trunc | Cbrt | Log1p | Expm1 | Sinh | Cosh | Wave(_) | Ramp { .. } | Lookup { .. } => 1,
            Add | Sub | Mul | Div | Mod | Fmod | Min | Max | Pow | Atan2 | Lt | Le | Gt | Ge | Eq | Ne | Image { .. } => 2,
            MulAdd | Select | Smoothstep | Noise(_) | Fbm(_) | Ridged(_) | Cells(_) | Hash { .. } => 3,
        }
    }
    /// ops that one kernel call computes together, and which of its outputs this one is
    fn family(self) -> (Op, u8) {
        match self {
            Op::Cos => (Op::Sin, 1),
            Op::Cells(c) => (Op::Cells(Cells { out: Cell::F1, ..c }), c.out as u8),
            Op::Ramp { table, ch } => (Op::Ramp { table, ch: 0 }, ch),
            Op::Lookup { table, ch } => (Op::Lookup { table, ch: 0 }, ch),
            Op::Image { image, ch, repeat } => (Op::Image { image, ch: 0, repeat }, ch),
            o => (o, 0),
        }
    }
}
impl Eq for Op {} // parameters are cleaned of NaN in Graph::op
impl Hash for Op {
    fn hash<H: Hasher>(&self, h: &mut H) {
        std::mem::discriminant(self).hash(h);
        match *self {
            Op::Wave(w) => w.hash(h),
            Op::Noise(l) => l.hash(h),
            Op::Fbm(f) | Op::Ridged(f) => (f.detail.to_bits(), f.rough.to_bits(), f.at).hash(h),
            Op::Cells(c) => (c.out, c.jitter.to_bits(), c.at).hash(h),
            Op::Hash { seed } => seed.hash(h),
            Op::Ramp { table, ch } | Op::Lookup { table, ch } => (table, ch).hash(h),
            Op::Image { image, ch, repeat } => (image, ch, repeat).hash(h),
            _ => {}
        }
    }
}

/// Pixels an image op reads; u8 stays u8 in memory. `srgb` turns the colour channels (not alpha) into linear light.
#[derive(Clone, Debug)]
pub enum Tex { U8 { img: Image, srgb: bool }, F32(ImageF) }
impl Tex {
    fn size(&self) -> (usize, usize, usize, usize) {
        match self { Tex::U8 { img: i, .. } => (i.w, i.h, i.ch, i.px.len()), Tex::F32(i) => (i.w, i.h, i.ch, i.px.len()) }
    }
}

/// Rows of numbers. Every column is padded to a power of two >= 8 for the gathers.
#[derive(Debug, PartialEq)]
struct Table { rows: usize, ease: bool, pos: Vec<f32>, inv: Vec<f32>, val: Vec<Vec<f32>>, del: Vec<Vec<f32>> }

#[derive(Clone, Debug)]
enum Node { Const(f32), In(In), Op(Op, [Id; 3]) }

/// Hash-consed expression graph: the same expression is stored and computed once, constants fold, unused nodes cost nothing.
/// Terms multiplied by a constant 0 and x - x vanish (as if finite), so a layer with strength 0 is free; x + 0 may keep a -0.
#[derive(Default)]
pub struct Graph { nodes: Vec<Node>, consts: HashMap<u32, Id>, ops: HashMap<(Op, [Id; 3]), Id>, res: Shared }
/// tables and images, shared with the programs
#[derive(Clone, Default)]
struct Shared { tables: Vec<Arc<Table>>, images: Vec<Arc<Tex>> }

impl Graph {
    fn push(&mut self, n: Node) -> Id {
        self.nodes.push(n);
        self.nodes.len() as Id - 1
    }
    /// a constant
    pub fn konst(&mut self, v: f32) -> Id {
        if let Some(&i) = self.consts.get(&v.to_bits()) { return i; }
        let i = self.push(Node::Const(v));
        self.consts.insert(v.to_bits(), i);
        i
    }
    /// three constants
    pub fn konst3(&mut self, v: V3) -> Id3 { [v.x, v.y, v.z].map(|c| self.konst(c)) }
    /// a value the caller supplies per sample
    pub fn input(&mut self, i: In) -> Id {
        match self.nodes.iter().position(|n| matches!(n, Node::In(x) if *x == i)) { Some(k) => k as Id, None => self.push(Node::In(i)) }
    }
    /// the position inputs P(0..2)
    pub fn p(&mut self) -> Id3 { [0, 1, 2].map(|k| self.input(In::P(k))) }
    /// the normal inputs N(0..2)
    pub fn n(&mut self) -> Id3 { [0, 1, 2].map(|k| self.input(In::N(k))) }
    /// the value of a node that folded to a constant
    pub fn as_const(&self, a: Id) -> Option<f32> { match self.nodes[a as usize] { Node::Const(v) => Some(v), _ => None } }

    /// Adds an operation. Panics when the number of arguments is not `op.arity()`, or a table, image, channel or node does not exist.
    pub fn op(&mut self, op: Op, args: &[Id]) -> Id {
        assert!(args.len() == op.arity(), "field: {op:?} takes {} arguments, got {}", op.arity(), args.len());
        assert!(args.iter().all(|&a| (a as usize) < self.nodes.len()), "field: {op:?} got a node of another graph");
        let mut a = [args[0]; 3];
        a[..args.len()].copy_from_slice(args);
        let op = self.clean(op);
        if let Some(i) = self.simplify(op, a) { return i; }
        // add and mul commute exactly, so both orders share a node
        if matches!(op, Op::Add | Op::Mul) { a = [a[0].min(a[1]), a[0].max(a[1]), a[0].min(a[1])]; }
        if let Some(&i) = self.ops.get(&(op, a)) { return i; }
        if let [Some(x), Some(y), Some(z)] = a.map(|i| self.as_const(i)) {
            let v = kern::fold(op, &self.res, [x, y, z]);
            return self.konst(v);
        }
        let i = self.push(Node::Op(op, a));
        self.ops.insert((op, a), i);
        i
    }
    fn clean(&self, op: Op) -> Op {
        let fix = |v: f32, hi: f32| v.max(0.0).min(hi) + 0.0; // NaN and -0 become 0
        match op {
            Op::Fbm(f) => Op::Fbm(Fractal { detail: fix(f.detail, 15.0), rough: fix(f.rough, 1.0), ..f }),
            Op::Ridged(f) => Op::Ridged(Fractal { detail: fix(f.detail, 15.0), rough: fix(f.rough, 1.0), ..f }),
            Op::Cells(c) => Op::Cells(Cells { jitter: fix(c.jitter, 1.0), ..c }),
            Op::Ramp { table, ch } | Op::Lookup { table, ch } => {
                let t = self.res.tables.get(table as usize).unwrap_or_else(|| panic!("field: there is no table {table}"));
                assert!((ch as usize) < t.val.len() && t.del.is_empty() == matches!(op, Op::Lookup { .. }), "field: {op:?} does not fit its table ({} columns); use Ramp with table(), Lookup with array()", t.val.len());
                op
            }
            Op::Image { image, ch, .. } => {
                let t = self.res.images.get(image as usize).unwrap_or_else(|| panic!("field: there is no image {image}"));
                assert!((ch as usize) < t.size().2, "field: image {image} has {} channels, asked for channel {ch}", t.size().2);
                op
            }
            _ => op,
        }
    }
    fn simplify(&mut self, op: Op, a: [Id; 3]) -> Option<Id> {
        let k = a.map(|i| self.as_const(i));
        let is = |i: usize, v: f32| k[i] == Some(v);
        Some(match op {
            Op::Add if is(0, 0.0) => a[1],
            Op::Add | Op::Sub if is(1, 0.0) => a[0],
            Op::Sub if a[0] == a[1] => self.konst(0.0),
            Op::Mul | Op::MulAdd if is(0, 0.0) || is(1, 0.0) => if op == Op::Mul { self.konst(0.0) } else { a[2] },
            Op::Mul if is(0, 1.0) => a[1],
            Op::Mul | Op::Div if is(1, 1.0) => a[0],
            Op::MulAdd if is(0, 1.0) => self.op(Op::Add, &a[1..]),
            Op::MulAdd if is(1, 1.0) => self.op(Op::Add, &[a[0], a[2]]),
            Op::MulAdd if is(2, 0.0) => self.op(Op::Mul, &a[..2]),
            Op::Min | Op::Max if a[0] == a[1] => a[0],
            Op::Select if a[1] == a[2] => a[1],
            Op::Select if k[0].is_some() => if is(0, 0.0) { a[2] } else { a[1] },
            Op::Pow => {
                let e = k[1].filter(|e| e.fract() == 0.0 && e.abs() <= 16.0)?;
                let (mut n, mut sq, mut r) = (e.abs() as u32, a[0], self.konst(1.0));
                while n > 0 {
                    if n & 1 == 1 { r = self.op(Op::Mul, &[r, sq]); }
                    n >>= 1;
                    if n > 0 { sq = self.op(Op::Mul, &[sq, sq]); }
                }
                if e < 0.0 { let one = self.konst(1.0); r = self.op(Op::Div, &[one, r]); }
                r
            }
            _ => return None,
        })
    }

    /// Table for [`Op::Ramp`]: any number of stops (position, one value per column), sorted here; two stops at one position make a hard edge.
    pub fn table(&mut self, stops: &[(f32, Vec<f32>)], how: Interp) -> Res<u32> {
        let mut s: Vec<_> = stops.iter().collect();
        if let Some(i) = s.iter().position(|(p, v)| !p.is_finite() || v.iter().any(|x| !x.is_finite())) { bail!("ramp stop {i} is not a finite number: {:?}", stops[i]) }
        s.sort_by(|a, b| a.0.total_cmp(&b.0));
        let rows: Vec<&[f32]> = s.iter().map(|x| &x.1[..]).collect();
        let val = columns(&rows)?;
        let n = s.len();
        let gap = |i: usize| if i + 1 < n && how != Interp::Step { s[i + 1].0 - s[i].0 } else { 0.0 };
        let inv = (0..n).map(|i| if gap(i) > 0.0 { (1.0 / gap(i)).min(f32::MAX) } else { 0.0 });
        let del = val.iter().map(|v| pad((0..n).map(|i| if gap(i) > 0.0 { v[i + 1] - v[i] } else { 0.0 }), 0.0)).collect();
        Ok(self.add_table(Table { rows: n, ease: how == Interp::Ease, pos: pad(s.iter().map(|x| x.0), f32::INFINITY), inv: pad(inv, 0.0), val, del }))
    }
    /// Table for [`Op::Lookup`]: rows of equal length, any number of them.
    pub fn array(&mut self, rows: &[&[f32]]) -> Res<u32> {
        let val = columns(rows)?;
        Ok(self.add_table(Table { rows: rows.len(), ease: false, pos: vec![], inv: vec![], val, del: vec![] }))
    }
    fn add_table(&mut self, t: Table) -> u32 {
        let i = self.res.tables.iter().position(|x| **x == t);
        i.unwrap_or_else(|| { self.res.tables.push(Arc::new(t)); self.res.tables.len() - 1 }) as u32
    }
    /// Image for [`Op::Image`]; adding the same Arc again gives the same number.
    pub fn image(&mut self, t: &Arc<Tex>) -> Res<u32> {
        let (w, h, ch, len) = t.size();
        if w == 0 || h == 0 || ch == 0 || ch > 255 || w.max(h) > 1 << 20 || Some(len) != w.checked_mul(h).and_then(|x| x.checked_mul(ch)) { bail!("image is {w}x{h} with {ch} channels but holds {len} values; it must hold w*h*channels, and not be empty") }
        let i = self.res.images.iter().position(|x| Arc::ptr_eq(x, t));
        Ok(i.unwrap_or_else(|| { self.res.images.push(t.clone()); self.res.images.len() - 1 }) as u32)
    }

    /// The expression `f` with every use of node `from` replaced by `to`.
    pub fn replace(&mut self, f: Id, from: Id, to: Id) -> Id {
        let mut new: Vec<Id> = (0..=f).collect();
        let mut hit = vec![false; f as usize + 1];
        if from <= f { hit[from as usize] = true; new[from as usize] = to; }
        let live = self.live(&[f]);
        for i in from as usize + 1..=f as usize {
            let Node::Op(op, a) = self.nodes[i] else { continue };
            if live[i] && a.iter().any(|&x| hit[x as usize]) {
                hit[i] = true;
                new[i] = self.op(op, &a.map(|x| new[x as usize])[..op.arity()]);
            }
        }
        new[f as usize]
    }
    /// Gradient of a scalar with respect to P by forward differences of step `h` (metres; 1e-3 suits metre-sized assets).
    /// Compile it together with `f`: whatever does not depend on P, or not on that axis, is shared. Attr, N and Ao inputs count as constant.
    pub fn grad(&mut self, f: Id, h: f32) -> Id3 {
        let (step, inv) = (self.konst(h), self.konst(1.0 / h));
        self.p().map(|p| {
            let q = self.op(Op::Add, &[p, step]);
            let g = self.replace(f, p, q);
            let d = self.op(Op::Sub, &[g, f]);
            self.op(Op::Mul, &[d, inv])
        })
    }
    /// which nodes the outputs need
    fn live(&self, outs: &[Id]) -> Vec<bool> {
        let mut live = vec![false; self.nodes.len()];
        for &o in outs { live[o as usize] = true; }
        for i in (0..live.len()).rev() {
            if let (true, Node::Op(_, a)) = (live[i], &self.nodes[i]) { for &x in a { live[x as usize] = true; } }
        }
        live
    }
}
fn pad(v: impl Iterator<Item = f32>, fill: f32) -> Vec<f32> {
    let mut v: Vec<f32> = v.collect();
    v.resize(v.len().next_power_of_two().max(8), fill);
    v
}
fn columns(rows: &[&[f32]]) -> Res<Vec<Vec<f32>>> {
    let Some(w) = rows.first().map(|r| r.len()) else { bail!("a ramp or array needs at least one row") };
    if w == 0 || w > 255 || rows.len() > 1 << 24 { bail!("a ramp or array takes 1..255 columns and up to 2^24 rows, got {w} x {}", rows.len()) }
    if let Some(i) = rows.iter().position(|r| r.len() != w) { bail!("row {i} has {} values, row 0 has {w}; all must have the same number", rows[i].len()) }
    Ok((0..w).map(|c| pad(rows.iter().map(|r| r[c]), 0.0)).collect())
}
