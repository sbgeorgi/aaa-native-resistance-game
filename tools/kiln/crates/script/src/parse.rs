//! Source text to syntax tree: lexer, then recursive descent. Nesting is bounded, so hostile input cannot overflow the stack.
use crate::value::{suggest, Exc, Op, Res, Source, Sym, UnOp, Value};
use std::rc::Rc;

pub(crate) struct E { pub line: u32, pub k: K }
pub(crate) type B = Box<E>;
pub(crate) enum K {
    Const(Value), Name(Sym), Bin(Op, B, B), Un(UnOp, B), Logic(bool /*and*/, Vec<E>), Cmp(B, Vec<(Op, E)>), Cond(B, B, B), Call(B, Vec<Arg>), Attr(B, Sym), Index(B, B),
    Slice(Option<B>, Option<B>, Option<B>), Tuple(Vec<E>), List(Vec<E>), Set(Vec<E>), Dict(Vec<(Option<E>, E)>), Comp(Kind, B, Option<B>, Vec<CompFor>), Gen(Rc<Def>, B), Lambda(Rc<Def>),
    FStr(Vec<Piece>), Star(B), Walrus(Sym, B), Yield(Option<B>), YieldFrom(B),
}
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Kind { List, Set, Dict }
pub(crate) enum Arg { Pos(E), Star(E), Kw(Sym, E), StarStar(E) }
pub(crate) struct CompFor { pub target: E, pub iter: E, pub conds: Vec<E> }
pub(crate) enum Piece { Lit(String), Val(E, u8 /*conversion: s r a or 0*/, Vec<Piece>) }
/// params: positional, keyword-only, then *args and **kw when present
pub(crate) struct Def { pub name: Sym, pub line: u32, pub params: Vec<(Sym, Option<E>)>, pub npos: usize, /// parameters before '/'
    pub ponly: usize, pub nkw: usize, pub args: bool, pub kwargs: bool, pub body: Vec<S>, pub is_gen: bool, pub doc: Option<Value> }
pub(crate) struct S { pub line: u32, pub k: Sk }
pub(crate) struct Handler { pub ty: Option<E>, pub name: Option<Sym>, pub body: Vec<S> }
pub(crate) enum Sk {
    Expr(E), Assign(Vec<E>, E), Aug(Op, E, E), Ann(E, Option<E>), Return(Option<E>), If(E, Vec<S>, Vec<S>), While(E, Vec<S>, Vec<S>), For(E, E, Vec<S>, Vec<S>), Break, Continue, Pass,
    Def(Rc<Def>, Vec<E>), Class(Sym, Vec<Arg>, Vec<S>, Vec<E>), Import(Vec<(Rc<str>, Option<Sym>)>), From(Rc<str>, u32 /*dots*/, Vec<(Sym, Sym)> /*empty: star*/), Global(Vec<Sym>), Nonlocal(Vec<Sym>),
    Assert(E, Option<E>), Raise(Option<E>, Option<E>), Try(Vec<S>, Vec<Handler>, Vec<S>, Vec<S>), With(Vec<(E, Option<E>)>, Vec<S>), Del(Vec<E>),
}

#[derive(Clone)]
enum T { Name(Sym), Op(&'static str), Val(Value), F(Vec<FTok>), Newline, Indent, Dedent, End }
#[derive(Clone)]
enum FTok { Lit(String), Val(String, u32, u8, Vec<FTok>) }
const WORDS: [&str; 35] = ["and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield", "None", "True", "False"];
const OPS: [&str; 47] = ["**=", "//=", ">>=", "<<=", "...", "**", "//", ">>", "<<", "<=", ">=", "==", "!=", "->", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "@=", ":=",
    "+", "-", "*", "/", "%", "@", "&", "|", "^", "~", "<", ">", "(", ")", "[", "]", "{", "}", ",", ":", ".", ";", "="];

pub(crate) fn error<V>(src: &Rc<Source>, line: u32, msg: String) -> Res<V> {
    let mut e = Exc::new("SyntaxError", msg);
    e.0.trace.push((src.clone(), line, "<parser>".into()));
    Err(e)
}
struct Lexer<'a> { b: &'a [u8], s: &'a str, i: usize, line: u32, src: &'a Rc<Source>, out: Vec<(T, u32)>, depth: u32 }
impl Lexer<'_> {
    fn err<V>(&self, m: impl Into<String>) -> Res<V> { error(self.src, self.line, m.into()) }
    fn at(&self, o: usize) -> u8 { *self.b.get(self.i + o).unwrap_or(&0) }
    fn run(&mut self) -> Res<()> {
        let mut indents = vec![0usize];
        let (mut open, mut fresh) = (vec![], self.depth == 0);
        loop {
            if fresh && open.is_empty() {
                let mut col = 0;
                loop { match self.at(0) { b' ' => col += 1, b'\t' => col = (col / 8 + 1) * 8, b'\x0c' => col = 0, _ => break } self.i += 1; }
                if !matches!(self.at(0), b'#' | b'\n' | b'\r') && self.i < self.b.len() {
                    if col > *indents.last().unwrap() {
                        if indents.len() > 60 { return self.err("too many levels of indentation"); }
                        indents.push(col); self.out.push((T::Indent, self.line));
                    }
                    while col < *indents.last().unwrap() { indents.pop(); self.out.push((T::Dedent, self.line)); }
                    if col != *indents.last().unwrap() { return self.err("unindent does not match any outer indentation level"); }
                }
                fresh = false;
            }
            let c = self.at(0);
            if self.i >= self.b.len() { break; }
            match c {
                b' ' | b'\t' | b'\r' | b'\x0c' => self.i += 1,
                b'#' => while self.i < self.b.len() && self.at(0) != b'\n' { self.i += 1 },
                b'\\' if self.at(1) == b'\n' || self.at(1) == b'\r' && self.at(2) == b'\n' => { self.i += if self.at(1) == b'\n' { 2 } else { 3 }; self.line += 1; }
                b'\n' => {
                    if open.is_empty() && self.depth == 0 { if !matches!(self.out.last(), None | Some((T::Newline | T::Indent | T::Dedent, _))) { self.out.push((T::Newline, self.line)); } fresh = true; }
                    self.i += 1; self.line += 1;
                }
                b'0'..=b'9' => self.number()?,
                b'.' if self.at(1).is_ascii_digit() => self.number()?,
                b'"' | b'\'' => self.string("")?,
                _ if c == b'_' || c.is_ascii_alphabetic() || c >= 128 => {
                    let rest = &self.s[self.i..];
                    let n = rest.find(|c: char| c != '_' && !c.is_alphanumeric()).unwrap_or(rest.len());
                    if n == 0 { return self.err(format!("invalid character {:?}", rest.chars().next().unwrap())); }
                    let w = &rest[..n];
                    if n <= 2 && matches!(self.at(n), b'"' | b'\'') && w.bytes().all(|c| b"rRbBfFuU".contains(&c)) { self.i += n; self.string(&w.to_ascii_lowercase())?; continue; }
                    let t = match WORDS.iter().find(|k| **k == w) { Some(&"None") => T::Val(Value::None), Some(&"True") => T::Val(Value::Bool(true)), Some(&"False") => T::Val(Value::Bool(false)), Some(k) => T::Op(k), _ => T::Name(Sym::new(w)) };
                    self.i += n;
                    self.out.push((t, self.line));
                }
                _ => {
                    let Some(op) = OPS.iter().find(|o| self.b[self.i..].starts_with(o.as_bytes())) else { return self.err(format!("invalid character {:?}", c as char)); };
                    match *op {
                        "(" | "[" | "{" => { if open.len() >= 90 { return self.err("too many nested brackets"); } open.push((op, self.line)) }
                        ")" | "]" | "}" => match open.pop() {
                            Some((o, l)) if !matches!((*o, *op), ("(", ")") | ("[", "]") | ("{", "}")) => return self.err(format!("closing '{op}' does not match '{o}' opened on line {l}")),
                            None => return self.err(format!("unmatched '{op}'")), _ => {}
                        },
                        _ => {}
                    }
                    self.i += op.len();
                    self.out.push((T::Op(op), self.line));
                }
            }
        }
        if let Some((o, l)) = open.last() { self.line = *l; return self.err(format!("'{o}' was never closed")); }
        if self.depth == 0 {
            if !matches!(self.out.last(), None | Some((T::Newline, _))) { self.out.push((T::Newline, self.line)); }
            for _ in 1..indents.len() { self.out.push((T::Dedent, self.line)); }
        }
        self.out.push((T::End, self.line));
        Ok(())
    }
    fn number(&mut self) -> Res<()> {
        let st = self.i;
        let radix = match self.at(1) | 32 { b'x' if self.at(0) == b'0' => 16, b'o' if self.at(0) == b'0' => 8, b'b' if self.at(0) == b'0' => 2, _ => 10 };
        let mut float = false;
        if radix != 10 { self.i += 2; while self.at(0).is_ascii_alphanumeric() || self.at(0) == b'_' { self.i += 1; } } else {
            loop {
                match self.at(0) {
                    b'0'..=b'9' | b'_' => {}
                    b'.' if !float => float = true,
                    b'e' | b'E' if self.at(1).is_ascii_digit() || matches!(self.at(1), b'+' | b'-') && self.at(2).is_ascii_digit() => { float = true; self.i += 1; }
                    _ => break,
                }
                self.i += 1;
            }
        }
        let t = self.s[st..self.i].replace('_', "");
        if radix == 10 && self.at(0) | 32 == b'j' && !self.at(1).is_ascii_alphanumeric() { self.i += 1; self.out.push((T::Val(Value::host(crate::complex::Complex(0.0, t.parse().unwrap_or(0.0)))), self.line)); return Ok(()); }
        let v = if radix != 10 { i64::from_str_radix(&t[2..], radix).ok().map(Value::Int) } else if float { t.parse().ok().map(Value::Float) } else { t.parse().ok().map(Value::Int) };
        match v {
            Some(v) if !(self.at(0).is_ascii_alphabetic() && !["if", "else", "and", "or", "in", "is", "for", "not"].iter().any(|k| self.s[self.i..].starts_with(k))) => self.out.push((T::Val(v), self.line)),
            _ => { let t: String = self.s[st..].chars().take_while(|c| c.is_alphanumeric()).take(30).collect(); return self.err(format!("bad number '{t}': integers are signed 64-bit here")); }
        }
        Ok(())
    }
    /// after the prefix, at the opening quote
    fn string(&mut self, prefix: &str) -> Res<()> {
        let (q, l0) = (self.at(0), self.line);
        let (raw, bytes, f) = (prefix.contains('r'), prefix.contains('b'), prefix.contains('f'));
        let triple = self.at(1) == q && self.at(2) == q;
        let w = if triple { 3 } else { 1 };
        self.i += w;
        if f { let p = self.fstring(raw, Some((q, triple)), 0)?; self.i += w; self.out.push((T::F(p), l0)); return Ok(()); }
        let mut s = vec![];
        loop {
            if self.i >= self.b.len() || self.at(0) == b'\n' && !triple { self.line = l0; return self.err("unterminated string"); }
            if self.at(0) == q && (!triple || self.at(1) == q && self.at(2) == q) { self.i += w; break; }
            self.unit(raw, bytes, &mut s)?;
        }
        let v = if bytes { Value::Bytes(Rc::new(s)) } else { Value::from(String::from_utf8(s).expect("whole characters")) };
        self.out.push((T::Val(v), l0));
        Ok(())
    }
    /// one character or escape of a string body
    fn unit(&mut self, raw: bool, bytes: bool, s: &mut Vec<u8>) -> Res<()> {
        let c = self.at(0);
        if c == b'\r' && self.at(1) == b'\n' { self.i += 1; return Ok(()); }
        if c == b'\n' { self.line += 1; }
        self.i += 1;
        if c != b'\\' { s.push(c); return Ok(()); }
        if self.i >= self.b.len() { return self.err("unterminated string"); }
        let e = self.at(0);
        if raw { s.push(c); if e < 128 { if e == b'\n' { self.line += 1; } self.i += 1; s.push(e); } return Ok(()); }
        if e >= 128 { s.push(c); return Ok(()); }
        self.i += 1;
        let hex = |me: &mut Self, n: usize| -> Res<u32> {
            let h = me.b.get(me.i..me.i + n).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u32::from_str_radix(h, 16).ok());
            me.i += n;
            h.map_or_else(|| me.err("bad \\x or \\u escape in a string"), Ok)
        };
        let ch = match e {
            b'n' => 10, b't' => 9, b'r' => 13, b'a' => 7, b'b' => 8, b'f' => 12, b'v' => 11, b'\\' | b'\'' | b'"' => e as u32,
            b'\n' => { self.line += 1; return Ok(()); }
            b'\r' => { if self.at(0) == b'\n' { self.i += 1; } self.line += 1; return Ok(()); }
            b'0'..=b'7' => { let mut v = (e - b'0') as u32; for _ in 0..2 { if matches!(self.at(0), b'0'..=b'7') { v = v * 8 + (self.at(0) - b'0') as u32; self.i += 1; } } v }
            b'N' if !bytes => return self.err("character names are not supported: write \\uXXXX"),
            b'x' => hex(self, 2)?, b'u' if !bytes => hex(self, 4)?, b'U' if !bytes => hex(self, 8)?,
            _ => { s.extend([c, e]); return Ok(()); }
        };
        if bytes { s.push(ch as u8); } else { let Some(ch) = char::from_u32(ch) else { return self.err("escape is not a valid character"); }; s.extend(ch.to_string().bytes()); }
        Ok(())
    }
    /// pieces of an f-string up to its closing quote, or of a format spec (`end` None) up to `}`
    fn fstring(&mut self, raw: bool, end: Option<(u8, bool)>, depth: u32) -> Res<Vec<FTok>> {
        if depth > 4 { return self.err("f-string nested too deeply"); }
        let (mut out, mut lit) = (vec![], vec![]);
        loop {
            let c = self.at(0);
            if self.i >= self.b.len() { return self.err("unterminated f-string"); }
            match end {
                Some((q, triple)) => { if c == q && (!triple || self.at(1) == q && self.at(2) == q) { break; } if c == b'\n' && !triple { return self.err("unterminated f-string"); } }
                None => if c == b'}' { break; }
            }
            if (c == b'{' || c == b'}') && self.at(1) == c && end.is_some() { lit.push(c); self.i += 2; continue; }
            if c == b'}' { return self.err("f-string: single '}' is not allowed, write '}}'"); }
            if c != b'{' { self.unit(raw, false, &mut lit)?; continue; }
            self.i += 1;
            let (st, line, mut nest) = (self.i, self.line, 0);
            loop {
                match self.at(0) {
                    0 if self.i >= self.b.len() => return self.err("f-string: expecting '}'"),
                    b'(' | b'[' | b'{' => nest += 1,
                    b')' | b']' => nest -= 1,
                    b'}' if nest > 0 => nest -= 1,
                    b'}' | b':' if nest <= 0 => break,
                    b'!' if nest <= 0 && self.at(1) != b'=' => break,
                    b'\n' => self.line += 1,
                    q @ (b'"' | b'\'') => { self.i += 1; while self.at(0) != q { if self.i >= self.b.len() { return self.err("unterminated f-string"); } if self.at(0) == b'\\' { self.i += 1; } self.i += 1; } }
                    _ => {}
                }
                self.i += 1;
            }
            let mut text = self.s.get(st..self.i).unwrap_or("").to_string();
            let t = text.trim_end();
            let debug = t.ends_with('=') && !["==", "!=", "<=", ">="].iter().any(|o| t.ends_with(o));
            if debug { lit.extend(text.bytes()); text = t[..t.len() - 1].to_string(); }
            let mut conv = 0;
            if self.at(0) == b'!' { conv = self.at(1); if !b"sra".contains(&conv) { return self.err("f-string: conversion must be !s, !r or !a"); } self.i += 2; }
            let mut spec = vec![];
            if self.at(0) == b':' { self.i += 1; spec = self.fstring(raw, None, depth + 1)?; }
            if self.at(0) != b'}' { return self.err("f-string: expecting '}'"); }
            self.i += 1;
            if text.trim().is_empty() { return self.err("f-string: empty expression between {}"); }
            if debug && conv == 0 && spec.is_empty() { conv = b'r'; }
            if !lit.is_empty() { out.push(FTok::Lit(String::from_utf8(std::mem::take(&mut lit)).expect("whole characters"))); }
            out.push(FTok::Val(text, line, conv, spec));
        }
        if !lit.is_empty() { out.push(FTok::Lit(String::from_utf8(lit).expect("whole characters"))); }
        Ok(out)
    }
}
fn lex(src: &Rc<Source>, text: &str, line: u32, inner: bool) -> Res<Vec<(T, u32)>> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut l = Lexer { b: text.as_bytes(), s: text, i: 0, line, src, out: vec![], depth: inner as u32 };
    l.run()?;
    Ok(l.out)
}

struct Parser<'a> { t: Vec<(T, u32)>, i: usize, src: &'a Rc<Source>, depth: u32, gens: Vec<bool>, loops: u32, /** the class around, for private names */ class: String }
pub(crate) fn parse(src: &Rc<Source>) -> Res<Vec<S>> {
    let mut p = Parser { t: lex(src, &src.text, 1, false)?, i: 0, src, depth: 0, gens: vec![], loops: 0, class: String::new() };
    let mut out = vec![];
    while !matches!(p.t[p.i].0, T::End) { p.stmt(&mut out)?; }
    Ok(out)
}
fn bin_level(op: &str) -> Option<(u8, Op)> {
    Some(match op {
        "|" => (1, Op::Or), "^" => (2, Op::Xor), "&" => (3, Op::And), "<<" => (4, Op::Shl), ">>" => (4, Op::Shr), "+" => (5, Op::Add), "-" => (5, Op::Sub),
        "*" => (6, Op::Mul), "/" => (6, Op::Div), "//" => (6, Op::FloorDiv), "%" => (6, Op::Mod), "@" => (6, Op::MatMul), "**" => (8, Op::Pow), _ => return None,
    })
}
impl Parser<'_> {
    fn line(&self) -> u32 { self.t[self.i].1 }
    fn err<V>(&self, m: impl Into<String>) -> Res<V> { error(self.src, self.line(), m.into()) }
    fn is(&self, op: &str) -> bool { matches!(self.t[self.i].0, T::Op(o) if o == op) }
    fn eat(&mut self, op: &str) -> bool { let y = self.is(op); self.i += y as usize; y }
    fn show(&self) -> String {
        match &self.t[self.i].0 { T::Name(n) => format!("'{}'", n.str()), T::Op(o) => format!("'{o}'"), T::Val(_) | T::F(_) => "a value".into(), T::Newline => "the end of the line".into(), T::Indent => "an indent".into(), T::Dedent => "the end of the block".into(), T::End => "the end of the file".into() }
    }
    fn need(&mut self, op: &str) -> Res<()> {
        if self.eat(op) { return Ok(()); }
        if op == ":" && self.is("=") { return self.err("expected ':' but found '='; compare with '=='"); }
        self.err(format!("expected '{op}' but found {}", self.show()))
    }
    /// `__x` inside class C means `_C__x`, so that a subclass can have its own
    fn private(&self, n: Sym) -> Sym {
        if self.class.is_empty() { return n; }
        let t = n.str();
        if t.starts_with("__") && !t.ends_with("__") { Sym::new(&format!("_{}{t}", self.class)) } else { n }
    }
    fn name(&mut self) -> Res<Sym> { if let T::Name(n) = self.t[self.i].0 { self.i += 1; Ok(self.private(n)) } else { self.err(format!("expected a name but found {}", self.show())) } }
    fn sink(&mut self) -> Res<()> { self.depth += 1; if self.depth > 200 { return self.err("nested too deeply: split the expression"); } Ok(()) }

    fn block(&mut self) -> Res<Vec<S>> {
        self.need(":")?;
        let mut out = vec![];
        if !matches!(self.t[self.i].0, T::Newline) { self.simple_line(&mut out)?; return Ok(out); }
        self.i += 1;
        if !matches!(self.t[self.i].0, T::Indent) { return self.err("expected an indented block"); }
        self.i += 1;
        self.sink()?;
        while !matches!(self.t[self.i].0, T::Dedent) { self.stmt(&mut out)?; }
        self.i += 1;
        self.depth -= 1;
        Ok(out)
    }
    fn simple_line(&mut self, out: &mut Vec<S>) -> Res<()> {
        loop {
            let line = self.line();
            let k = self.simple()?;
            out.push(S { line, k });
            if self.eat(";") { if matches!(self.t[self.i].0, T::Newline) { break; } } else { break; }
        }
        if !matches!(self.t[self.i].0, T::Newline) {
            if let (Some((T::Name(n), _)), T::Name(_) | T::Val(_)) = (self.i.checked_sub(1).map(|i| &self.t[i]), &self.t[self.i].0) {
                if matches!(&*n.str(), "print" | "match" | "type") { return self.err(format!("'{}' statement is not supported{}", n.str(), if &*n.str() == "print" { "; call print(..)" } else { "" })); }
                let s = suggest(&n.str(), WORDS.into_iter(), false);
                return self.err(format!("invalid syntax: unexpected {} after '{}'{s}", self.show(), n.str()));
            }
            return self.err(format!("invalid syntax: unexpected {}", self.show()));
        }
        self.i += 1;
        Ok(())
    }
    fn looped(&mut self) -> Res<Vec<S>> { self.loops += 1; let b = self.block()?; self.loops -= 1; Ok(b) }
    fn or_else(&mut self) -> Res<Vec<S>> { if self.eat("else") { self.block() } else { Ok(vec![]) } }
    fn stmt(&mut self, out: &mut Vec<S>) -> Res<()> {
        let line = self.line();
        let word = match &self.t[self.i].0 { T::Op(o) => *o, T::Indent => return self.err("unexpected indent"), _ => "" };
        let k = match word {
            "if" => { self.i += 1; self.if_rest()? }
            "while" => { self.i += 1; let c = self.walrus()?; Sk::While(c, self.looped()?, self.or_else()?) }
            "for" => { self.i += 1; let t = self.targets()?; self.need("in")?; let it = self.exprs()?; Sk::For(t, it, self.looped()?, self.or_else()?) }
            "def" => self.def(vec![])?,
            "class" => self.class(vec![])?,
            "@" => {
                let mut deco = vec![];
                while self.eat("@") { deco.push(self.walrus()?); if !matches!(self.t[self.i].0, T::Newline) { return self.err("expected a new line after the decorator"); } self.i += 1; }
                if self.is("def") { self.def(deco)? } else if self.is("class") { self.class(deco)? } else { return self.err("expected def or class after the decorator"); }
            }
            "try" => {
                self.i += 1;
                let body = self.block()?;
                let mut hs: Vec<Handler> = vec![];
                while self.is("except") {
                    if hs.last().is_some_and(|h| h.ty.is_none()) { return self.err("a bare 'except:' must be last"); }
                    self.i += 1;
                    if self.is("*") { return self.err("except* is not supported"); }
                    let ty = if self.is(":") { None } else { Some(self.exprs()?) };
                    let name = if self.eat("as") { Some(self.name()?) } else { None };
                    hs.push(Handler { ty, name, body: self.block()? });
                }
                let els = if hs.is_empty() { vec![] } else { self.or_else()? };
                let fin = if self.eat("finally") { self.block()? } else { vec![] };
                if hs.is_empty() && fin.is_empty() { return self.err("expected 'except' or 'finally' block"); }
                Sk::Try(body, hs, els, fin)
            }
            "with" => {
                self.i += 1;
                // `with (a as x, b as y):` and `with (expr) as x:` start alike: try the first, fall back to the second
                let start = self.i;
                let grouped = self.is("(") && { self.i += 1; self.with_items().is_ok() && self.eat(")") && self.is(":") };
                self.i = start + grouped as usize;
                let items = self.with_items()?;
                if grouped { self.need(")")?; }
                Sk::With(items, self.block()?)
            }
            "async" | "await" => return self.err("async code is not supported"),
            _ => return self.simple_line(out),
        };
        out.push(S { line, k });
        Ok(())
    }
    fn with_items(&mut self) -> Res<Vec<(E, Option<E>)>> {
        let mut v = vec![];
        loop {
            let e = self.expr()?;
            let t = if self.eat("as") { let t = self.atom_expr()?; self.check_target(&t)?; Some(t) } else { None };
            v.push((e, t));
            if !self.eat(",") || self.is(")") { return Ok(v); }
        }
    }
    fn if_rest(&mut self) -> Res<Sk> {
        let c = self.walrus()?;
        let body = self.block()?;
        let line = self.line();
        let els = if self.eat("elif") { self.sink()?; let k = self.if_rest()?; self.depth -= 1; vec![S { line, k }] } else { self.or_else()? };
        Ok(Sk::If(c, body, els))
    }
    fn body(&mut self) -> Res<(Vec<S>, bool)> {
        self.gens.push(false);
        let l = std::mem::take(&mut self.loops);
        let b = self.block()?;
        self.loops = l;
        Ok((b, self.gens.pop().unwrap()))
    }
    fn def(&mut self, deco: Vec<E>) -> Res<Sk> {
        let line = self.line();
        self.i += 1;
        let name = self.name()?;
        self.need("(")?;
        let mut d = self.params(")")?;
        self.need(")")?;
        if self.eat("->") { self.expr()?; }
        (d.body, d.is_gen) = self.body()?;
        (d.name, d.line) = (name, line);
        if let Some(S { k: Sk::Expr(E { k: K::Const(v @ Value::Str(_)), .. }), .. }) = d.body.first() { d.doc = Some(v.clone()); }
        Ok(Sk::Def(Rc::new(d), deco))
    }
    fn params(&mut self, end: &str) -> Res<Def> {
        let mut d = Def { name: Sym::new("<lambda>"), line: self.line(), params: vec![], npos: 0, ponly: 0, nkw: 0, args: false, kwargs: false, body: vec![], is_gen: false, doc: None };
        let (mut star, mut args, mut kw) = (false, None, None);
        while !self.is(end) {
            if self.eat("/") { d.ponly = d.npos; if !self.is(end) { self.need(",")?; } continue; }
            let (one, two) = (self.eat("*"), self.eat("**"));
            if one && self.is(",") { star = true; self.i += 1; continue; }
            let n = self.name()?;
            if end == ")" && self.eat(":") { self.expr()?; }
            if d.params.iter().map(|p| p.0).chain(args).chain(kw).any(|p| p == n) { return self.err(format!("duplicate parameter '{}'", n.str())); }
            if one { star = true; args = Some(n); } else if two { kw = Some(n); } else {
                let def = if self.eat("=") { Some(self.expr()?) } else { None };
                if def.is_none() && !star && d.params.last().is_some_and(|p| p.1.is_some()) { return self.err(format!("parameter '{}' without a default follows one with a default", n.str())); }
                if star { d.nkw += 1 } else { d.npos += 1 }
                d.params.push((n, def));
            }
            if !self.is(end) { self.need(",")?; }
        }
        (d.args, d.kwargs) = (args.is_some(), kw.is_some());
        d.params.extend(args.into_iter().chain(kw).map(|n| (n, None)));
        if d.params.len() > 250 { return self.err("more than 250 parameters"); }
        Ok(d)
    }
    fn class(&mut self, deco: Vec<E>) -> Res<Sk> {
        self.i += 1;
        let name = self.name()?;
        let bases = if self.eat("(") { self.args()? } else { vec![] };
        let outer = std::mem::replace(&mut self.class, name.str().trim_start_matches('_').into());
        let (b, _) = self.body()?;
        self.class = outer;
        Ok(Sk::Class(name, bases, b, deco))
    }
    fn simple(&mut self) -> Res<Sk> {
        let word = if let T::Op(o) = self.t[self.i].0 { o } else { "" };
        let ends = |p: &Self| matches!(p.t[p.i].0, T::Newline) || p.is(";");
        if WORDS.contains(&word) && !matches!(word, "not" | "lambda" | "yield") { self.i += 1; }
        Ok(match word {
            "pass" => Sk::Pass,
            "break" | "continue" => { if self.loops == 0 { return self.err(format!("'{word}' outside loop")); } if word == "break" { Sk::Break } else { Sk::Continue } }
            "return" => { if self.gens.is_empty() { return self.err("'return' outside function"); } Sk::Return(if ends(self) { None } else { Some(self.exprs()?) }) }
            "global" | "nonlocal" => { let mut v = vec![self.name()?]; while self.eat(",") { v.push(self.name()?); } if word == "global" { Sk::Global(v) } else { Sk::Nonlocal(v) } }
            "assert" => { let c = self.expr()?; Sk::Assert(c, if self.eat(",") { Some(self.expr()?) } else { None }) }
            "raise" => { if ends(self) { return Ok(Sk::Raise(None, None)); } let e = self.expr()?; Sk::Raise(Some(e), if self.eat("from") { Some(self.expr()?) } else { None }) }
            "del" => { let e = self.exprs()?; let v = match e.k { K::Tuple(v) => v, _ => vec![e] }; for t in &v { self.check_target(t)?; } Sk::Del(v) }
            "import" => {
                let mut v = vec![];
                loop { let m = self.dotted()?; v.push((m, if self.eat("as") { Some(self.name()?) } else { None })); if !self.eat(",") { break; } }
                Sk::Import(v)
            }
            "from" => {
                let mut dots = 0;
                loop { if self.eat(".") { dots += 1 } else if self.eat("...") { dots += 3 } else { break; } }
                let m = if dots > 0 && self.is("import") { "".into() } else { self.dotted()? };
                self.need("import")?;
                let mut v = vec![];
                if self.eat("*") { return Ok(Sk::From(m, dots, v)); }
                let paren = self.eat("(");
                loop { let n = self.name()?; v.push((n, if self.eat("as") { self.name()? } else { n })); if !self.eat(",") || paren && self.is(")") { break; } }
                if paren { self.need(")")?; }
                Sk::From(m, dots, v)
            }
            _ => {
                let e = self.exprs()?;
                if self.is(":") && matches!(e.k, K::Name(_) | K::Attr(..) | K::Index(..)) { self.i += 1; self.expr()?; return Ok(Sk::Ann(e, if self.eat("=") { Some(self.exprs()?) } else { None })); }
                if let T::Op(o) = self.t[self.i].0 {
                    if let Some((_, op)) = o.strip_suffix('=').and_then(bin_level) {
                        if !matches!(e.k, K::Name(_) | K::Attr(..) | K::Index(..)) { return self.err(format!("the left side of '{o}' must be a name, attribute or index")); }
                        self.i += 1;
                        return Ok(Sk::Aug(op, e, self.exprs()?));
                    }
                }
                if !self.is("=") { return Ok(Sk::Expr(e)); }
                let mut v = vec![e];
                while self.eat("=") { self.check_target(v.last().unwrap())?; v.push(self.exprs()?); }
                let val = v.pop().unwrap();
                Sk::Assign(v, val)
            }
        })
    }
    fn dotted(&mut self) -> Res<Rc<str>> {
        let mut s = self.name()?.str().to_string();
        while self.eat(".") { s.push('.'); s.push_str(&self.name()?.str()); }
        Ok(s.into())
    }
    fn check_target(&self, e: &E) -> Res<()> {
        match &e.k {
            K::Name(_) | K::Attr(..) | K::Index(..) => Ok(()), K::Star(x) => self.check_target(x),
            K::Tuple(v) | K::List(v) => { if v.iter().filter(|x| matches!(x.k, K::Star(_))).count() > 1 { return self.err("two starred names in one assignment"); } v.iter().try_for_each(|x| self.check_target(x)) }
            _ => error(self.src, e.line, format!("cannot assign to {}; use '==' to compare", match e.k { K::Call(..) => "a function call", K::Const(_) => "a constant", _ => "this expression" })),
        }
    }
    /// loop targets: like exprs, but `in` ends them
    fn targets(&mut self) -> Res<E> {
        let line = self.line();
        let mut v = vec![];
        let mut comma = false;
        loop {
            if self.is("in") { break; }
            v.push(if self.eat("*") { let e = self.atom_expr()?; E { line, k: K::Star(Box::new(e)) } } else { self.atom_expr()? });
            if !self.eat(",") { break; }
            comma = true;
        }
        let Some(first) = v.pop() else { return self.err("expected a loop variable") };
        let e = if comma || !v.is_empty() { v.push(first); E { line, k: K::Tuple(v) } } else { first };
        self.check_target(&e)?;
        Ok(e)
    }
    /// expression list: a tuple when there is a comma
    fn exprs(&mut self) -> Res<E> {
        let line = self.line();
        let first = self.star_or(Self::walrus)?;
        if !self.is(",") { return Ok(first); }
        let mut v = vec![first];
        while self.eat(",") {
            if matches!(self.t[self.i].0, T::Newline | T::End) || [")", "]", "}", "=", ":", ";"].iter().any(|o| self.is(o)) { break; }
            v.push(self.star_or(Self::walrus)?);
        }
        Ok(E { line, k: K::Tuple(v) })
    }
    fn star_or(&mut self, f: fn(&mut Self) -> Res<E>) -> Res<E> { let line = self.line(); if self.eat("*") { let e = self.binary(1)?; Ok(E { line, k: K::Star(Box::new(e)) }) } else { f(self) } }
    fn walrus(&mut self) -> Res<E> {
        let e = self.expr()?;
        if let (K::Name(n), true) = (&e.k, self.is(":=")) { self.i += 1; let v = self.expr()?; return Ok(E { line: e.line, k: K::Walrus(*n, Box::new(v)) }); }
        Ok(e)
    }
    fn expr(&mut self) -> Res<E> { self.sink()?; let e = self.expr_in(); self.depth -= 1; e }
    fn expr_in(&mut self) -> Res<E> {
        let line = self.line();
        if self.eat("lambda") {
            let mut d = self.params(":")?;
            self.need(":")?;
            self.gens.push(false);
            let e = self.expr()?;
            d.is_gen = self.gens.pop().unwrap();
            d.body = vec![S { line, k: Sk::Return(Some(e)) }];
            return Ok(E { line, k: K::Lambda(Rc::new(d)) });
        }
        if self.eat("yield") {
            let Some(g) = self.gens.last_mut() else { return self.err("'yield' outside function") };
            *g = true;
            if self.eat("from") { return Ok(E { line, k: K::YieldFrom(Box::new(self.expr()?)) }); }
            let none = matches!(self.t[self.i].0, T::Newline) || [")", "]", "}", "=", ";"].iter().any(|o| self.is(o));
            return Ok(E { line, k: K::Yield(if none { None } else { Some(Box::new(self.exprs()?)) }) });
        }
        let e = self.or()?;
        if !self.eat("if") { return Ok(e); }
        let c = self.or()?;
        if !self.eat("else") { return self.err("expected 'else' after the 'if' expression"); }
        let b = self.expr()?;
        Ok(E { line, k: K::Cond(Box::new(c), Box::new(e), Box::new(b)) })
    }
    fn or(&mut self) -> Res<E> { self.logic("or", Self::and) }
    fn and(&mut self) -> Res<E> { self.logic("and", Self::not) }
    fn logic(&mut self, word: &str, f: fn(&mut Self) -> Res<E>) -> Res<E> {
        let e = f(self)?;
        if !self.is(word) { return Ok(e); }
        let line = e.line;
        let mut v = vec![e];
        while self.eat(word) { v.push(f(self)?); }
        Ok(E { line, k: K::Logic(word == "and", v) })
    }
    fn not(&mut self) -> Res<E> {
        let line = self.line();
        if self.eat("not") { self.sink()?; let e = self.not()?; self.depth -= 1; return Ok(E { line, k: K::Un(UnOp::Not, Box::new(e)) }); }
        let a = self.binary(1)?;
        let mut v = vec![];
        loop {
            let op = match self.t[self.i].0 {
                T::Op("==") => Op::Eq, T::Op("!=") => Op::Ne, T::Op("<") => Op::Lt, T::Op("<=") => Op::Le, T::Op(">") => Op::Gt, T::Op(">=") => Op::Ge, T::Op("in") => Op::In,
                T::Op("not") if matches!(self.t[self.i + 1].0, T::Op("in")) => { self.i += 1; Op::NotIn }
                T::Op("is") => if matches!(self.t[self.i + 1].0, T::Op("not")) { self.i += 1; Op::IsNot } else { Op::Is },
                _ => break,
            };
            self.i += 1;
            v.push((op, self.binary(1)?));
        }
        Ok(if v.is_empty() { a } else { E { line, k: K::Cmp(Box::new(a), v) } })
    }
    fn binary(&mut self, min: u8) -> Res<E> {
        let mut a = self.unary()?;
        let mut chain = 0;
        while let T::Op(o) = self.t[self.i].0 {
            let Some((lv, op)) = bin_level(o).filter(|x| x.0 >= min && x.0 < 8) else { break };
            let line = self.line();
            self.i += 1;
            chain += 1;
            if chain > 400 { return self.err("more than 400 operators in one expression: split it"); }
            let b = self.binary(lv + 1)?;
            a = E { line, k: K::Bin(op, Box::new(a), Box::new(b)) };
        }
        Ok(a)
    }
    fn unary(&mut self) -> Res<E> {
        let line = self.line();
        let op = match self.t[self.i].0 { T::Op("-") => UnOp::Neg, T::Op("+") => UnOp::Pos, T::Op("~") => UnOp::Invert, _ => {
            let a = self.atom_expr()?;
            if !self.eat("**") { return Ok(a); }
            self.sink()?;
            let b = self.unary()?;
            self.depth -= 1;
            return Ok(E { line, k: K::Bin(Op::Pow, Box::new(a), Box::new(b)) });
        } };
        self.i += 1;
        self.sink()?;
        let e = self.unary()?;
        self.depth -= 1;
        Ok(match (op, e.k) {
            (UnOp::Neg, K::Const(Value::Int(i))) => E { line, k: K::Const(Value::Int(-i)) }, (UnOp::Neg, K::Const(Value::Float(f))) => E { line, k: K::Const(Value::Float(-f)) },
            (_, k) => E { line, k: K::Un(op, Box::new(E { line: e.line, k })) },
        })
    }
    fn atom_expr(&mut self) -> Res<E> {
        let mut e = self.atom()?;
        let mut chain = 0;
        loop {
            let line = self.line();
            chain += 1;
            if chain > 400 { return self.err("more than 400 calls chained in one expression: split it"); }
            if self.eat("(") { let a = self.args()?; e = E { line, k: K::Call(Box::new(e), a) }; }
            else if self.eat(".") { e = E { line, k: K::Attr(Box::new(e), self.name()?) }; }
            else if self.eat("[") {
                let mut v = vec![];
                let mut comma = false;
                while !self.is("]") { let x = self.star_or(Self::subscript)?; v.push(x); if !self.eat(",") { break; } comma = true; }
                self.need("]")?;
                if v.is_empty() { return self.err("empty index: write a[i]"); }
                let k = if v.len() == 1 && !comma { v.pop().unwrap() } else { E { line, k: K::Tuple(v) } };
                e = E { line, k: K::Index(Box::new(e), Box::new(k)) };
            } else { return Ok(e); }
        }
    }
    fn subscript(&mut self) -> Res<E> {
        let line = self.line();
        let part = |p: &mut Self| -> Res<Option<B>> { Ok(if p.is(":") || p.is("]") || p.is(",") { None } else { Some(Box::new(p.walrus()?)) }) };
        let a = part(self)?;
        if !self.eat(":") { return match a { Some(a) => Ok(*a), None => self.err("expected an index") }; }
        let b = part(self)?;
        let c = if self.eat(":") { part(self)? } else { None };
        Ok(E { line, k: K::Slice(a, b, c) })
    }
    fn args(&mut self) -> Res<Vec<Arg>> {
        let mut v = vec![];
        while !self.is(")") {
            if self.eat("**") { v.push(Arg::StarStar(self.expr()?)); }
            else if self.eat("*") { v.push(Arg::Star(self.expr()?)); }
            else if let (T::Name(n), T::Op("=")) = (&self.t[self.i].0, &self.t[self.i + 1].0) {
                let n = *n;
                if v.iter().any(|a| matches!(a, Arg::Kw(k, _) if *k == n)) { return self.err(format!("keyword argument repeated: {}", n.str())); }
                self.i += 2;
                v.push(Arg::Kw(n, self.expr()?));
            } else {
                let mut e = self.walrus()?;
                if self.is("for") { let c = self.comp_fors()?; e = self.gen(e, c); }
                if v.iter().any(|a| matches!(a, Arg::Kw(..) | Arg::StarStar(_))) { return self.err("positional argument follows keyword argument"); }
                v.push(Arg::Pos(e));
            }
            if !self.eat(",") { break; }
        }
        if !self.is(")") { return self.err(format!("expected ',' or ')' but found {}", self.show())); }
        self.i += 1;
        Ok(v)
    }
    fn comp_fors(&mut self) -> Res<Vec<CompFor>> {
        let mut v = vec![];
        while self.eat("for") {
            let target = self.targets()?;
            self.need("in")?;
            let iter = self.or_cond()?;
            let mut conds = vec![];
            while self.eat("if") { conds.push(self.or_walrus()?); }
            v.push(CompFor { target, iter, conds });
        }
        Ok(v)
    }
    fn or_cond(&mut self) -> Res<E> { self.sink()?; let e = self.or(); self.depth -= 1; e }
    fn or_walrus(&mut self) -> Res<E> {
        let e = self.or_cond()?;
        if let (K::Name(n), true) = (&e.k, self.is(":=")) { self.i += 1; let v = self.or_cond()?; return Ok(E { line: e.line, k: K::Walrus(*n, Box::new(v)) }); }
        Ok(e)
    }
    /// a generator expression is a generator function over its first iterable
    fn gen(&mut self, elt: E, mut fors: Vec<CompFor>) -> E {
        let (line, it) = (elt.line, Sym::new(".0"));
        let first = std::mem::replace(&mut fors[0].iter, E { line, k: K::Name(it) });
        let mut body = vec![S { line, k: Sk::Expr(E { line, k: K::Yield(Some(Box::new(elt))) }) }];
        for f in fors.into_iter().rev() {
            for c in f.conds.into_iter().rev() { body = vec![S { line, k: Sk::If(c, body, vec![]) }]; }
            body = vec![S { line, k: Sk::For(f.target, f.iter, body, vec![]) }];
        }
        let d = Def { name: Sym::new("<genexpr>"), line, params: vec![(it, None)], npos: 1, ponly: 0, nkw: 0, args: false, kwargs: false, body, is_gen: true, doc: None };
        E { line, k: K::Gen(Rc::new(d), Box::new(first)) }
    }
    fn atom(&mut self) -> Res<E> {
        let line = self.line();
        let t = self.t[self.i].0.clone();
        self.i += 1;
        let k = match t {
            T::Name(n) => K::Name(self.private(n)),
            T::Val(Value::Str(s)) if !matches!(self.t[self.i].0, T::Val(Value::Str(_)) | T::F(_)) => K::Const(Value::Str(s)),
            T::Val(Value::Str(_)) | T::F(_) => { self.i -= 1; self.strings()? }
            T::Val(Value::Bytes(b)) => { let mut b = (*b).clone(); while let T::Val(Value::Bytes(c)) = &self.t[self.i].0 { b.extend(c.iter()); self.i += 1; } K::Const(Value::Bytes(Rc::new(b))) }
            T::Val(v) => K::Const(v),
            T::Op("...") => K::Const(Value::Ellipsis),
            T::Op("(") => {
                if self.eat(")") { return Ok(E { line, k: K::Tuple(vec![]) }); }
                self.sink()?;
                let mut e = if self.is("yield") { self.expr()? } else { self.exprs()? };
                if self.is("for") { let c = self.comp_fors()?; e = self.gen(e, c); }
                self.depth -= 1;
                if !self.is(")") { return self.err(format!("expected ',' or ')' but found {}", self.show())); }
                self.i += 1;
                return Ok(e);
            }
            T::Op("[") => {
                let mut v = vec![];
                while !self.is("]") {
                    v.push(self.star_or(Self::walrus)?);
                    if self.is("for") && v.len() == 1 { let c = self.comp_fors()?; self.need("]")?; return Ok(E { line, k: K::Comp(Kind::List, Box::new(v.pop().unwrap()), None, c) }); }
                    if !self.eat(",") { break; }
                }
                if !self.is("]") { return self.err(format!("expected ',' or ']' but found {}", self.show())); }
                self.i += 1;
                K::List(v)
            }
            T::Op("{") => {
                let (mut d, mut v) = (vec![], vec![]);
                while !self.is("}") {
                    if self.eat("**") { d.push((None, self.expr()?)); } else {
                        let a = self.star_or(Self::walrus)?;
                        if self.eat(":") {
                            let b = self.expr()?;
                            if self.is("for") && d.is_empty() { let c = self.comp_fors()?; self.need("}")?; return Ok(E { line, k: K::Comp(Kind::Dict, Box::new(a), Some(Box::new(b)), c) }); }
                            d.push((Some(a), b));
                        } else {
                            if self.is("for") && v.is_empty() { let c = self.comp_fors()?; self.need("}")?; return Ok(E { line, k: K::Comp(Kind::Set, Box::new(a), None, c) }); }
                            v.push(a);
                        }
                    }
                    if !self.eat(",") { break; }
                }
                if !self.is("}") || !d.is_empty() && !v.is_empty() { return self.err(format!("expected ',' or '}}' but found {}", self.show())); }
                self.i += 1;
                if v.is_empty() { K::Dict(d) } else { K::Set(v) }
            }
            _ => { self.i -= 1; return self.err(format!("invalid syntax: unexpected {}", self.show())); }
        };
        Ok(E { line, k })
    }
    /// adjacent plain and f-strings join
    fn strings(&mut self) -> Res<K> {
        let mut out: Vec<Piece> = vec![];
        loop {
            match self.t[self.i].0.clone() {
                T::Val(Value::Str(s)) => out.push(Piece::Lit(s.to_string())),
                T::F(p) => out.extend(self.pieces(p)?),
                _ => break,
            }
            self.i += 1;
        }
        if out.iter().all(|p| matches!(p, Piece::Lit(_))) { return Ok(K::Const(Value::from(out.iter().map(|p| if let Piece::Lit(s) = p { s.as_str() } else { "" }).collect::<String>()))); }
        Ok(K::FStr(out))
    }
    fn pieces(&mut self, p: Vec<FTok>) -> Res<Vec<Piece>> {
        p.into_iter().map(|t| Ok(match t {
            FTok::Lit(s) => Piece::Lit(s),
            FTok::Val(text, line, conv, spec) => {
                self.sink()?;
                let mut q = Parser { t: lex(self.src, &text, line, true)?, i: 0, src: self.src, depth: self.depth, gens: std::mem::take(&mut self.gens), loops: 0, class: self.class.clone() };
                let e = q.exprs()?;
                if !matches!(q.t[q.i].0, T::End) { return q.err(format!("f-string: unexpected {}", q.show())); }
                self.gens = q.gens;
                self.depth -= 1;
                Piece::Val(e, conv, self.pieces(spec)?)
            }
        })).collect()
    }
}
