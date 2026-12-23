//! `str(a)` and `repr(a)` in numpy's default style: aligned columns, 8 decimals at most, `...` above 1000 elements.
use crate::*;

/// shortest digits that read back as x, then at most 8 decimals
fn fixed(x: f64, f32_: bool) -> String {
    if !x.is_finite() { return if x.is_nan() { "nan".into() } else if x > 0.0 { "inf".into() } else { "-inf".into() }; }
    let s = if f32_ { format!("{}", x as f32) } else { format!("{x}") };
    let s = if s.split_once('.').is_some_and(|(_, d)| d.len() > 8) { format!("{x:.8}").trim_end_matches('0').to_string() } else { s };
    if s.contains('.') { s } else { s + "." }
}
fn sci(x: f64, digits: usize, wide: usize) -> String {
    if !x.is_finite() { return fixed(x, false); }
    let s = format!("{x:.digits$e}");
    let (m, e) = s.split_once('e').unwrap();
    let (sign, e) = match e.strip_prefix('-') { Some(e) => ('-', e), None => ('+', e) };
    format!("{m}{}e{sign}{e:0>wide$}", if digits == 0 { "." } else { "" })
}
/// formats all shown elements to one width
fn cells(v: &[Scalar], dt: DType) -> Vec<String> {
    let mut s: Vec<String> = if dt.is_float() {
        let x: Vec<f64> = v.iter().map(|v| v.f64()).collect();
        let mags = || x.iter().map(|x| x.abs()).filter(|x| x.is_finite() && *x > 0.0);
        let (lo, hi) = (mags().fold(f64::INFINITY, f64::min), mags().fold(0.0, f64::max));
        let f32_ = dt == DType::F32;
        if hi >= 1e8 || (hi > 0.0 && (lo < 1e-4 || hi / lo > 1000.0)) {
            let places = |s: &str| s.split('e').next().unwrap().split_once('.').map_or(0, |p| p.1.trim_end_matches('0').len());
            // the shortest form that gives the value back; when that is longer than 8 places, what is left after rounding to 8
            let d = x.iter().filter(|x| x.is_finite()).map(|&x| {
                let n = places(&if f32_ { format!("{:e}", x as f32) } else { format!("{x:e}") });
                if n > 8 { places(&format!("{x:.8e}")) } else { n }
            }).max().unwrap_or(0);
            // three exponent digits for all when one needs them
            let wide = if hi >= 1e100 || lo < 1e-99 { 3 } else { 2 };
            x.iter().map(|&x| sci(x, d, wide)).collect()
        } else {
            let s: Vec<String> = x.iter().map(|&x| fixed(x, f32_)).collect();
            let d = s.iter().filter_map(|s| s.split_once('.')).map(|p| p.1.len()).max().unwrap_or(0);
            s.into_iter().map(|s| { let n = s.split_once('.').map_or(0, |p| d - p.1.len()); s + &" ".repeat(n) }).collect()
        }
    } else {
        v.iter().map(|v| match v { Scalar::Bool(true) => "True".into(), Scalar::Bool(false) => "False".into(), Scalar::Int(i) => i.to_string(), Scalar::Float(f) => f.to_string() }).collect()
    };
    let w = s.iter().map(|s| s.len()).max().unwrap_or(0).max(if dt == DType::Bool { 5 } else { 0 });
    for s in &mut s { *s = format!("{s:>w$}"); }
    s
}
impl Array {
    fn text(&self, sep: &str, indent: usize) -> String {
        if self.ndim() == 0 {
            return match self.at(0).unwrap() { Scalar::Bool(b) => if b { "True".into() } else { "False".into() }, Scalar::Int(i) => i.to_string(), Scalar::Float(f) if !f.is_finite() => fixed(f, false), Scalar::Float(f) => {
                let (s, a) = (if self.dt == DType::F32 { format!("{:?}", f as f32) } else { format!("{f:?}") }, f.abs());
                if a != 0.0 && !(1e-4..1e16).contains(&a) { let e = if self.dt == DType::F32 { format!("{:e}", f as f32) } else { format!("{f:e}") }; let (m, x) = e.split_once('e').unwrap(); let (g, x) = x.strip_prefix('-').map_or(('+', x), |x| ('-', x)); format!("{m}e{g}{x:0>2}") } else if s.contains('e') { format!("{f:.1}") } else { s }
            } };
        }
        let cut = self.size() > 1000;
        // the positions shown on each axis; None = "..."
        let show: Vec<Vec<Option<usize>>> = self.shape.iter().map(|&n| if cut && n > 6 { (0..3).map(Some).chain([None]).chain((n - 3..n).map(Some)).collect() } else { (0..n).map(Some).collect() }).collect();
        let st = c_strides(&self.shape);
        let mut flat = vec![0usize];
        for (s, &k) in show.iter().zip(&st) { flat = flat.iter().flat_map(|&f| s.iter().flatten().map(move |&i| f + i * k as usize)).collect(); }
        if self.size() == 0 { return "[]".into(); }
        let mut c = cells(&flat.iter().map(|&i| self.at(i).unwrap()).collect::<Vec<_>>(), self.dt).into_iter();
        let mut out = String::new();
        // 75 columns, less one closing bracket per dimension and, in repr, the ")"
        walk(&show, &mut c, sep, indent + 1, 75 - self.ndim() - (indent > 0) as usize, &mut out);
        out
    }
}
fn walk(show: &[Vec<Option<usize>>], c: &mut std::vec::IntoIter<String>, sep: &str, indent: usize, width: usize, out: &mut String) {
    out.push('[');
    let last = show.len() == 1;
    let mut col = indent;
    for (k, i) in show[0].iter().enumerate() {
        if last {
            let s = if i.is_some() { c.next().unwrap() } else { "...".into() };
            if k > 0 { out.push_str(sep.trim_end()); if col + sep.len() + s.len() > width { out.truncate(out.trim_end_matches(' ').len()); out.push('\n'); out.push_str(&" ".repeat(indent)); col = indent; } else { out.push(' '); col += sep.len(); } }
            col += s.len();
            out.push_str(&s);
        } else {
            if k > 0 { out.push_str(sep.trim_end()); out.push_str(&"\n".repeat(show.len() - 1)); out.push_str(&" ".repeat(indent)); }
            if i.is_some() { walk(&show[1..], c, sep, indent + 1, width, out); } else { out.push_str("..."); }
        }
    }
    out.push(']');
}
/// `str(a)`.
impl std::fmt::Display for Array { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str(&self.text(" ", 0)) } }
/// `repr(a)`.
impl std::fmt::Debug for Array {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        if self.ndim() == 0 && self.dt == DType::Bool { return write!(f, "np.{}_", self.text(" ", 0)); }
        if self.ndim() == 0 { return write!(f, "np.{}({})", self.dt.name(), self.text(" ", 0)); }
        let mut s = format!("array({}", self.text(", ", 6));
        if self.size() == 0 && self.shape != [0] { s += &format!(", shape={}", tup(&self.shape)); }
        if !matches!(self.dt, DType::Bool | DType::I64 | DType::F64) || self.size() == 0 {
            let t = format!("dtype={})", self.dt.name());
            let line = s.len() - s.rfind('\n').map_or(0, |i| i + 1) + 1;
            s += &format!(",{}{t}", if line + t.len() + 1 > 75 { "\n      " } else { " " });
        } else { s.push(')'); }
        f.write_str(&s)
    }
}
