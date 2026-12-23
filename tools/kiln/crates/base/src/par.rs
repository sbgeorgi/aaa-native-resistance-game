//! One process-wide thread pool shared by every job. A caller always works on its own loop, so nested loops never deadlock
//! and N assets building at once share the cores instead of oversubscribing them. Results never depend on thread count.
use std::panic::{catch_unwind, resume_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicUsize, Ordering::*};
use std::sync::{Arc, Condvar, Mutex, OnceLock};

struct Loop {
    f: *const (dyn Fn(usize) + Sync),
    n: usize,
    next: AtomicUsize,
    left: Mutex<usize>,
    done: Condvar,
    panic: Mutex<Option<Box<dyn std::any::Any + Send>>>,
    owner: usize,
}
// f outlives the loop: `each` returns only after every claimed index finished, and no index is claimed after that
unsafe impl Send for Loop {}
unsafe impl Sync for Loop {}
impl Loop {
    /// false once nothing is left to claim
    fn step(&self) -> bool {
        let i = self.next.fetch_add(1, Relaxed);
        if i >= self.n { return false; }
        if let Err(p) = catch_unwind(AssertUnwindSafe(|| unsafe { (*self.f)(i) })) { self.panic.lock().unwrap().get_or_insert(p); }
        let mut l = self.left.lock().unwrap();
        *l -= 1;
        if *l == 0 { self.done.notify_all(); }
        true
    }
}
struct Pool { q: Mutex<Vec<Arc<Loop>>>, wake: Condvar }
static POOL: OnceLock<&'static Pool> = OnceLock::new();
static THREADS: AtomicUsize = AtomicUsize::new(0);

/// what a loop belongs to: read where it starts, set on each worker while it helps
type Follow = (fn() -> usize, fn(usize));
static FOLLOW: OnceLock<Follow> = OnceLock::new();
/// Lets the program know for whom a worker works: `get` tells what the calling thread belongs to, `set` gives that to a worker before it
/// helps with the caller's loop, and 0 after. Call once, before the first loop.
pub fn follow(get: fn() -> usize, set: fn(usize)) { FOLLOW.set((get, set)).ok(); }

/// call before the first loop; 0 or never = one per logical core
pub fn set_threads(n: usize) { THREADS.store(n, Relaxed); }
pub fn threads() -> usize {
    match THREADS.load(Relaxed) { 0 => std::thread::available_parallelism().map_or(1, |n| n.get()), n => n }
}
fn pool() -> &'static Pool {
    POOL.get_or_init(|| {
        let p: &'static Pool = Box::leak(Box::new(Pool { q: Mutex::new(vec![]), wake: Condvar::new() }));
        for i in 1..threads() {
            std::thread::Builder::new().name(format!("kiln-{i}")).stack_size(4 << 20).spawn(move || loop {
                let l = {
                    let mut q = p.q.lock().unwrap();
                    loop {
                        q.retain(|l| l.next.load(Relaxed) < l.n);
                        // newest first: finish the inner loops other loops wait on
                        if let Some(l) = q.last() { break l.clone(); }
                        q = p.wake.wait(q).unwrap();
                    }
                };
                let set = FOLLOW.get().map(|f| f.1);
                if let Some(set) = set { set(l.owner); }
                while l.step() {}
                drop(l);
                if let Some(set) = set { set(0); }
            }).expect("cannot start a worker thread");
        }
        p
    })
}

/// runs f(0..n) on the pool; each index should be worth at least ~20 us (use `chunks` for small work). A panic in f resurfaces here.
pub fn each(n: usize, f: impl Fn(usize) + Sync) {
    if n <= 1 || threads() == 1 { return (0..n).for_each(f); }
    let f: &(dyn Fn(usize) + Sync) = &f;
    let f: *const (dyn Fn(usize) + Sync) = unsafe { std::mem::transmute(f) };
    let l = Arc::new(Loop { f, n, next: AtomicUsize::new(0), left: Mutex::new(n), done: Condvar::new(), panic: Mutex::new(None), owner: FOLLOW.get().map_or(0, |f| f.0()) });
    let p = pool();
    p.q.lock().unwrap().push(l.clone());
    p.wake.notify_all();
    while l.step() {}
    let mut left = l.left.lock().unwrap();
    while *left > 0 { left = l.done.wait(left).unwrap(); }
    drop(left);
    p.q.lock().unwrap().retain(|x| !Arc::ptr_eq(x, &l));
    let e = l.panic.lock().unwrap().take();
    if let Some(e) = e { resume_unwind(e); }
}
struct Ptr<T>(*mut T);
unsafe impl<T: Send> Sync for Ptr<T> {}
impl<T> Ptr<T> { fn at(&self, i: usize) -> *mut T { unsafe { self.0.add(i) } } }

/// f(0..n) collected in index order
pub fn map<T: Send>(n: usize, f: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let mut v: Vec<Option<T>> = (0..n).map(|_| None).collect();
    let p = Ptr(v.as_mut_ptr());
    each(n, |i| unsafe { *p.at(i) = Some(f(i)) });
    v.into_iter().map(|x| x.unwrap()).collect()
}
/// splits data into pieces of `size` (last may be short) and runs f(piece_index, piece) on the pool
pub fn chunks<T: Send>(data: &mut [T], size: usize, f: impl Fn(usize, &mut [T]) + Sync) {
    let (len, p, size) = (data.len(), Ptr(data.as_mut_ptr()), size.max(1));
    each(len.div_ceil(size), |i| { let a = i * size; f(i, unsafe { std::slice::from_raw_parts_mut(p.at(a), size.min(len - a)) }) });
}
/// fills a new Vec of n elements with f(index), `grain` indices per task
pub fn fill<T: Send + Clone + Default>(n: usize, grain: usize, f: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let mut v = vec![T::default(); n];
    chunks(&mut v, grain, |c, s| for (k, e) in s.iter_mut().enumerate() { *e = f(c * grain.max(1) + k) });
    v
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nested_loops_finish_in_order() {
        let v = map(64, |i| map(50, |j| i * j).iter().sum::<usize>());
        assert!(v.iter().enumerate().all(|(i, &s)| s == i * 1225));
        assert_eq!(fill(1000, 7, |i| i), (0..1000).collect::<Vec<_>>());
    }
    #[test]
    fn panics_come_back_and_the_pool_survives() {
        assert!(catch_unwind(|| each(100, |i| assert!(i != 57))).is_err());
        assert_eq!(map(10, |i| i).len(), 10);
    }
    #[test]
    fn many_callers() {
        std::thread::scope(|s| for _ in 0..8 { s.spawn(|| for _ in 0..200 { assert_eq!(map(33, |i| i).iter().sum::<usize>(), 528) }); });
    }
}
