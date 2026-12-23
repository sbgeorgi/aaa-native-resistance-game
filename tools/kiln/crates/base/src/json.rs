//! Small JSON reader and writer; object key order is kept.
use crate::{bail, Res};
#[derive(Clone, Debug, PartialEq)]
pub enum Json { Null, Bool(bool), Num(f64), Str(String), Arr(Vec<Json>), Obj(Vec<(String, Json)>) }

impl Json {
    pub fn obj<const N: usize>(kv: [(&str, Json); N]) -> Json { Json::Obj(kv.into_iter().map(|(k, v)| (k.into(), v)).collect()) }
    pub fn get(&self, k: &str) -> Option<&Json> { match self { Json::Obj(o) => o.iter().find(|(n, _)| n == k).map(|(_, v)| v), _ => None } }
    pub fn at(&self, i: usize) -> Option<&Json> { match self { Json::Arr(a) => a.get(i), _ => None } }
    /// add or replace; panics when self is not an object
    pub fn set(&mut self, k: &str, v: impl Into<Json>) {
        let Json::Obj(o) = self else { panic!("set {k} on a non-object") };
        let v = v.into();
        match o.iter_mut().find(|(n, _)| n == k) { Some(e) => e.1 = v, None => o.push((k.into(), v)) }
    }
    pub fn num(&self) -> Option<f64> { if let Json::Num(n) = self { Some(*n) } else { None } }
    pub fn idx(&self) -> Option<usize> { self.num().filter(|n| *n >= 0.0 && n.fract() == 0.0 && *n < 9e15).map(|n| n as usize) }
    pub fn str(&self) -> Option<&str> { if let Json::Str(s) = self { Some(s) } else { None } }
    pub fn bool(&self) -> Option<bool> { if let Json::Bool(b) = self { Some(*b) } else { None } }
    /// empty for anything that is not an array
    pub fn arr(&self) -> &[Json] { if let Json::Arr(a) = self { a } else { &[] } }
    pub fn items(&self) -> &[(String, Json)] { if let Json::Obj(o) = self { o } else { &[] } }

    pub fn parse(s: &str) -> Res<Json> {
        let mut p = P { b: s.as_bytes(), i: 0, depth: 0 };
        let v = p.value()?;
        p.ws();
        if p.i < p.b.len() { return p.err("text after the end"); }
        Ok(v)
    }
    /// compact, one line
    pub fn dump(&self) -> String { let mut s = String::new(); self.write(&mut s, None); s }
    pub fn pretty(&self) -> String { let mut s = String::new(); self.write(&mut s, Some(0)); s.push('\n'); s }
    fn write(&self, o: &mut String, ind: Option<usize>) {
        let nl = |o: &mut String, d: usize| { if ind.is_some() { o.push('\n'); o.extend(std::iter::repeat(' ').take(d)); } };
        let d = ind.unwrap_or(0);
        match self {
            Json::Null => o.push_str("null"),
            Json::Bool(b) => o.push_str(if *b { "true" } else { "false" }),
            // JSON has no NaN or infinity
            Json::Num(n) if !n.is_finite() => o.push_str("null"),
            Json::Num(n) if n.fract() == 0.0 && n.abs() < 9e15 => { use std::fmt::Write; let _ = write!(o, "{}", *n as i64); }
            Json::Num(n) => { use std::fmt::Write; let _ = write!(o, "{n}"); }
            Json::Str(s) => quote(s, o),
            Json::Arr(a) => {
                let flat = a.iter().all(|v| !matches!(v, Json::Arr(_) | Json::Obj(_)));
                o.push('[');
                for (i, v) in a.iter().enumerate() {
                    if i > 0 { o.push(','); if flat && ind.is_some() { o.push(' '); } }
                    if !flat { nl(o, d + 1); }
                    v.write(o, ind.map(|d| d + 1));
                }
                if !flat && !a.is_empty() { nl(o, d); }
                o.push(']');
            }
            Json::Obj(m) => {
                o.push('{');
                for (i, (k, v)) in m.iter().enumerate() {
                    if i > 0 { o.push(','); }
                    nl(o, d + 1);
                    quote(k, o);
                    o.push(':');
                    if ind.is_some() { o.push(' '); }
                    v.write(o, ind.map(|d| d + 1));
                }
                if !m.is_empty() { nl(o, d); }
                o.push('}');
            }
        }
    }
}
fn quote(s: &str, o: &mut String) {
    o.push('"');
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), '\n' => o.push_str("\\n"), '\r' => o.push_str("\\r"), '\t' => o.push_str("\\t"),
            c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o.push('"');
}
macro_rules! from { ($($t:ty),*) => { $(impl From<$t> for Json { fn from(v: $t) -> Json { Json::Num(v as f64) } })* } }
from!(f64, i32, u32, i64, u64, usize);
/// shortest decimal that reads back as the same f32, so files do not carry 0.10000000149011612
impl From<f32> for Json { fn from(v: f32) -> Json { Json::Num(v.to_string().parse().unwrap_or(f64::NAN)) } }
impl From<bool> for Json { fn from(v: bool) -> Json { Json::Bool(v) } }
impl From<&str> for Json { fn from(v: &str) -> Json { Json::Str(v.into()) } }
impl From<String> for Json { fn from(v: String) -> Json { Json::Str(v) } }
impl<T: Into<Json>> From<Vec<T>> for Json { fn from(v: Vec<T>) -> Json { Json::Arr(v.into_iter().map(Into::into).collect()) } }
impl<T: Into<Json> + Copy> From<&[T]> for Json { fn from(v: &[T]) -> Json { Json::Arr(v.iter().map(|&x| x.into()).collect()) } }

struct P<'a> { b: &'a [u8], i: usize, depth: usize }
impl P<'_> {
    fn err<T>(&self, m: &str) -> Res<T> { bail!("JSON: {m} at byte {}", self.i) }
    fn ws(&mut self) { while self.b.get(self.i).is_some_and(|c| c.is_ascii_whitespace()) { self.i += 1; } }
    fn lit(&mut self, s: &str, v: Json) -> Res<Json> { if self.b[self.i..].starts_with(s.as_bytes()) { self.i += s.len(); Ok(v) } else { self.err("unknown word") } }
    fn value(&mut self) -> Res<Json> {
        self.ws();
        match self.b.get(self.i) {
            None => self.err("unexpected end"),
            Some(b'n') => self.lit("null", Json::Null),
            Some(b't') => self.lit("true", Json::Bool(true)),
            Some(b'f') => self.lit("false", Json::Bool(false)),
            Some(b'"') => Ok(Json::Str(self.string()?)),
            Some(&c @ (b'[' | b'{')) => {
                self.depth += 1;
                if self.depth > 200 { return self.err("nested too deep"); }
                self.i += 1;
                let (mut a, mut o, end) = (vec![], vec![], if c == b'[' { b']' } else { b'}' });
                self.ws();
                if self.b.get(self.i) == Some(&end) { self.i += 1; } else {
                    loop {
                        if c == b'{' {
                            self.ws();
                            if self.b.get(self.i) != Some(&b'"') { return self.err("expected a key"); }
                            let k = self.string()?;
                            self.ws();
                            if self.b.get(self.i) != Some(&b':') { return self.err("expected ':'"); }
                            self.i += 1;
                            o.push((k, self.value()?));
                        } else { a.push(self.value()?); }
                        self.ws();
                        match self.b.get(self.i) { Some(b',') => self.i += 1, Some(e) if *e == end => { self.i += 1; break } _ => return self.err("expected ',' or the closing bracket") }
                    }
                }
                self.depth -= 1;
                Ok(if c == b'[' { Json::Arr(a) } else { Json::Obj(o) })
            }
            Some(_) => {
                let s = self.i;
                while self.b.get(self.i).is_some_and(|c| matches!(c, b'0'..=b'9' | b'-' | b'+' | b'.' | b'e' | b'E')) { self.i += 1; }
                match std::str::from_utf8(&self.b[s..self.i]).unwrap().parse() { Ok(n) if self.i > s => Ok(Json::Num(n)), _ => { self.i = s; self.err("not a value") } }
            }
        }
    }
    fn hex(&mut self) -> Res<u32> {
        let r = self.b.get(self.i..self.i + 4).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u32::from_str_radix(h, 16).ok());
        match r { Some(v) => { self.i += 4; Ok(v) } None => self.err("bad \\u escape") }
    }
    fn string(&mut self) -> Res<String> {
        self.i += 1;
        let mut out = String::new();
        loop {
            let s = self.i;
            while self.b.get(self.i).is_some_and(|c| *c != b'"' && *c != b'\\') { self.i += 1; }
            out.push_str(std::str::from_utf8(&self.b[s..self.i]).unwrap());
            match self.b.get(self.i) {
                None => return self.err("unterminated string"),
                Some(b'"') => { self.i += 1; return Ok(out); }
                _ => {
                    self.i += 2;
                    match self.b.get(self.i - 1) {
                        Some(b'n') => out.push('\n'), Some(b't') => out.push('\t'), Some(b'r') => out.push('\r'),
                        Some(b'b') => out.push('\u{8}'), Some(b'f') => out.push('\u{c}'),
                        Some(&c @ (b'"' | b'\\' | b'/')) => out.push(c as char),
                        Some(b'u') => {
                            let mut c = self.hex()?;
                            if (0xD800..0xDC00).contains(&c) && self.b[self.i..].starts_with(b"\\u") {
                                self.i += 2;
                                let lo = self.hex()?;
                                c = 0x10000 + ((c - 0xD800) << 10) + (lo.wrapping_sub(0xDC00) & 0x3FF);
                            }
                            out.push(char::from_u32(c).unwrap_or('\u{FFFD}'));
                        }
                        _ => return self.err("bad escape"),
                    }
                }
            }
        }
    }
}
#[test]
fn round_trips_and_rejects() {
    let s = r#"{"a":[1,2.5,-3e2,true,null],"b":{"c":"x\"\\\né😀"},"d":[]}"#;
    let j = Json::parse(s).unwrap();
    assert_eq!(Json::parse(&j.dump()).unwrap(), j);
    assert_eq!(Json::parse(&j.pretty()).unwrap(), j);
    assert_eq!(Json::parse(r#""\ud83d\ude00""#).unwrap().str(), Some("😀"));
    assert_eq!(Json::from(0.1f32).dump(), "0.1");
    for bad in ["", "{", "[1,]", "{\"a\"}", "tru", "1 2", "\"a", "\"\\u12", "-", "\"\\"] { assert!(Json::parse(bad).is_err(), "{bad}"); }
    assert!(Json::parse(&"[".repeat(100000)).is_err());
}
