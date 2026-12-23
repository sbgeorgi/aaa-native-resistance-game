//! `np.random`: seeded generators only, so that a script gives the same bytes every time.
use crate::{convert::*, host::Nd};
use nd::{DType, Rng};
use script::{Args, Host, Module, Res, Value, Vm};
use std::cell::RefCell;

/// What `np.random.default_rng(seed)` returns.
pub struct Generator(RefCell<Rng>);
const METHODS: [&str; 8] = ["random", "uniform", "normal", "standard_normal", "integers", "choice", "permutation", "shuffle"];

pub(crate) fn module() -> Module {
    let m = Module::new("numpy.random");
    m.func("default_rng", |vm, a| {
        let [seed] = a.bind("default_rng(seed=None)")?;
        if seed.as_host::<Generator>().is_some() { return Ok(seed); }
        if seed.is_none() { raise!("ValueError", "default_rng needs a seed, e.g. default_rng(7): the same script must give the same asset every time"); }
        let one = |i: i64| if i < 0 { raise!("ValueError", "expected non-negative integer") } else { Ok(i as u64) };
        let rng = match seed.as_i64() { Some(i) => Rng::new(one(i)?), None => { let v = ints(vm, &seed)?; Rng::from_ints(&v.into_iter().map(one).collect::<Res<Vec<_>>>()?) } };
        Ok(Value::host(Generator(RefCell::new(rng))))
    });
    for n in ["seed", "rand", "randn", "randint", "random", "random_sample", "uniform", "normal", "choice", "shuffle", "permutation", "RandomState"] {
        m.func(n, move |_, _| raise!("AttributeError", "np.random.{n} uses hidden global state; make a generator: rng = np.random.default_rng(seed), then rng.random, uniform, normal, integers, choice, permutation or shuffle"));
    }
    m
}
/// numpy returns single draws as Python floats
fn draw(a: nd::Array) -> Res<Value> { Ok(if a.ndim() == 0 && a.dtype() == DType::F64 { scalar_value(a.item()?) } else { value(a) }) }

impl Host for Generator {
    fn type_name(&self) -> &str { "Generator" }
    fn repr(&self) -> String { "Generator(PCG64)".into() }
    fn dir(&self) -> Vec<&str> { METHODS.to_vec() }
    fn truth(&self) -> Res<bool> { Ok(true) }
    fn getattr(&self, me: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        if !METHODS.contains(&name) { return Err(self.no_attr(name)); }
        let (me, n) = (me.clone(), name.to_string());
        Ok(Value::native(name, move |vm, a| me.as_host::<Generator>().expect("bound to a generator").method(&me, vm, &n, a)))
    }
    fn method(&self, _: &Value, vm: &mut Vm, name: &str, a: Args) -> Res<Value> {
        let r = &self.0;
        // counts the work before it is done, so that a huge size meets the limit first
        fn size(vm: &mut Vm, v: &Value) -> Res<Option<Vec<usize>>> { let s = crate::convert::size(vm, v)?; vm.tick(1 + s.iter().flatten().fold(1u64, |a, n| a.saturating_mul(*n as u64)) / 256)?; Ok(s) }
        match name {
            "random" => { let [s, d] = a.bind("random(size=None, dtype=None)")?; let s = size(vm, &s)?; draw(r.borrow_mut().random(s.as_deref(), dtype(&d)?.unwrap_or(DType::F64))?) }
            "uniform" => { let [lo, hi, s] = a.bind("uniform(low=0.0, high=1.0, size=None)")?;
                if let (true, Some(lo), Some(hi)) = (s.is_none(), plain(&lo), plain(&hi)) {
                    let (lo, d) = (lo.f64(), hi.f64() - lo.f64());
                    if d >= 0.0 && d.is_finite() { return Ok(Value::Float(lo + d * r.borrow_mut().next_f64())); }
                }
                let (lo, hi, s) = (input(vm, &lo)?, input(vm, &hi)?, size(vm, &s)?); draw(r.borrow_mut().uniform(lo.op(), hi.op(), s.as_deref())?) }
            "normal" => { let [m, sd, s] = a.bind("normal(loc=0.0, scale=1.0, size=None)")?; let (m, sd, s) = (input(vm, &m)?, input(vm, &sd)?, size(vm, &s)?); draw(r.borrow_mut().normal(m.op(), sd.op(), s.as_deref())?) }
            "standard_normal" => { let [s] = a.bind("standard_normal(size=None)")?; let s = size(vm, &s)?; draw(r.borrow_mut().standard_normal(s.as_deref())?) }
            "integers" => {
                let [lo, hi, s, d, end] = a.bind("integers(low, high=None, size=None, dtype=None, endpoint=False)")?;
                let (lo, hi, s, end) = (input(vm, &lo)?, opt_input(vm, &hi)?, size(vm, &s)?, vm.truth(&end)?);
                Ok(value(r.borrow_mut().integers(lo.op(), hi.as_ref().map(In::op), s.as_deref(), dtype(&d)?.unwrap_or(DType::I64), end)?))
            }
            "choice" => {
                let [a, s, rep, p, ax, sh] = a.bind("choice(a, size=None, replace=True, p=None, axis=0, shuffle=True)")?;
                let (s, rep, sh) = (size(vm, &s)?, vm.truth(&rep)?, vm.truth(&sh)?);
                let p = opt_input(vm, &p)?.map(In::arr).transpose()?;
                if let Some(n) = a.as_i64() {
                    if n < 0 || n == 0 && s.is_none() { raise!("ValueError", "a must be a positive integer unless no samples are taken"); }
                    let i = r.borrow_mut().choice_index(n as usize, s.as_deref(), rep, p.as_ref(), sh)?;
                    return Ok(if i.ndim() == 0 { scalar_value(i.item()?) } else { array_value(i) });
                }
                // arrays hold numbers only: from a list of anything else (names, tuples of mixed things) the elements themselves are picked
                if let Value::List(_) | Value::Tuple(_) = &a {
                    let v = vm.collect(&a)?;
                    if v.iter().any(|x| x.as_f64().is_none() && !matches!(x, Value::List(_) | Value::Tuple(_)) && x.as_host::<Nd>().is_none()) {
                        let i = r.borrow_mut().choice_index(v.len(), s.as_deref(), rep, p.as_ref(), sh)?;
                        if i.ndim() > 1 { raise!("ValueError", "choice from a list of {} takes a single size", v[0].type_name()); }
                        let mut got: Vec<Value> = i.to_vec::<i64>().into_iter().map(|k| v[k as usize].clone()).collect();
                        return Ok(if i.ndim() == 0 { got.remove(0) } else { Value::list(got) });
                    }
                }
                let a = to_array(vm, &a)?;
                Ok(value(r.borrow_mut().choice(&a, s.as_deref(), rep, p.as_ref(), int(&ax)? as isize, sh)?))
            }
            "permutation" => {
                let [x, ax] = a.bind("permutation(x, axis=0)")?;
                if let Some(n) = x.as_i64() { vm.tick(1 + n.max(0) as u64 / 256)?; return Ok(array_value(r.borrow_mut().permutation_n(sizes(&[n])?[0]))); }
                let x = to_array(vm, &x)?;
                Ok(array_value(r.borrow_mut().permutation(&x, int(&ax)? as isize)?))
            }
            "shuffle" => {
                let [x, ax] = a.bind("shuffle(x, axis=0)")?;
                if let Some(a) = x.as_host::<Nd>() { r.borrow_mut().shuffle(&a.0, int(&ax)? as isize)?; return Ok(Value::None); }
                let Value::List(l) = &x else { raise!("TypeError", "shuffle changes its argument in place, so it needs an array or a list, not {}", x.type_name()) };
                let n = l.v.borrow().len();
                let order = r.borrow_mut().permutation_n(n).to_vec::<i64>();
                let mut v = l.v.borrow_mut();
                *v = order.into_iter().map(|i| v[i as usize].clone()).collect();
                Ok(Value::None)
            }
            _ => Err(self.no_attr(name)),
        }
    }
}
