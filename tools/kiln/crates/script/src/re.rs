//! The re module: a backtracking matcher with an explicit stack, so patterns can neither overflow nor outrun the step limit.
use crate::value::*;
use std::{cell::RefCell, collections::HashMap, rc::Rc};

const I: i64 = 2; const M: i64 = 8; const S: i64 = 16; const X: i64 = 64;
#[derive(Clone, Debug)]
enum Item { Range(char, char), Class(char) }
#[derive(Clone, Debug)]
enum Node {
    Char(char), Any, Set(Rc<(Vec<Item>, bool)>), Seq(Vec<Node>), Alt(Vec<Node>), Group(Box<Node>, usize), Rep(Box<Node>, u32, u32, bool), At(char), Look { ahead: bool, neg: bool, node: Box<Node> }, Back(usize),
}
#[derive(Debug)]
enum Ins { Char(char), Any, Set(Rc<(Vec<Item>, bool)>), Split(usize, usize), Jmp(usize), Save(usize), Mark(usize), Moved(usize), At(char), Look { neg: bool, back: Option<usize>, end: usize }, Back(usize), Done }
struct Prog { code: Vec<Ins>, groups: usize, marks: usize, names: Vec<(String, usize)>, flags: i64, text: Rc<str> }

fn class(k: char, c: char) -> bool { match k { 'd' => c.is_numeric(), 'w' => c.is_alphanumeric() || c == '_', 's' => c.is_whitespace(), 'D' => !class('d', c), 'W' => !class('w', c), _ => !class('s', c) } }
struct Parser { s: Vec<char>, i: usize, flags: i64, groups: usize, names: Vec<(String, usize)>, deep: u32 }
impl Parser {
    fn err<T>(&self, m: &str) -> Res<T> { raise!("PatternError", "{m} at position {} of pattern {}", self.i, crate::fmt::str_repr(&self.s.iter().collect::<String>())) }
    fn peek(&self) -> Option<char> { self.s.get(self.i).copied() }
    fn eat(&mut self, t: &str) -> bool { let n = t.chars().count(); let y = self.s[self.i.min(self.s.len())..].iter().take(n).copied().eq(t.chars()); if y { self.i += n; } y }
    fn alt(&mut self) -> Res<Node> {
        self.deep += 1;
        if self.deep > 100 { return self.err("groups nested too deeply"); }
        let mut v = vec![self.seq()?];
        while self.eat("|") { v.push(self.seq()?); }
        self.deep -= 1;
        Ok(if v.len() == 1 { v.pop().unwrap() } else { Node::Alt(v) })
    }
    fn number(&mut self) -> Option<u32> { let st = self.i; while self.peek().is_some_and(|c| c.is_ascii_digit()) { self.i += 1; } self.s[st..self.i].iter().collect::<String>().parse().ok() }
    fn seq(&mut self) -> Res<Node> {
        let mut v = vec![];
        while let Some(c) = self.peek() {
            if c == '|' || c == ')' { break; }
            if self.flags & X != 0 { if c.is_whitespace() { self.i += 1; continue; } if c == '#' { while self.peek().is_some_and(|c| c != '\n') { self.i += 1; } continue; } }
            let Some(mut n) = self.atom()? else { continue };
            let st = self.i;
            let (lo, hi) = match self.peek() {
                Some('*') => (0, u32::MAX), Some('+') => (1, u32::MAX), Some('?') => (0, 1),
                Some('{') => { self.i += 1; let lo = self.number(); let hi = if self.eat(",") { Some(self.number()) } else { None }; if self.peek() != Some('}') || lo.is_none() && hi.is_none() { self.i = st; v.push(n); self.i += 1; v.push(Node::Char('{')); continue; } let lo0 = lo.unwrap_or(0); (lo0, hi.map_or(lo0, |h| h.unwrap_or(u32::MAX))) }
                _ => { v.push(n); continue; }
            };
            self.i += 1;
            if let Node::At(_) = n { return self.err("nothing to repeat"); }
            if lo > hi { return self.err("min repeat greater than max repeat"); }
            let lazy = self.eat("?");
            if matches!(self.peek(), Some('*' | '+' | '?')) { return self.err("multiple repeat"); }
            n = Node::Rep(Box::new(n), lo, hi, !lazy);
            v.push(n);
        }
        Ok(if v.len() == 1 { v.pop().unwrap() } else { Node::Seq(v) })
    }
    fn name(&mut self, end: char) -> Res<String> { let st = self.i; while self.peek().is_some_and(|c| c != end) { self.i += 1; } if self.i == self.s.len() || st == self.i { return self.err("missing group name"); } self.i += 1; Ok(self.s[st..self.i - 1].iter().collect()) }
    fn atom(&mut self) -> Res<Option<Node>> {
        let c = self.s[self.i];
        self.i += 1;
        Ok(Some(match c {
            '.' => Node::Any, '^' | '$' => Node::At(c),
            '*' | '+' | '?' => return self.err("nothing to repeat"),
            '(' => {
                let at = self.i - 1;
                let mut n = None;
                if self.eat("?") {
                    let look = |ahead, neg| Some((ahead, neg));
                    let l = if self.eat("=") { look(true, false) } else if self.eat("!") { look(true, true) } else if self.eat("<=") { look(false, false) } else if self.eat("<!") { look(false, true) } else { None };
                    if let Some((ahead, neg)) = l { let node = Box::new(self.alt()?); if !self.eat(")") { self.i = at; return self.err("missing ), unterminated subpattern"); } return Ok(Some(Node::Look { ahead, neg, node })); }
                    if self.eat("P=") { let g = self.name(')')?; return match self.names.iter().find(|n| n.0 == g) { Some(n) => Ok(Some(Node::Back(n.1))), None => self.err(&format!("unknown group name '{g}'")) }; }
                    if self.eat("#") { while self.peek().is_some_and(|c| c != ')') { self.i += 1; } self.i += 1; return Ok(None); }
                    if self.eat("P<") { n = Some(self.name('>')?); }
                    else if !self.eat(":") {
                        while let Some(c) = self.peek() { self.i += 1; match c { 'i' => self.flags |= I, 'm' => self.flags |= M, 's' => self.flags |= S, 'x' => self.flags |= X, 'a' | 'u' => {} ')' => return Ok(None), _ => return self.err("unknown extension; supported are (?: (?P< (?P= (?= (?! (?<= (?<! (?# and (?imsx)") } }
                        return self.err("missing )");
                    } else { let r = self.alt()?; if !self.eat(")") { self.i = at; return self.err("missing ), unterminated subpattern"); } return Ok(Some(r)); }
                }
                self.groups += 1;
                let g = self.groups;
                if g > 1000 { return self.err("too many groups"); }
                if let Some(n) = n { if self.names.iter().any(|m| m.0 == n) { return self.err("redefinition of group name"); } self.names.push((n, g)); }
                let r = self.alt()?;
                if !self.eat(")") { self.i = at; return self.err("missing ), unterminated subpattern"); }
                Node::Group(Box::new(r), g)
            }
            '[' => {
                let neg = self.eat("^");
                let mut v = vec![];
                let mut first = true;
                loop {
                    let Some(c) = self.peek() else { return self.err("unterminated character set") };
                    self.i += 1;
                    if c == ']' && !first { break; }
                    first = false;
                    let a = if c == '\\' { self.escape(true)? } else { Item::Range(c, c) };
                    if let (Item::Range(a, _), Some('-'), Some(e)) = (&a, self.peek(), self.s.get(self.i + 1).copied()) {
                        if e != ']' { self.i += 2; let b = if e == '\\' { self.escape(true)? } else { Item::Range(e, e) }; match b { Item::Range(b, _) if *a <= b => { v.push(Item::Range(*a, b)); continue; } _ => return self.err("bad character range") } }
                    }
                    v.push(a);
                }
                Node::Set(Rc::new((v, neg)))
            }
            '\\' => match self.peek() {
                Some(c @ ('b' | 'B' | 'A' | 'Z')) => { self.i += 1; Node::At(c) }
                Some('1'..='9') => { let g = self.number().unwrap_or(0) as usize; if g > self.groups { return self.err(&format!("invalid group reference {g}")); } Node::Back(g) }
                _ => match self.escape(false)? { Item::Range(c, _) => Node::Char(c), k => Node::Set(Rc::new((vec![k], false))) },
            },
            c => Node::Char(c),
        }))
    }
    fn escape(&mut self, set: bool) -> Res<Item> {
        let Some(c) = self.peek() else { return self.err("bad escape (end of pattern)") };
        self.i += 1;
        let one = |c| Ok(Item::Range(c, c));
        match c {
            'd' | 'w' | 's' | 'D' | 'W' | 'S' => Ok(Item::Class(c)), 'n' => one('\n'), 't' => one('\t'), 'r' => one('\r'), 'f' => one('\x0c'), 'v' => one('\x0b'), 'a' => one('\x07'), '0' => one('\0'), 'b' if set => one('\x08'),
            'x' | 'u' => { let n = if c == 'x' { 2 } else { 4 }; let h: String = self.s[self.i..].iter().take(n).collect(); match u32::from_str_radix(&h, 16).ok().filter(|_| h.len() == n).and_then(char::from_u32) { Some(c) => { self.i += n; one(c) } None => self.err("bad hex escape") } }
            c if c.is_ascii_alphanumeric() => self.err(&format!("bad escape \\{c}")),
            c => one(c),
        }
    }
}
/// characters matched, if always the same number
fn width(n: &Node) -> Option<usize> {
    match n {
        Node::Char(_) | Node::Any | Node::Set(_) => Some(1), Node::At(_) | Node::Look { .. } => Some(0), Node::Back(_) => None, Node::Group(n, _) => width(n),
        Node::Seq(v) => v.iter().try_fold(0, |s, n| Some(s + width(n)?)), Node::Alt(v) => { let w = width(&v[0])?; v.iter().all(|n| width(n) == Some(w)).then_some(w) }
        Node::Rep(n, lo, hi, _) => if lo == hi { width(n)?.checked_mul(*lo as usize) } else { None },
    }
}
struct Emit { code: Vec<Ins>, marks: usize }
impl Emit {
    fn node(&mut self, n: &Node) -> Res<()> {
        if self.code.len() > 50_000 { raise!("PatternError", "pattern is too large: repeat counts multiply up to over 50000 steps"); }
        match n {
            Node::Char(c) => self.code.push(Ins::Char(*c)), Node::Any => self.code.push(Ins::Any), Node::Set(s) => self.code.push(Ins::Set(s.clone())), Node::At(c) => self.code.push(Ins::At(*c)), Node::Back(g) => self.code.push(Ins::Back(*g)),
            Node::Seq(v) => for n in v { self.node(n)?; },
            Node::Group(n, g) => { self.code.push(Ins::Save(2 * g)); self.node(n)?; self.code.push(Ins::Save(2 * g + 1)); }
            Node::Alt(v) => {
                let mut ends = vec![];
                for (i, n) in v.iter().enumerate() {
                    if i + 1 == v.len() { self.node(n)?; break; }
                    let at = self.code.len();
                    self.code.push(Ins::Done);
                    self.node(n)?;
                    ends.push(self.code.len());
                    self.code.push(Ins::Done);
                    self.code[at] = Ins::Split(at + 1, self.code.len());
                }
                let e = self.code.len();
                for i in ends { self.code[i] = Ins::Jmp(e); }
            }
            Node::Look { ahead, neg, node } => {
                let back = if *ahead { None } else { match width(node) { Some(w) => Some(w), None => raise!("PatternError", "look-behind requires fixed-width pattern") } };
                let at = self.code.len();
                self.code.push(Ins::Done);
                self.node(node)?;
                self.code.push(Ins::Done);
                self.code[at] = Ins::Look { neg: *neg, back, end: self.code.len() };
            }
            Node::Rep(n, lo, hi, greedy) => {
                for _ in 0..*lo { self.node(n)?; }
                let split = |a, b| if *greedy { Ins::Split(a, b) } else { Ins::Split(b, a) };
                if *hi == u32::MAX {
                    let at = self.code.len();
                    let m = self.marks;
                    self.marks += 1;
                    self.code.push(Ins::Done);
                    self.code.push(Ins::Mark(m));
                    self.node(n)?;
                    self.code.push(Ins::Moved(m)); // an empty round would loop for ever
                    self.code.push(Ins::Jmp(at));
                    self.code[at] = split(at + 1, self.code.len());
                } else {
                    let mut at = vec![];
                    for _ in *lo..*hi { at.push(self.code.len()); self.code.push(Ins::Done); self.node(n)?; }
                    let e = self.code.len();
                    for i in at { self.code[i] = split(i + 1, e); }
                }
            }
        }
        Ok(())
    }
}
impl Prog {
    fn new(text: &str, flags: i64) -> Res<Prog> {
        let mut p = Parser { s: text.chars().collect(), i: 0, flags, groups: 0, names: vec![], deep: 0 };
        let n = p.alt()?;
        if p.i < p.s.len() { return p.err("unbalanced parenthesis"); }
        let mut e = Emit { code: vec![], marks: 0 };
        e.node(&n)?;
        e.code.push(Ins::Done);
        Ok(Prog { code: e.code, groups: p.groups + 1, marks: e.marks, names: p.names, flags: p.flags, text: text.into() })
    }
    fn fold(&self, c: char) -> char { if self.flags & I != 0 { c.to_lowercase().next().unwrap_or(c) } else { c } }
    fn set(&self, s: &(Vec<Item>, bool), c: char) -> bool {
        let hit = |c: char| s.0.iter().any(|i| match i { Item::Range(a, b) => *a <= c && c <= *b, Item::Class(k) => class(*k, c) });
        (hit(c) || self.flags & I != 0 && (hit(self.fold(c)) || c.to_uppercase().any(hit))) != s.1
    }
    /// The slots (start and end of every group, usize::MAX when unset) of a match starting at `pos`; `not_empty`: refuse an empty one.
    fn at(&self, vm: &mut Vm, t: &str, pos: usize, not_empty: bool, full: bool) -> Res<Option<Vec<usize>>> {
        let mut slots = vec![usize::MAX; 2 * self.groups + self.marks];
        slots[0] = pos;
        Ok(self.run(vm, t, 0, pos, &mut slots, not_empty, full, true)?.map(|e| { slots[1] = e; slots }))
    }
    fn run(&self, vm: &mut Vm, t: &str, pc: usize, pos: usize, slots: &mut Vec<usize>, not_empty: bool, full: bool, top: bool) -> Res<Option<usize>> {
        enum Undo { Go(usize, usize), Slot(usize, usize) }
        let (mut pc, mut p, mut st, mut n) = (pc, pos, vec![], 0u32);
        let marks = 2 * self.groups;
        loop {
            n += 1;
            if n & 4095 == 0 { vm.tick(4096)?; if st.len() > 4_000_000 { raise!("MemoryError", "pattern {} needs too much backtracking on this text", crate::fmt::str_repr(&self.text)); } }
            let next = || t[p..].chars().next();
            let ok = match &self.code[pc] {
                Ins::Char(c) => match next() { Some(d) if d == *c || self.flags & I != 0 && self.fold(d) == self.fold(*c) => { p += d.len_utf8(); true } _ => false },
                Ins::Any => match next() { Some(d) if d != '\n' || self.flags & S != 0 => { p += d.len_utf8(); true } _ => false },
                Ins::Set(s) => match next() { Some(d) if self.set(s, d) => { p += d.len_utf8(); true } _ => false },
                Ins::Split(a, b) => { st.push(Undo::Go(*b, p)); pc = *a; continue; }
                Ins::Jmp(a) => { pc = *a; continue; }
                Ins::Save(i) => { st.push(Undo::Slot(*i, slots[*i])); slots[*i] = p; true }
                Ins::Mark(i) => { let i = marks + i; st.push(Undo::Slot(i, slots[i])); slots[i] = p; true }
                Ins::Moved(i) => slots[marks + i] != p,
                Ins::At(c) => {
                    let word = |c: Option<char>| c.is_some_and(|c| class('w', c));
                    match c {
                        '^' => p == 0 || self.flags & M != 0 && t.as_bytes()[p - 1] == b'\n', 'A' => p == 0, 'Z' => p == t.len(),
                        '$' => p == t.len() || t.as_bytes()[p] == b'\n' && (p + 1 == t.len() || self.flags & M != 0),
                        c => (word(t[..p].chars().next_back()) != word(next())) == (*c == 'b'),
                    }
                }
                Ins::Back(g) => { let (a, b) = (slots[2 * g], slots[2 * g + 1]); if a != usize::MAX && b != usize::MAX && t[p..].starts_with(&t[a..b]) { p += b - a; true } else { false } }
                Ins::Look { neg, back, end } => {
                    let from = match back { None => Some(p), Some(0) => Some(p), Some(w) => t[..p].char_indices().rev().nth(w - 1).map(|x| x.0) };
                    let old = slots.clone();
                    // nesting is bounded by the pattern's own depth limit
                    let hit = match from { Some(f) => self.run(vm, t, pc + 1, f, slots, false, false, false)?.is_some(), None => false };
                    if hit && !*neg { for (i, o) in old.iter().enumerate() { if slots[i] != *o { st.push(Undo::Slot(i, *o)); } } } else { *slots = old; }
                    if hit != *neg { pc = *end; continue; }
                    false
                }
                Ins::Done => if top && (not_empty && p == pos || full && p < t.len()) { false } else { return Ok(Some(p)); },
            };
            if ok { pc += 1; continue; }
            loop { match st.pop() { None => return Ok(None), Some(Undo::Slot(i, v)) => slots[i] = v, Some(Undo::Go(a, b)) => { pc = a; p = b; break; } } }
        }
    }
    fn search(&self, vm: &mut Vm, t: &str, from: usize, not_empty: bool) -> Res<Option<Vec<usize>>> {
        let first = match self.code[0] { Ins::Char(c) if self.flags & I == 0 => Some(c), _ => None };
        let mut p = from;
        loop {
            if let Some(c) = first { match t[p..].find(c) { Some(i) => p += i, None => return Ok(None) } }
            if let Some(m) = self.at(vm, t, p, not_empty && p == from, false)? { return Ok(Some(m)); }
            match t[p..].chars().next() { Some(c) => p += c.len_utf8(), None => return Ok(None) }
        }
    }
    /// every match in turn; `f` returns false to stop
    fn all(&self, vm: &mut Vm, t: &str, mut f: impl FnMut(&mut Vm, Vec<usize>) -> Res<bool>) -> Res<()> {
        let (mut p, mut empty) = (0, false);
        while let Some(m) = self.search(vm, t, p, empty)? { vm.tick(1)?; p = m[1]; empty = m[0] == m[1]; if !f(vm, m)? { break; } }
        Ok(())
    }
    fn group(&self, v: &Value) -> Res<usize> {
        let g = match v { Value::Str(s) => self.names.iter().find(|n| n.0 == **s).map(|n| n.1), v => v.as_i64().and_then(|i| usize::try_from(i).ok()).filter(|i| *i < self.groups) };
        match g { Some(g) => Ok(g), None => raise!("IndexError", "no such group") }
    }
    fn expand(&self, tpl: &str, m: &[usize], t: &str, o: &mut String) -> Res<()> {
        let mut c = tpl.chars().peekable();
        while let Some(x) = c.next() {
            if x != '\\' { o.push(x); continue; }
            let g = match c.next() {
                Some('n') => { o.push('\n'); continue; } Some('t') => { o.push('\t'); continue; } Some('r') => { o.push('\r'); continue; } Some('\\') => { o.push('\\'); continue; }
                Some(d) if d.is_ascii_digit() => { let mut s = d.to_string(); if let Some(e) = c.next_if(|e| e.is_ascii_digit()) { s.push(e); } Value::Int(s.parse().unwrap()) }
                Some('g') if c.next_if_eq(&'<').is_some() => { let s: String = c.by_ref().take_while(|c| *c != '>').collect(); s.parse().map_or(Value::from(s), Value::Int) }
                Some(d) if !d.is_ascii_alphabetic() => { o.push('\\'); o.push(d); continue; }
                d => raise!("PatternError", "bad escape \\{} in replacement", d.map(String::from).unwrap_or_default()),
            };
            let g = self.group(&g).map_err(|_| Exc::new("PatternError", "invalid group reference in replacement"))?;
            if m[2 * g] != usize::MAX && m[2 * g + 1] != usize::MAX { o.push_str(&t[m[2 * g]..m[2 * g + 1]]); }
        }
        Ok(())
    }
}
struct Match { p: Rc<Prog>, t: Rc<str>, m: Vec<usize> }
fn part(t: &str, m: &[usize], g: usize) -> Option<Value> { if m[2 * g] == usize::MAX || m[2 * g + 1] == usize::MAX { None } else { Some(Value::str(&t[m[2 * g]..m[2 * g + 1]])) } }
fn found(p: &Rc<Prog>, t: &Rc<str>, m: Option<Vec<usize>>) -> Value { m.map_or(Value::None, |m| Value::host(Match { p: p.clone(), t: t.clone(), m })) }
const MATCH: &[&str] = &["group", "groups", "groupdict", "start", "end", "span", "expand"];
/// a bound method for hosts that implement `method`
fn bound(me: &Value, name: &str) -> Value { let (me, n) = (me.clone(), name.to_string()); Value::native(name, move |vm, a| { let Value::Host(h) = &me else { unreachable!() }; h.method(&me, vm, &n, a) }) }
impl Host for Match {
    fn type_name(&self) -> &str { "re.Match" }
    fn repr(&self) -> String { format!("<re.Match object; span=({}, {}), match={}>", self.pos(0), self.pos(1), crate::fmt::str_repr(&self.t[self.m[0]..self.m[1]])) }
    fn dir(&self) -> Vec<&str> { MATCH.iter().copied().chain(["string", "re", "lastindex"]).collect() }
    fn truth(&self) -> Res<bool> { Ok(true) }
    fn index(&self, _: &Value, _: &mut Vm, k: &Value) -> Res<Value> { Ok(part(&self.t, &self.m, self.p.group(k)?).unwrap_or_default()) }
    fn getattr(&self, me: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        Ok(match name { "string" => Value::Str(self.t.clone()), "re" => Value::host(Pattern(self.p.clone())), "lastindex" => (1..self.p.groups).filter(|g| self.m[2 * g + 1] != usize::MAX).max_by_key(|g| (self.m[2 * g + 1], std::cmp::Reverse(*g))).map_or(Value::None, Value::from), n if MATCH.contains(&n) => bound(me, n), n => return Err(self.no_attr(n)) })
    }
    fn method(&self, _: &Value, _: &mut Vm, name: &str, a: Args) -> Res<Value> {
        let one = |a: Args| -> Res<usize> { let [g] = a.bind("start(group=0)")?; self.p.group(&g) };
        let get = |g: usize| part(&self.t, &self.m, g);
        Ok(match name {
            "group" => { let v = if a.pos.is_empty() { vec![Value::Int(0)] } else { a.pos }; let mut r = v.iter().map(|g| Ok(get(self.p.group(g)?).unwrap_or_default())).collect::<Res<Vec<_>>>()?; if r.len() == 1 { r.pop().unwrap() } else { Value::tuple(r) } }
            "groups" => { let [d] = a.bind("groups(default=None)")?; Value::tuple((1..self.p.groups).map(|g| get(g).unwrap_or(d.clone())).collect()) }
            "groupdict" => { let [v] = a.bind("groupdict(default=None)")?; let mut d = Dict::default(); for (n, g) in &self.p.names { d.set_str(n, get(*g).unwrap_or(v.clone())); } Value::dict(d) }
            "start" => Value::Int(self.pos(2 * one(a)?)), "end" => Value::Int(self.pos(2 * one(a)? + 1)), "span" => { let g = one(a)?; Value::pair(Value::Int(self.pos(2 * g)), Value::Int(self.pos(2 * g + 1))) }
            "expand" => { let [t] = a.bind("expand(template)")?; let mut o = String::new(); self.p.expand(t.text("template")?, &self.m, &self.t, &mut o)?; Value::from(o) }
            _ => return Err(self.no_attr(name)),
        })
    }
}
impl Match { fn pos(&self, i: usize) -> i64 { if self.m[i] == usize::MAX { -1 } else { self.t[..self.m[i]].chars().count() as i64 } } }
struct Pattern(Rc<Prog>);
const PATTERN: &[&str] = &["search", "match", "fullmatch", "findall", "finditer", "split", "sub", "subn"];
impl Host for Pattern {
    fn type_name(&self) -> &str { "re.Pattern" }
    fn repr(&self) -> String { format!("re.compile({})", crate::fmt::str_repr(&self.0.text)) }
    fn dir(&self) -> Vec<&str> { PATTERN.iter().copied().chain(["pattern", "flags", "groups", "groupindex"]).collect() }
    fn truth(&self) -> Res<bool> { Ok(true) }
    fn getattr(&self, me: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        Ok(match name { "pattern" => Value::Str(self.0.text.clone()), "flags" => Value::Int(self.0.flags | 32), "groups" => Value::from(self.0.groups - 1), "groupindex" => { let mut d = Dict::default(); for (n, g) in &self.0.names { d.set_str(n, Value::from(*g)); } Value::dict(d) } n if PATTERN.contains(&n) => bound(me, n), n => return Err(self.no_attr(n)) })
    }
    fn method(&self, _: &Value, vm: &mut Vm, name: &str, a: Args) -> Res<Value> {
        let p = &self.0;
        let text = |v: &Value| -> Res<Rc<str>> { if let Value::Str(s) = v { Ok(s.clone()) } else { raise!("TypeError", "expected a string to match, got '{}'", v.type_name()) } };
        Ok(match name {
            "search" | "match" | "fullmatch" => {
                let [t, from] = a.bind(match name { "search" => "search(string, pos=0)", "match" => "match(string, pos=0)", _ => "fullmatch(string, pos=0)" })?;
                let (t, from) = (text(&t)?, from.int("pos")?.max(0) as usize);
                let from = t.char_indices().nth(from).map_or(t.len(), |c| c.0);
                let m = if name == "search" { p.search(vm, &t, from, false)? } else { p.at(vm, &t, from, false, name == "fullmatch")? };
                found(p, &t, m)
            }
            "findall" => {
                let [t] = a.bind("findall(string)")?;
                let (t, mut o) = (text(&t)?, vec![]);
                p.all(vm, &t, |_, m| { let g = |g| part(&t, &m, g).unwrap_or(Value::str("")); o.push(match p.groups { 1 => g(0), 2 => g(1), n => Value::tuple((1..n).map(g).collect()) }); Ok(true) })?;
                Value::list(o)
            }
            "finditer" => { let [t] = a.bind("finditer(string)")?; let (t, p, mut at) = (text(&t)?, p.clone(), Some((0, false))); Value::iter(move |vm| { let Some((from, empty)) = at else { return Ok(None) }; let m = p.search(vm, &t, from, empty)?; at = m.as_ref().map(|m| (m[1], m[0] == m[1])); Ok(m.map(|m| found(&p, &t, Some(m)))) }) }
            "split" => {
                let [t, max] = a.bind("split(string, maxsplit=0)")?;
                let (t, max) = (text(&t)?, max.int("maxsplit")?);
                let (mut o, mut last, mut n) = (vec![], 0, 0);
                p.all(vm, &t, |_, m| { o.push(Value::str(&t[last..m[0]])); o.extend((1..p.groups).map(|g| part(&t, &m, g).unwrap_or_default())); last = m[1]; n += 1; Ok(n != max) })?;
                o.push(Value::str(&t[last..]));
                Value::list(o)
            }
            "sub" | "subn" => {
                let [r, t, max] = a.bind("sub(repl, string, count=0)")?;
                let (t, max) = (text(&t)?, max.int("count")?);
                let (mut o, mut last, mut n) = (String::new(), 0, 0);
                p.all(vm, &t, |vm, m| {
                    o.push_str(&t[last..m[0]]);
                    last = m[1];
                    if let Value::Str(r) = &r { p.expand(r, &m, &t, &mut o)?; } else { let v = vm.call(&r, vec![found(p, &t, Some(m))])?; o.push_str(v.text("replacement")?); }
                    n += 1;
                    Ok(n != max)
                })?;
                o.push_str(&t[last..]);
                if name == "sub" { Value::from(o) } else { Value::pair(Value::from(o), Value::Int(n)) }
            }
            _ => return Err(self.no_attr(name)),
        })
    }
}
pub(crate) fn module() -> Module {
    let m = Module::new("re");
    for (a, b, v) in [("I", "IGNORECASE", I), ("M", "MULTILINE", M), ("S", "DOTALL", S), ("X", "VERBOSE", X), ("A", "ASCII", 256), ("U", "UNICODE", 32)] { m.set(a, v); m.set(b, v); }
    let known: Rc<RefCell<HashMap<(Rc<str>, i64), Rc<Prog>>>> = Rc::default();
    let get = move |v: &Value, flags: &Value| -> Res<Rc<Prog>> {
        if let Some(p) = v.as_host::<Pattern>() { return Ok(p.0.clone()); }
        let Value::Str(s) = v else { raise!("TypeError", "pattern must be a string or compiled pattern, not '{}'", v.type_name()) };
        let k = (s.clone(), flags.int("flags")?);
        if let Some(p) = known.borrow().get(&k) { return Ok(p.clone()); }
        let p = Rc::new(Prog::new(s, k.1)?);
        let mut c = known.borrow_mut();
        if c.len() > 255 { c.clear(); }
        c.insert(k, p.clone());
        Ok(p)
    };
    let g = get.clone();
    m.func("compile", move |_, a| { let [p, f] = a.bind("compile(pattern, flags=0)")?; Ok(Value::host(Pattern(g(&p, &f)?))) });
    for n in PATTERN {
        let g = get.clone();
        m.func(n, move |vm, mut a| {
            // the pattern comes first, flags last or by name; the rest is the method's own
            let own = match *n { "sub" | "subn" => 4, "split" => 3, _ => 2 };
            let flags = match a.kw.iter().position(|k| &*k.0 == "flags") { Some(i) => a.kw.swap_remove(i).1, None if a.pos.len() > own => a.pos.pop().unwrap(), None => Value::Int(0) };
            if a.pos.is_empty() { raise!("TypeError", "{n}() missing the pattern"); }
            let p = Pattern(g(&a.pos.remove(0), &flags)?);
            p.method(&Value::None, vm, n, a)
        });
    }
    m.pos("escape", 1, 1, |_, a| { let mut o = String::new(); for c in a[0].text("pattern")?.chars() { if "()[]{}?*+-|^$\\.&~# \t\n\r\x0b\x0c".contains(c) { o.push('\\'); } o.push(c); } Ok(Value::from(o)) });
    m
}
