//! Functions of position as script values: every operation adds nodes to the one graph of the Vm, nothing is computed until a baker,
//! `solid` or `field.at` runs it. Script input is checked here, because `Graph` panics on misuse.
use crate::table::{api, bound, method, Entry};
use crate::{raise, state};
use ::field::{Cell, Cells, Fractal, Graph, Id, Id3, In, Interp, Lattice, Op as F, Program, Tex, Wave};
use base::{image::srgb_to_linear, Image, ImageF};
use nd::Array;
use script::{Args, Host, Op, Res, UnOp, Value, Vm};
use std::sync::Arc;

/// One to three numbers for every point.
#[derive(Clone)]
pub(crate) struct Field(pub Vec<Id>);

pub(crate) const API: &[Entry] = api! {
    "P", "position of the surface point in metres, vec3 (.x .y .z, slices, swizzles like .xy)" => raw |vm, _a| { let i = with(vm, |g| g.p()); out3(i) };
    "N", "surface normal, vec3" => raw |vm, _a| { let i = with(vm, |g| g.n()); out3(i) };
    "UV", "texture coordinates, vec2, v up" => raw |vm, _a| { let i = with(vm, |g| [0, 1].map(|c| g.input(In::Uv(c)))); out(i.to_vec()) };
    "attr(name, size=1)", "mesh attribute m['name'] with 1 to 3 components" => f |vm, [n, s]| {
        let (n, s) = (n.text("name")?.to_string(), s.int("size")?);
        if !(1..=3).contains(&s) { raise!("ValueError", "size must be 1, 2 or 3, got {s}"); }
        let i = with(vm, |g| (0..s as u8).map(|c| g.input(In::Attr(n.clone(), c))).collect()); out(i) };
    "vec(x, y, z=None)", "vec2 or vec3 from numbers and fields" => f |vm, [x, y, z]| { let mut v = vec![scalar(vm, &x, "x")?, scalar(vm, &y, "y")?]; if !z.is_none() { v.push(scalar(vm, &z, "z")?); } out(v) };
    "length(v)", "length of a vector field" => f |vm, [v]| { let v = lift(vm, &v, "v")?; let i = with(vm, |g| length(g, &v.0)); out(vec![i]) };
    "noise(p, seed=0, period=None)", "smooth noise -1..1, one bump per unit of p; period = repeat after so many units" => f |vm, [p, s, per]| { let (p, at) = (point(vm, &p)?, lattice(vm, &s, &per)?); one(vm, F::Noise(at), p) };
    "fbm(p, detail=2, rough=0.5, warp=0, seed=0, period=None)", "layered noise 0..1 (mean 0.5): detail+1 octaves, each rough times weaker; warp bends the input" => f |vm, [p, d, r, w, s, per]| {
        let (p, f, w) = (point(vm, &p)?, fractal(vm, &d, &r, &s, &per)?, scalar(vm, &w, "warp")?);
        let i = with(vm, |g| g.fbm(p, f, w)); out(vec![i]) };
    "ridged(p, detail=2, rough=0.5, seed=0, period=None)", "layered noise 0..1 with sharp crests: rock, bark, veins" => f |vm, [p, d, r, s, per]| { let (p, f) = (point(vm, &p)?, fractal(vm, &d, &r, &s, &per)?); one(vm, F::Ridged(f), p) };
    "cells(p, out='f1', jitter=1, seed=0, period=None)", "Voronoi cells of unit size: out = f1 (distance), f2, edge (distance to the wall), id (random 0..1), pos (vec3)" => f |vm, [p, o, j, s, per]| {
        let (p, at, jitter) = (point(vm, &p)?, lattice(vm, &s, &per)?, fin(&j, "jitter")?);
        let outs: &[Cell] = match o.text("out")? { "f1" => &[Cell::F1], "f2" => &[Cell::F2], "edge" => &[Cell::Edge], "id" => &[Cell::Id], "pos" => &[Cell::X, Cell::Y, Cell::Z], x => raise!("ValueError", "out must be f1, f2, edge, id or pos, got '{x}'") };
        let i = with(vm, |g| outs.iter().map(|&out| g.op(F::Cells(Cells { out, jitter, at }), &p)).collect()); out(i) };
    "white(p, seed=0)", "random 0..1 from the exact value of p, unrelated between points" => f |vm, [p, s]| { let (p, seed) = (point(vm, &p)?, s.int("seed")? as u32); one(vm, F::Hash { seed }, p) };
    "wave(x, kind='sine')", "periodic 0..1 of x in cycles: sine, saw or tri" => f |vm, [x, k]| {
        let w = match k.text("kind")? { "sine" => Wave::Sine, "saw" => Wave::Saw, "tri" => Wave::Tri, o => raise!("ValueError", "kind must be sine, saw or tri, got '{o}'") };
        let x = lift(vm, &x, "x")?; let r = with(vm, |g| un(g, F::Wave(w), &x)); out(r) };
    "ramp(x, stops, how='linear')", "value or colour by x from [(x0, v0), (x1, v1), ..]; how = linear, ease or step" => f |vm, [x, st, how]| {
        let how = match how.text("how")? { "linear" => Interp::Linear, "ease" => Interp::Ease, "step" => Interp::Step, o => raise!("ValueError", "how must be linear, ease or step, got '{o}'") };
        let mut stops = vec![];
        for s in vm.collect(&st)? {
            let p = vm.collect(&s)?;
            let [at, v] = &p[..] else { let s = vm.repr(&s)?; raise!("ValueError", "each stop is (position, value), got {s}") };
            stops.push((fin(at, "stop position")?, numbers(vm, v, "stop value")?));
        }
        let x = scalar(vm, &x, "x")?;
        table(vm, x, &stops, how) };
    "mix(a, b, t)", "a where t is 0, b where t is 1, straight between" => f |vm, [a, b, t]| {
        let (a, b, t) = (lift(vm, &a, "a")?, lift(vm, &b, "b")?, lift(vm, &t, "t")?);
        let n = width(&[&a, &b, &t])?;
        let i = with(vm, |g| (0..n).map(|c| g.mix(a.c(c), b.c(c), t.c(c))).collect()); out(i) };
    "smoothstep(lo, hi, x)", "0 below lo, 1 above hi, smooth between; lo > hi runs downhill" => f |vm, [a, b, x]| {
        let (a, b, x) = (lift(vm, &a, "lo")?, lift(vm, &b, "hi")?, lift(vm, &x, "x")?);
        let n = width(&[&a, &b, &x])?;
        let i = with(vm, |g| (0..n).map(|c| g.op(F::Smoothstep, &[x.c(c), a.c(c), b.c(c)])).collect()); out(i) };
    "hex(code)", "'#rrggbb' or '#rgb' as a linear colour (array of 3)" => f |_vm, [c]| { let c = hex(c.text("code")?)?; Ok(np::array_value(Array::vec1(c.map(f64::from).to_vec()))) };
    "hsv(h, s=1, v=1)", "linear colour from hue (0..1 around the circle), saturation and value" => f |vm, [h, s, v]| {
        let i = [scalar(vm, &h, "h")?, scalar(vm, &s, "s")?, scalar(vm, &v, "v")?]; let r = with(vm, |g| g.rgb(i)); out3(r) };
    "to_hsv(colour)", "hue, saturation and value of a colour, vec3" => f |vm, [c]| { let i = vec3(vm, &c, "colour")?; let r = with(vm, |g| g.hsv(i)); out3(r) };
    "image(src, uv=None, tiled=True, linear=False, alpha=False)", "pixels of a file or array (h x w or h x w x c, row 0 on top) at uv (default k.UV); linear = no sRGB decoding; alpha = only that channel" => f |vm, [src, uv, tiled, linear, alpha]| {
        let uv = if uv.is_none() { with(vm, |g| [0, 1].map(|c| g.input(In::Uv(c))).to_vec()) } else { lift(vm, &uv, "uv")?.0 };
        if uv.len() < 2 { raise!("ValueError", "uv needs 2 components, got a single number; use k.vec(u, v)"); }
        let srgb = !vm.truth(&linear)?;
        let tex = texture(vm, &src, srgb)?;
        let ch = match &*tex { Tex::U8 { img, .. } => img.ch, Tex::F32(i) => i.ch } as u8;
        let chans = if vm.truth(&alpha)? { if ch != 2 && ch != 4 { raise!("ValueError", "the image has {ch} channels and no alpha"); } ch - 1..ch } else { 0..if ch < 3 { 1 } else { 3 } };
        let repeat = vm.truth(&tiled)?;
        let r = with(vm, |g| g.image(&tex).map(|image| chans.map(|ch| g.op(F::Image { image, ch, repeat }, &uv[..2])).collect()))?; out(r) };
    "ao(radius=0.1, inside=False, local=False)", "openness 0..1 within radius metres; inside looks into the solid (low near sharp edges); local: only the connected piece a point is on occludes (not the whole object, as Blender's 'only local' does)" => f |vm, [r, i, l]| {
        let (r, i, l) = (radius(&r)?, vm.truth(&i)?, vm.truth(&l)?); let n = with(vm, |g| ao(g, r, i, l)); out(vec![n]) };
    "curvature(radius=0.02)", "0.5 on flat areas, towards 1 on edges, towards 0 in creases" => f |vm, [r]| {
        let r = radius(&r)?;
        let n = with(vm, |g| { let (o, i, half) = (ao(g, r, false, true), ao(g, r, true, true), g.konst(0.5)); let d = g.sub(o, i); let d = g.mul(d, half); g.add(d, half) }); out(vec![n]) };
    "height(lo=0, hi=1)", "0 at z = lo, 1 at z = hi, straight between and clamped: dirt at the foot, dust on top" => f |vm, [lo, hi]| {
        let (lo, hi) = (fin(&lo, "lo")?, fin(&hi, "hi")?);
        if lo == hi { raise!("ValueError", "lo and hi are both {lo}"); }
        let n = with(vm, |g| { let z = g.p()[2]; let (l, k) = (g.konst(lo), g.konst(1.0 / (hi - lo))); let d = g.sub(z, l); let d = g.mul(d, k); g.clamp(d, 0.0, 1.0) }); out(vec![n]) };
};
pub(crate) const METHODS: &[Entry] = api! {
    "at(points, **attrs)", "values at points (n x 3) as an array; N=, UV= or an attribute name give the other inputs, one row per point" => raw |vm, a| at(vm, a);
};
/// numpy functions offered as k.* too; `numpy` below is what they do to fields
pub(crate) const NUMPY: [&str; 38] = ["abs", "sign", "square", "sqrt", "floor", "ceil", "round", "exp", "log", "sin", "cos", "tan", "arcsin", "arccos", "arctan", "arctan2", "fmod", "sinh", "cosh", "tanh", "log1p", "expm1", "cbrt", "trunc", "radians", "degrees", "hypot", "power", "mod", "minimum", "maximum", "clip",
    "where", "interp", "dot", "cross", "stack", "pi"];

fn with<T>(vm: &Vm, f: impl FnOnce(&mut Graph) -> T) -> T { f(&mut state(vm).graph.borrow_mut()) }
fn out(ids: Vec<Id>) -> Res<Value> { Ok(Value::host(Field(ids))) }
fn out3(ids: Id3) -> Res<Value> { out(ids.to_vec()) }
fn one(vm: &Vm, op: F, args: Id3) -> Res<Value> { out(vec![with(vm, |g| g.op(op, &args))]) }
fn ao(g: &mut Graph, radius: f32, inside: bool, local: bool) -> Id { g.input(In::Ao { radius, inside, local }) }

impl Field {
    /// component c; a scalar has the same value in all of them
    pub fn c(&self, c: usize) -> Id { self.0[if self.0.len() == 1 { 0 } else { c }] }
}
fn width(f: &[&Field]) -> Res<usize> {
    let n = f.iter().map(|f| f.0.len()).max().unwrap_or(1);
    if let Some(b) = f.iter().find(|f| f.0.len() != 1 && f.0.len() != n) { raise!("ValueError", "cannot combine a vec{} with a vec{n}; take components with .xy or build one with k.vec", b.0.len()); }
    Ok(n)
}
/// a finite number as f32
pub(crate) fn fin(v: &Value, what: &str) -> Res<f32> { let x = v.num(what)? as f32; if x.is_finite() { Ok(x) } else { raise!("ValueError", "{what} must be finite, got {x}") } }
/// a finite number above 0
pub(crate) fn above0(v: &Value, what: &str) -> Res<f32> { let x = fin(v, what)?; if x > 0.0 { Ok(x) } else { raise!("ValueError", "{what} must be above 0, got {x}") } }
fn radius(v: &Value) -> Res<f32> { above0(v, "radius") }

/// Up to three plain numbers, or a colour code.
pub(crate) fn numbers(vm: &mut Vm, v: &Value, what: &str) -> Res<Vec<f32>> {
    if let Some(s) = v.as_str() { return Ok(hex(s)?.to_vec()); }
    if v.as_host::<Field>().is_some() { raise!("TypeError", "{what} must be plain numbers, not a field"); }
    let a = np::to_array(vm, v)?;
    if a.size() == 0 || a.size() > 3 || a.ndim() > 1 { raise!("ValueError", "{what} must be 1 to 3 numbers, got an array of shape {:?}", a.shape()); }
    Ok(a.to_vec::<f32>())
}
/// Anything that can stand in a field expression: fields, numbers, up to three of them in a list or array.
pub(crate) fn lift(vm: &mut Vm, v: &Value, what: &str) -> Res<Field> {
    if let Some(f) = v.as_host::<Field>() { return Ok(f.clone()); }
    if v.as_f64().is_some() { let x = fin(v, what)?; return Ok(Field(vec![with(vm, |g| g.konst(x))])); }
    if let Value::List(_) | Value::Tuple(_) = v {
        let items = vm.collect(v)?;
        if items.iter().any(|i| i.as_host::<Field>().is_some()) {
            if items.len() > 3 { raise!("ValueError", "{what}: a field has 1 to 3 components, got {}", items.len()); }
            return Ok(Field(items.iter().map(|i| scalar(vm, i, what)).collect::<Res<_>>()?));
        }
    } else if v.as_host::<np::Nd>().is_none() && v.as_host::<np::Num>().is_none() { raise!("TypeError", "{what} must be a field, a number or up to 3 of them, not {}", v.type_name()) }
    let a = np::to_array(vm, v)?;
    if a.size() == 0 || a.size() > 3 || a.ndim() > 1 { raise!("ValueError", "{what}: an array of shape {:?} cannot go into a field, which takes numbers or up to 3 components; field.at(points) turns a field into an array", a.shape()); }
    let a = a.to_vec::<f32>();
    if a.iter().any(|x| !x.is_finite()) { raise!("ValueError", "{what} must be finite, got {a:?}"); }
    Ok(Field(with(vm, |g| a.iter().map(|&x| g.konst(x)).collect())))
}
pub(crate) fn scalar(vm: &mut Vm, v: &Value, what: &str) -> Res<Id> { let f = lift(vm, v, what)?; if f.0.len() == 1 { Ok(f.0[0]) } else { raise!("ValueError", "{what} must be a single value, got a vec{}; take one component, like .x", f.0.len()) } }
/// a colour or point; one number counts for all three
pub(crate) fn vec3(vm: &mut Vm, v: &Value, what: &str) -> Res<Id3> { let f = lift(vm, v, what)?; if f.0.len() == 2 { raise!("ValueError", "{what} needs 3 components, got a vec2") } Ok([0, 1, 2].map(|c| f.c(c))) }
/// the place where a pattern is looked up: missing components are 0
fn point(vm: &mut Vm, v: &Value) -> Res<Id3> { let f = lift(vm, v, "p")?; Ok(with(vm, |g| [0, 1, 2].map(|c| f.0.get(c).copied().unwrap_or_else(|| g.konst(0.0))))) }
fn lattice(vm: &mut Vm, seed: &Value, period: &Value) -> Res<Lattice> {
    let seed = seed.int("seed")? as u32;
    let p = if period.is_none() { vec![0.0] } else { numbers(vm, period, "period")? };
    if p.iter().any(|x| !(0.0..=65535.0).contains(x) || x.fract() != 0.0) { raise!("ValueError", "period must be whole numbers from 0 (never) to 65535, got {p:?}"); }
    Ok(Lattice { seed, period: [0, 1, 2].map(|c| if p.len() == 1 { p[0] } else { p.get(c).copied().unwrap_or(0.0) } as u16) })
}
fn fractal(vm: &mut Vm, d: &Value, r: &Value, s: &Value, p: &Value) -> Res<Fractal> { Ok(Fractal { detail: fin(d, "detail")?, rough: fin(r, "rough")?, at: lattice(vm, s, p)? }) }
fn hex(s: &str) -> Res<[f32; 3]> {
    let d: Vec<u32> = s.strip_prefix('#').unwrap_or(s).chars().map_while(|c| c.to_digit(16)).collect();
    if d.len() != s.trim_start_matches('#').chars().count() || !matches!(d.len(), 3 | 6) { raise!("ValueError", "'{s}' is not a colour; write '#rrggbb' or '#rgb'"); }
    Ok([0, 1, 2].map(|c| srgb_to_linear(if d.len() == 3 { d[c] * 17 } else { d[c * 2] * 16 + d[c * 2 + 1] } as f32 / 255.0)))
}
fn table(vm: &mut Vm, x: Id, stops: &[(f32, Vec<f32>)], how: Interp) -> Res<Value> {
    let n = stops.iter().map(|s| s.1.len()).max().unwrap_or(0);
    if stops.iter().any(|s| s.1.len() != n) { raise!("ValueError", "all stops need the same number of components"); }
    let i = with(vm, |g| g.table(stops, how).map(|table| (0..n as u8).map(|ch| g.op(F::Ramp { table, ch }, &[x])).collect()))?;
    out(i)
}
/// a file of the project or an array
pub(crate) fn texture(vm: &mut Vm, src: &Value, srgb: bool) -> Res<Arc<Tex>> {
    if let Some(p) = src.as_str() {
        let s = state(vm);
        let key = (s.find(p), srgb);
        if let Some(t) = s.tex.borrow().get(&key) { return Ok(t.clone()); }
        let t = Arc::new(Tex::U8 { img: crate::image::read(&s, p)?, srgb });
        s.tex.borrow_mut().insert(key, t.clone());
        return Ok(t);
    }
    if src.as_host::<np::Nd>().is_none() { raise!("TypeError", "the image must be a path or an array, not {}", src.type_name()); }
    let a = np::to_array(vm, src)?;
    let (h, w, ch) = match *a.shape() { [h, w] => (h, w, 1), [h, w, c @ 1..=4] => (h, w, c), _ => raise!("ValueError", "an image array is h x w or h x w x 1..4, got shape {:?}", a.shape()) };
    if h == 0 || w == 0 { raise!("ValueError", "the image array is empty: shape {:?}", a.shape()); }
    Ok(Arc::new(if a.dtype() == nd::DType::U8 { Tex::U8 { img: Image { w, h, ch, px: a.to_vec() }, srgb } } else { Tex::F32(ImageF { w, h, ch, px: a.to_vec() }) }))
}

// ---- arithmetic ----
fn un(g: &mut Graph, op: F, a: &Field) -> Vec<Id> { a.0.iter().map(|&a| g.op(op, &[a])).collect() }
fn bin(vm: &Vm, op: F, a: &Field, b: &Field) -> Res<Field> { let n = width(&[a, b])?; Ok(Field(with(vm, |g| (0..n).map(|c| g.op(op, &[a.c(c), b.c(c)])).collect()))) }
fn length(g: &mut Graph, v: &[Id]) -> Id { match *v { [a] => g.op(F::Abs, &[a]), [a, b] => g.len2(a, b), _ => g.len3([v[0], v[1], v[2]]) } }
fn sum(g: &mut Graph, v: &[Id]) -> Id { v[1..].iter().fold(v[0], |s, &x| g.add(s, x)) }
fn not0(g: &mut Graph, a: Id) -> Id { let z = g.konst(0.0); g.op(F::Ne, &[a, z]) }
fn arith(vm: &mut Vm, op: Op, a: &Field, b: &Field) -> Res<Field> {
    let f = match op {
        Op::Add => F::Add, Op::Sub => F::Sub, Op::Mul => F::Mul, Op::Div => F::Div, Op::Mod => F::Mod, Op::Pow => F::Pow,
        Op::Eq => F::Eq, Op::Ne => F::Ne, Op::Lt => F::Lt, Op::Le => F::Le, Op::Gt => F::Gt, Op::Ge => F::Ge,
        // numpy's // goes through the remainder: floor(a / b) alone gives .5 // .1 = 5 where it is 4
        Op::FloorDiv => {
            let (q, m) = (bin(vm, F::Div, a, b)?, bin(vm, F::Mod, a, b)?);
            let r = bin(vm, F::Sub, a, &m)?;
            let r = bin(vm, F::Div, &r, b)?;
            return Ok(Field(with(vm, |g| r.0.iter().enumerate().map(|(c, &r)| { let n = g.op(F::Round, &[r]); g.op(F::Select, &[b.c(c), n, q.c(c)]) }).collect())));
        }
        // masks: anything but 0 is true
        Op::And | Op::Or | Op::Xor => {
            let (a, b) = with(vm, |g| (Field(a.0.iter().map(|&x| not0(g, x)).collect()), Field(b.0.iter().map(|&x| not0(g, x)).collect())));
            return bin(vm, match op { Op::And => F::Min, Op::Or => F::Max, _ => F::Ne }, &a, &b);
        }
        _ => raise!("TypeError", "fields do not support {}", op.sign()),
    };
    bin(vm, f, a, b)
}
/// field @ matrix (rows are points) or matrix @ field
fn matmul(vm: &mut Vm, f: &Field, m: &Value, swapped: bool) -> Res<Value> {
    if let Some(o) = m.as_host::<Field>() { return dot(vm, f, o); }
    let a = np::to_array(vm, m)?;
    let n = f.0.len();
    let k: Vec<f32> = a.to_vec();
    match *a.shape() {
        [r, c] if (if swapped { c } else { r }) == n && (if swapped { r } else { c }) <= 3 && r > 0 && c > 0 => {
            let i = with(vm, |g| (0..if swapped { r } else { c }).map(|o| { let t: Vec<Id> = (0..n).map(|i| { let w = g.konst(if swapped { k[o * c + i] } else { k[i * c + o] }); g.mul(f.0[i], w) }).collect(); sum(g, &t) }).collect());
            out(i)
        }
        [l] if l == n => { let b = lift(vm, m, "right side")?; dot(vm, f, &b) }
        _ => raise!("ValueError", "@ between a vec{n} and an array of shape {:?}: the sizes do not match", a.shape()),
    }
}
fn dot(vm: &Vm, a: &Field, b: &Field) -> Res<Value> { let t = bin(vm, F::Mul, a, b)?; out(vec![with(vm, |g| sum(g, &t.0))]) }

/// What numpy's functions do to fields. A vector counts as the last axis, so sums, norms and stacks work over its components.
fn numpy(vm: &mut Vm, name: &str, a: Args) -> Res<Value> {
    let arg = |i: usize| a.pos.get(i).cloned().ok_or_else(|| script::Exc::new("TypeError", format!("np.{name}() on fields needs {} arguments, got {}", i + 1, a.pos.len())));
    let two = match name {
        "add" => Some(Op::Add), "subtract" => Some(Op::Sub), "multiply" => Some(Op::Mul), "divide" | "true_divide" => Some(Op::Div), "floor_divide" => Some(Op::FloorDiv), "mod" | "remainder" => Some(Op::Mod), "power" | "float_power" => Some(Op::Pow),
        "less" => Some(Op::Lt), "less_equal" => Some(Op::Le), "greater" => Some(Op::Gt), "greater_equal" => Some(Op::Ge), "equal" => Some(Op::Eq), "not_equal" => Some(Op::Ne), "logical_and" => Some(Op::And), "logical_or" => Some(Op::Or), "logical_xor" => Some(Op::Xor), _ => None,
    };
    if let Some(op) = two { let (x, y) = (lift(vm, &arg(0)?, "first argument")?, lift(vm, &arg(1)?, "second argument")?); let r = arith(vm, op, &x, &y)?; return out(r.0); }
    if let "minimum" | "fmin" | "maximum" | "fmax" | "hypot" | "arctan2" | "fmod" = name {
        let (x, y) = (lift(vm, &arg(0)?, "first argument")?, lift(vm, &arg(1)?, "second argument")?);
        if name == "hypot" { let n = width(&[&x, &y])?; let i = with(vm, |g| (0..n).map(|c| g.len2(x.c(c), y.c(c))).collect()); return out(i); }
        return out(bin(vm, match name { "minimum" | "fmin" => F::Min, "arctan2" => F::Atan2, "fmod" => F::Fmod, _ => F::Max }, &x, &y)?.0);
    }
    match name {
        "where" => {
            let (c, x, y) = (lift(vm, &arg(0)?, "condition")?, lift(vm, &arg(1)?, "second argument")?, lift(vm, &arg(2)?, "third argument")?);
            let n = width(&[&c, &x, &y])?;
            let i = with(vm, |g| (0..n).map(|k| g.op(F::Select, &[c.c(k), x.c(k), y.c(k)])).collect()); return out(i);
        }
        "clip" => {
            let [x, lo, hi] = a.bind("clip(a, a_min=None, a_max=None)")?;
            let mut x = lift(vm, &x, "a")?;
            if !lo.is_none() { let l = lift(vm, &lo, "a_min")?; x = bin(vm, F::Max, &x, &l)?; }
            if !hi.is_none() { let h = lift(vm, &hi, "a_max")?; x = bin(vm, F::Min, &x, &h)?; }
            return out(x.0);
        }
        "interp" => {
            let (x, xp, fp) = (scalar(vm, &arg(0)?, "x")?, np::to_array(vm, &arg(1)?)?.to_vec::<f32>(), np::to_array(vm, &arg(2)?)?.to_vec::<f32>());
            if xp.len() != fp.len() { raise!("ValueError", "np.interp: {} positions but {} values", xp.len(), fp.len()); }
            return table(vm, x, &xp.iter().zip(&fp).map(|(&x, &f)| (x, vec![f])).collect::<Vec<_>>(), Interp::Linear);
        }
        "dot" | "vdot" | "inner" => { let (x, y) = (lift(vm, &arg(0)?, "first argument"), arg(1)?); return match x { Ok(x) => matmul(vm, &x, &y, false), Err(_) => { let y = lift(vm, &y, "second argument")?; matmul(vm, &y, &arg(0)?, true) } }; }
        "cross" => {
            let (x, y) = (vec3(vm, &arg(0)?, "first argument")?, vec3(vm, &arg(1)?, "second argument")?);
            let r = with(vm, |g| [(1, 2), (2, 0), (0, 1)].map(|(i, j)| { let (p, q) = (g.mul(x[i], y[j]), g.mul(x[j], y[i])); g.sub(p, q) })); return out3(r);
        }
        "stack" | "array" | "asarray" | "c_" | "column_stack" | "hstack" | "concatenate" | "float32" | "float64" | "float" => {
            let x = if name == "c_" { Value::list(a.pos.clone()) } else { arg(0)? };
            if let Value::List(_) | Value::Tuple(_) = x {
                let mut ids = vec![];
                for v in vm.collect(&x)? { ids.extend(lift(vm, &v, "component")?.0); }
                if ids.len() > 3 { raise!("ValueError", "np.{name}: a field has at most 3 components, got {}", ids.len()); }
                return out(ids);
            }
            return Ok(x);
        }
        "maximum.reduce" | "minimum.reduce" | "add.reduce" | "multiply.reduce" => {
            let l = arg(0)?;
            let v = vm.collect(&l)?.iter().map(|v| lift(vm, v, "item")).collect::<Res<Vec<_>>>()?;
            let op = match &name[..3] { "max" => F::Max, "min" => F::Min, "add" => F::Add, _ => F::Mul };
            let mut it = v.into_iter();
            let mut r = it.next().expect("holds the field that brought us here");
            for x in it { r = bin(vm, op, &r, &x)?; }
            return out(r.0);
        }
        _ => {}
    }
    let x = lift(vm, &arg(0)?, "argument")?;
    let i = with(vm, |g| {
        let direct = match name { "abs" | "absolute" | "fabs" => F::Abs, "negative" => F::Neg, "sqrt" => F::Sqrt, "floor" => F::Floor, "ceil" => F::Ceil, "round" | "rint" | "around" => F::Round, "sign" => F::Sign, "exp" => F::Exp, "log" => F::Ln, "sin" => F::Sin, "cos" => F::Cos,
            "sinh" => F::Sinh, "cosh" => F::Cosh, "log1p" => F::Log1p, "expm1" => F::Expm1, "cbrt" => F::Cbrt, "trunc" | "fix" => F::Trunc, _ => F::Add };
        if direct != F::Add { return Some(un(g, direct, &x)); }
        let all = match name { "norm" => Some(length(g, &x.0)), "sum" => Some(sum(g, &x.0)), "mean" => { let s = sum(g, &x.0); let k = g.konst(1.0 / x.0.len() as f32); Some(g.mul(s, k)) }
            "max" | "amax" => Some(x.0[1..].iter().fold(x.0[0], |m, &v| g.max(m, v))), "min" | "amin" => Some(x.0[1..].iter().fold(x.0[0], |m, &v| g.min(m, v))), _ => None };
        if let Some(i) = all { return Some(vec![i]); }
        x.0.iter().map(|&v| {
            let k = |g: &mut Graph, v: Id, f: f32| { let f = g.konst(f); g.mul(v, f) };
            let one = g.konst(1.0);
            Some(match name {
                "positive" => v, "square" => g.mul(v, v), "reciprocal" => g.op(F::Div, &[one, v]), "zeros_like" => g.konst(0.0), "ones_like" => one,
                "logical_not" => { let z = g.konst(0.0); g.op(F::Eq, &[v, z]) }
                "log2" => { let l = g.op(F::Ln, &[v]); k(g, l, std::f32::consts::LOG2_E) } "log10" => { let l = g.op(F::Ln, &[v]); k(g, l, std::f32::consts::LOG10_E) }
                "exp2" => { let e = k(g, v, std::f32::consts::LN_2); g.op(F::Exp, &[e]) }
                "radians" | "deg2rad" => k(g, v, std::f32::consts::PI / 180.0), "degrees" | "rad2deg" => k(g, v, 180.0 / std::f32::consts::PI),
                "tan" => { let (s, c) = (g.op(F::Sin, &[v]), g.op(F::Cos, &[v])); g.op(F::Div, &[s, c]) }
                "arctan" => g.op(F::Atan2, &[v, one]),
                "arcsin" | "arccos" => { let q = g.mul(v, v); let q = g.sub(one, q); let q = g.op(F::Sqrt, &[q]); if name == "arcsin" { g.op(F::Atan2, &[v, q]) } else { g.op(F::Atan2, &[q, v]) } }
                "tanh" => {
                    let m = g.op(F::Neg, &[v]);
                    let (p, m) = (g.op(F::Exp, &[v]), g.op(F::Exp, &[m]));
                    let (s, c) = (g.sub(p, m), g.add(p, m));
                    g.op(F::Div, &[s, c])
                }
                _ => return None,
            })
        }).collect()
    });
    match i { Some(i) => out(i), None => raise!("TypeError", "np.{name} does not work on fields, which have no values until they are baked; use field.at(points) to get an array") }
}

impl Host for Field {
    fn type_name(&self) -> &str { "Field" }
    fn repr(&self) -> String { if self.0.len() == 1 { "<field>".into() } else { format!("<field vec{}>", self.0.len()) } }
    fn getattr(&self, me: &Value, _vm: &mut Vm, name: &str) -> Res<Value> {
        let part = |set: &str| name.chars().map(|c| set.find(c)).collect::<Option<Vec<_>>>();
        if let (1..=3, Some(p)) = (name.len(), part("xyz").or_else(|| part("rgb"))) {
            if let Some(c) = p.iter().find(|c| **c >= self.0.len()) { raise!("AttributeError", ".{name}: a {} has no component {}", if self.0.len() == 1 { "single value".into() } else { format!("vec{}", self.0.len()) }, ["x", "y", "z"][*c]); }
            return out(p.iter().map(|&c| self.0[c]).collect());
        }
        if let "__np__" | "__abs__" = name { let (me, n) = (me.clone(), name.to_string()); return Ok(Value::native(name, move |vm, a| vm.method(&me, &n, a))); }
        bound(METHODS, me, name).ok_or_else(|| self.no_attr(name))
    }
    fn method(&self, me: &Value, vm: &mut Vm, name: &str, mut a: Args) -> Res<Value> {
        if name == "__np__" { let n = a.pos.remove(0); return numpy(vm, n.text("name")?, a); }
        if name == "__abs__" { let i = with(vm, |g| un(g, F::Abs, self)); return out(i); }
        method(METHODS, me, vm, name, a).unwrap_or_else(|| Err(self.no_attr(name)))
    }
    fn index(&self, _me: &Value, vm: &mut Vm, key: &Value) -> Res<Value> {
        // P[:, 0] and P[..., 0], as for an array of points
        let key = match key { Value::Tuple(t) if t.len() == 2 && matches!(t[0], Value::Ellipsis | Value::Slice(_)) => t[1].clone(), k => k.clone() };
        let all = Value::list(self.0.iter().map(|&i| Value::host(Field(vec![i]))).collect());
        let r = match key { Value::Int(_) | Value::Slice(_) => vm.index(&all, &key).map_err(|_| script::Exc::new("IndexError", format!("a field with {} components has no such component; use 0..{} or .x .y .z", self.0.len(), self.0.len() - 1)))?, _ => raise!("TypeError", "a field is indexed by component: p[0], p[:2], p.xy; to select by a mask use k.where") };
        if let Value::List(l) = &r { let ids: Vec<Id> = l.v.borrow().iter().map(|v| v.as_host::<Field>().unwrap().0[0]).collect(); if ids.is_empty() { raise!("IndexError", "the slice has no components"); } return out(ids); }
        Ok(r)
    }
    fn binop(&self, _me: &Value, vm: &mut Vm, op: Op, other: &Value, swapped: bool) -> Res<Option<Value>> {
        if op == Op::MatMul { return matmul(vm, self, other, swapped).map(Some); }
        if other.is_none() || other.as_str().is_some() { return Ok(None); }
        let o = lift(vm, other, if swapped { "left side" } else { "right side" })?;
        let r = if swapped { arith(vm, op, &o, self)? } else { arith(vm, op, self, &o)? };
        out(r.0).map(Some)
    }
    fn unop(&self, me: &Value, vm: &mut Vm, op: UnOp) -> Res<Value> {
        match op { UnOp::Neg => { let i = with(vm, |g| un(g, F::Neg, self)); out(i) } UnOp::Pos => Ok(me.clone()), _ => { let i = with(vm, |g| { let z = g.konst(0.0); self.0.iter().map(|&a| g.op(F::Eq, &[a, z])).collect() }); out(i) } }
    }
    fn len(&self) -> Res<usize> { if self.0.len() == 1 { raise!("TypeError", "a single-valued field has no len()") } Ok(self.0.len()) }
    fn iter(&self, _me: &Value, vm: &mut Vm) -> Res<Value> { self.len()?; let l = Value::list(self.0.iter().map(|&i| Value::host(Field(vec![i]))).collect()); vm.iter(&l) }
    fn truth(&self) -> Res<bool> { raise!("TypeError", "a field has a value per point, so it is neither true nor false; use k.where(cond, a, b), & and | instead of if, and, or, min, max") }
    fn dir(&self) -> Vec<&str> { let mut d = vec!["x", "y", "z", "xy", "r", "g", "b"]; d.extend(METHODS.iter().map(|e| e.name())); d }
}

/// Runs a program over columns in parallel blocks.
pub(crate) fn run(prog: &Program, cols: &[&[f32]], n: usize, outs: usize) -> Vec<Vec<f32>> {
    const B: usize = 1 << 13;
    let parts = base::par::map(n.div_ceil(B), |b| {
        let (s, e) = (b * B, ((b + 1) * B).min(n));
        let c: Vec<&[f32]> = cols.iter().map(|c| if c.len() == 1 { *c } else { &c[s..e] }).collect();
        let mut o = vec![vec![0f32; e - s]; outs];
        prog.eval(&c, e - s, &mut o.iter_mut().map(|v| &mut v[..]).collect::<Vec<_>>());
        o
    });
    (0..outs).map(|k| parts.iter().flat_map(|p| &p[k]).copied().collect()).collect()
}
/// an n x c array as columns
pub(crate) fn columns(a: &Array, c: usize) -> Vec<Vec<f32>> { let v = a.to_vec::<f32>(); (0..c).map(|k| v.iter().skip(k).step_by(c).copied().collect()).collect() }

fn at(vm: &mut Vm, mut a: Args) -> Res<Value> {
    if a.pos.len() != 2 { raise!("TypeError", "field.at takes the points, other inputs by name: f.at(points, N=normals, wear=values)"); }
    let f = a.pos[0].as_host::<Field>().expect("a method of fields").clone();
    let pts = np::to_array(vm, &a.pos.remove(1))?;
    let n = match *pts.shape() { [3] => 1, [n, 3] => n, _ => raise!("ValueError", "points must be n x 3, got shape {:?}", pts.shape()) };
    let prog = Program::new(&state(vm).graph.borrow(), &f.0);
    let mut given = vec![("P".to_string(), columns(&pts, 3))];
    for (name, v) in &a.kw {
        let v = np::to_array(vm, v)?;
        let c = match *v.shape() { [] | [1] => 1, [m] if m == n => 1, [m, c @ 1..=16] if m == n => c, [c @ 2..=3] if n == 1 || matches!(&**name, "N" | "UV") => c, _ => raise!("ValueError", "{name} must have one row for each of the {n} points, got shape {:?}", v.shape()) };
        given.push((name.to_string(), columns(&v, c)));
    }
    let find = |name: &str, c: u8| -> Res<&[f32]> {
        match given.iter().find(|g| g.0 == name).map(|g| g.1.get(c as usize)) { Some(Some(v)) => Ok(v), Some(None) => raise!("ValueError", "{name} needs at least {} components", c + 1), None => raise!("ValueError", "the field reads {name}: pass it as {name}=values") }
    };
    let cols = prog.inputs().iter().map(|i| match i { In::P(c) => find("P", *c), In::N(c) => find("N", *c), In::Uv(c) => find("UV", *c), In::Attr(name, c) => find(name, *c),
        In::Ao { .. } => raise!("ValueError", "the field reads k.ao or k.curvature, which need a surface: they only work in materials"), In::Time => raise!("ValueError", "the field reads the time") }).collect::<Res<Vec<_>>>()?;
    let o = run(&prog, &cols, n, f.0.len());
    let (single, c) = (pts.ndim() == 1, o.len());
    let flat: Vec<f32> = if c == 1 { o.into_iter().next().unwrap() } else { (0..n * c).map(|i| o[i % c][i / c]).collect() };
    let shape: Vec<usize> = match (single, c) { (true, 1) => vec![], (true, c) => vec![c], (_, 1) => vec![n], (_, c) => vec![n, c] };
    Ok(np::value(Array::from_vec(flat, &shape)?))
}
