//! Compiler and runner. Nodes that one kernel call computes together become one instruction; the order keeps few values alive;
//! registers are reused, and the batch shrinks when a program needs so many that they would leave L1.
use crate::kern::{self, Arg, Dst};
use crate::{Graph, Id, In, Node, Op, Shared};
use base::{par, simd::F8};
use std::cell::Cell;
use std::collections::HashMap;

/// bytes of registers a batch may touch; half of a 32 KB L1 is left for inputs and tables
const L1: usize = 20 << 10;
/// F8s in a full batch: 256 lanes
const BATCH: usize = 32;

/// `dst`: range in Program::dst. Operands are slots: registers, then constants, then inputs.
struct Ins { op: Op, a: [u32; 3], dst: (u32, u32) }

/// Compiled outputs of a [`Graph`]. Immutable and shareable between threads; keeps the tables and images it needs alive.
pub struct Program {
    ins: Vec<Ins>,
    dst: Vec<(u8, u32)>,
    consts: Vec<F8>,
    inputs: Vec<In>,
    outs: Vec<u32>,
    regs: usize,
    batch: usize,
    grain: usize,
    res: Shared,
}

/// nodes computed by one kernel call
struct Unit { op: Op, a: [Id; 3], members: Vec<(u8, Id)>, kids: Vec<u32>, need: usize }

#[derive(Default)]
struct Scratch { f: Vec<F8>, slots: Vec<Arg>, dst: Vec<Dst> }
thread_local! { static SCRATCH: Cell<Scratch> = Cell::default(); }

struct Out(*mut f32);
// SAFETY: tasks write disjoint ranges of the output columns
unsafe impl Sync for Out {}

impl Program {
    /// Compiles the outputs; the same node may appear more than once. Panics on a node that is not in the graph.
    pub fn new(g: &Graph, outs: &[Id]) -> Program {
        assert!(outs.iter().all(|&o| (o as usize) < g.nodes.len()), "field: an output is a node of another graph");
        let live = g.live(outs);
        let mut units: Vec<Unit> = vec![];
        let mut unit_of = vec![u32::MAX; g.nodes.len()];
        let mut by_key: HashMap<(Op, [Id; 3]), u32> = HashMap::new();
        for (i, n) in g.nodes.iter().enumerate() {
            let (true, Node::Op(op, a)) = (live[i], n) else { continue };
            let (op, ch) = op.family();
            let u = *by_key.entry((op, *a)).or_insert_with(|| {
                let mut kids: Vec<u32> = a.iter().map(|&x| unit_of[x as usize]).filter(|&u| u != u32::MAX).collect();
                // the argument that needs most registers first, while none of the others is held (Sethi-Ullman)
                kids.sort_by_key(|&u| (usize::MAX - units[u as usize].need, u));
                kids.dedup();
                let need = kids.iter().enumerate().map(|(k, &u)| units[u as usize].need + k).max().unwrap_or(1);
                units.push(Unit { op, a: *a, members: vec![], kids, need });
                units.len() as u32 - 1
            });
            units[u as usize].members.push((ch, i as Id));
            unit_of[i] = u;
        }

        // depth first with an explicit stack: scripts build chains thousands of nodes deep
        let (mut order, mut seen, mut stack) = (vec![], vec![false; units.len()], vec![]);
        for &o in outs {
            let u = unit_of[o as usize];
            if u != u32::MAX && !seen[u as usize] { seen[u as usize] = true; stack.push((u, 0)); }
            while let Some((u, k)) = stack.pop() {
                match units[u as usize].kids.get(k) {
                    None => order.push(u),
                    Some(&c) => {
                        stack.push((u, k + 1));
                        if !seen[c as usize] { seen[c as usize] = true; stack.push((c, 0)); }
                    }
                }
            }
        }

        let mut uses = vec![0u32; g.nodes.len()];
        for u in &units { for &x in &u.a[..u.op.arity()] { uses[x as usize] += 1; } }
        for &o in outs { uses[o as usize] += 1; }
        // slots of constants and inputs get their offsets once the register count is known
        const CONST: u32 = 1 << 30;
        const INPUT: u32 = 2 << 30;
        let (mut slot, mut consts, mut inputs) = (vec![0u32; g.nodes.len()], vec![], vec![]);
        for (i, n) in g.nodes.iter().enumerate().filter(|x| live[x.0]) {
            match n {
                Node::Const(v) => { slot[i] = CONST + consts.len() as u32; consts.push(F8::splat(*v)); }
                Node::In(x) => { slot[i] = INPUT + inputs.len() as u32; inputs.push(x.clone()); }
                Node::Op(..) => {}
            }
        }
        let (mut free, mut regs) = (vec![], 0u32);
        let (mut ins, mut dst) = (vec![], vec![]);
        for &u in &order {
            let u = &units[u as usize];
            let n = u.op.arity();
            // unused argument places repeat a used one, so every slot is valid
            let a = u.a.map(|x| slot[x as usize]);
            for &x in &u.a[..n] {
                uses[x as usize] -= 1;
                if uses[x as usize] == 0 && slot[x as usize] < CONST { free.push(slot[x as usize]); }
            }
            let from = dst.len() as u32;
            for &(ch, i) in &u.members {
                slot[i as usize] = free.pop().unwrap_or_else(|| { regs += 1; regs - 1 });
                dst.push((ch, slot[i as usize]));
            }
            ins.push(Ins { op: u.op, a, dst: (from, dst.len() as u32) });
        }
        let place = |s: u32| if s >= INPUT { s - INPUT + regs + consts.len() as u32 } else if s >= CONST { s - CONST + regs } else { s };
        for i in &mut ins { i.a = i.a.map(place); }
        let outs: Vec<u32> = outs.iter().map(|&o| place(slot[o as usize])).collect();

        let regs = regs as usize;
        let fit = L1 / 32 / regs.max(1);
        let batch = if fit >= BATCH { BATCH } else { 1 << fit.max(4).ilog2() };
        // tasks of about 100 us
        let cost: f32 = 0.05 * outs.len() as f32 + ins.iter().map(|i| ns_per_lane(i.op)).sum::<f32>();
        let grain = ((100_000.0 / cost.max(0.01)) as usize).div_ceil(batch * 8) * batch * 8;
        Program { ins, dst, consts, inputs, outs, regs, batch, grain, res: g.res.clone() }
    }
    /// the columns `eval` wants, in order; only inputs the outputs depend on
    pub fn inputs(&self) -> &[In] { &self.inputs }
    /// number of instructions, registers, and lanes in a batch
    pub fn stats(&self) -> (usize, usize, usize) { (self.ins.len(), self.regs, self.batch * 8) }

    /// Computes n samples. `cols[i]` holds `inputs()[i]`: n values, or 1 value that holds for all samples (Time, a piece id). Every
    /// `out` needs room for n. Large n is split over the pool; small calls stay on this thread.
    pub fn eval(&self, cols: &[&[f32]], n: usize, out: &mut [&mut [f32]]) {
        assert!(cols.len() == self.inputs.len(), "field: eval got {} input columns, the program reads {:?}", cols.len(), self.inputs);
        for (c, i) in cols.iter().zip(&self.inputs) { assert!(c.len() >= n || c.len() == 1, "field: input {i:?} has {} values, need {n} or 1", c.len()); }
        assert!(out.len() == self.outs.len(), "field: eval got {} output columns, the program makes {}", out.len(), self.outs.len());
        for (k, o) in out.iter().enumerate() { assert!(o.len() >= n, "field: output {k} has room for {} values, need {n}", o.len()); }
        if n == 0 { return; }
        let ptr: Vec<Out> = out.iter_mut().map(|o| Out(o.as_mut_ptr())).collect();
        par::each(n.div_ceil(self.grain), |c| {
            let mut s = SCRATCH.take();
            // SAFETY: lengths were checked above, and tasks cover disjoint sample ranges
            unsafe { self.part(cols, n, c * self.grain, n.min((c + 1) * self.grain), &ptr, &mut s) };
            SCRATCH.set(s);
        });
    }

    unsafe fn part(&self, cols: &[&[f32]], n: usize, from: usize, to: usize, out: &[Out], s: &mut Scratch) {
        let lanes = self.batch * 8;
        // registers, then one padded batch for each input
        let size = (self.regs + cols.len()) * self.batch;
        if s.f.len() < size { s.f.resize(size, F8::zero()); }
        let regs = s.f.as_mut_ptr();
        let pad = regs.add(self.regs * self.batch);
        let reg = |r: usize| regs.add(r * self.batch);
        s.slots.clear();
        s.slots.extend((0..self.regs).map(|r| Arg { p: reg(r), step: 1 }));
        s.slots.extend(self.consts.iter().map(|c| Arg { p: c, step: 0 }));
        let first_in = s.slots.len();
        for (k, c) in cols.iter().enumerate() {
            let p = pad.add(k * self.batch);
            let one = c.len() == 1 && n > 1;
            if one { *p = F8::splat(c[0]); }
            s.slots.push(Arg { p, step: !one as usize });
        }
        s.dst.clear();
        s.dst.extend(self.dst.iter().map(|&(ch, r)| (ch, reg(r as usize))));

        let mut at = from;
        while at < to {
            let len = lanes.min(to - at);
            for (k, c) in cols.iter().enumerate() {
                let slot = &mut s.slots[first_in + k];
                if slot.step == 0 { continue; }
                if len % 8 == 0 { slot.p = c.as_ptr().add(at) as *const F8; continue; }
                // the last few samples: the kernels read whole F8s, so give them a padded copy
                let p = std::slice::from_raw_parts_mut(pad.add(k * self.batch) as *mut f32, len.next_multiple_of(8));
                p[..len].copy_from_slice(&c[at..at + len]);
                p[len..].fill(c[at + len - 1]);
                slot.p = p.as_ptr() as *const F8;
            }
            for i in &self.ins {
                kern::run(i.op, &self.res, i.a.map(|x| s.slots[x as usize]), &s.dst[i.dst.0 as usize..i.dst.1 as usize], len.div_ceil(8));
            }
            for (o, &x) in out.iter().zip(&self.outs) {
                let (a, o) = (s.slots[x as usize], std::slice::from_raw_parts_mut(o.0.add(at), len));
                if a.step == 0 { o.fill(*(a.p as *const f32)) } else { o.copy_from_slice(std::slice::from_raw_parts(a.p as *const f32, len)) }
            }
            at += len;
        }
    }
}
/// rough cost, only used to size tasks
fn ns_per_lane(op: Op) -> f32 {
    match op {
        Op::Noise(_) => 3.0,
        Op::Fbm(f) | Op::Ridged(f) => 3.0 * (f.detail + 1.0),
        Op::Cells(_) => 25.0,
        Op::Image { .. } => 10.0,
        Op::Ramp { .. } | Op::Lookup { .. } | Op::Pow | Op::Atan2 | Op::Exp | Op::Ln | Op::Sin | Op::Cbrt | Op::Log1p | Op::Expm1 | Op::Sinh | Op::Cosh | Op::Fmod | Op::Hash { .. } => 1.0,
        _ => 0.1,
    }
}
