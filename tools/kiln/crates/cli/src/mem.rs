//! Who uses how much memory: the global allocator counts large blocks for the asset whose script thread asks for them, and the machine budget
//! is shared between kiln processes through a folder of locked files.
use base::sys;
use std::alloc::{GlobalAlloc, Layout};
use std::fs::File;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicPtr, Ordering::*};
use std::sync::{Arc, Mutex};

/// What one job holds. Counted are blocks from 4 KB up. A block belongs to the job whose thread took it; a pool worker takes them for
/// the job whose loop it helps with. One of a thread without a job belongs to the only running job, or is shared out evenly among several. Jobs are never freed (some 60 bytes each), so a block can name its owner for ever.
pub struct Job {
    held: AtomicIsize,
    peak: AtomicIsize,
    /// bytes from which the job is cancelled
    limit: isize,
    /// the job's `Env::cancel`
    pub cancel: Arc<AtomicBool>,
    pub over: AtomicBool,
    /// its thread was stopped for good inside an allocation that could not be granted
    pub dead: AtomicBool,
}
static ACTIVE: Mutex<Vec<&'static Job>> = Mutex::new(vec![]);
/// the active job when there is exactly one
static SOLE: AtomicPtr<Job> = AtomicPtr::new(std::ptr::null_mut());
static RUNNING: AtomicIsize = AtomicIsize::new(1);
/// bytes that belong to no job in particular
static SHARED: AtomicIsize = AtomicIsize::new(0);
/// the job whose script thread is about to start
static NEXT: AtomicPtr<Job> = AtomicPtr::new(std::ptr::null_mut());

fn active(change: impl FnOnce(&mut Vec<&'static Job>)) {
    let mut l = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
    change(&mut l);
    SOLE.store(if let [j] = l[..] { j as *const Job as *mut Job } else { std::ptr::null_mut() }, Relaxed);
    RUNNING.store(l.len().max(1) as isize, Relaxed);
}
impl Job {
    pub fn new(limit: usize) -> &'static Job {
        Box::leak(Box::new(Job { held: AtomicIsize::new(0), peak: AtomicIsize::new(0), limit: limit.min(isize::MAX as usize / 4) as isize, cancel: Arc::default(), over: AtomicBool::new(false), dead: AtomicBool::new(false) }))
    }
    pub fn peak(&self) -> usize { self.peak.load(Relaxed).max(0) as usize }
    pub fn limit_mb(&self) -> usize { self.limit as usize >> 20 }
    fn add(&self, n: isize) {
        let now = self.held.fetch_add(n, Relaxed) + n + SHARED.load(Relaxed).max(0) / RUNNING.load(Relaxed);
        if now > self.peak.load(Relaxed) {
            self.peak.fetch_max(now, Relaxed);
            if now > self.limit { self.over.store(true, Relaxed); self.cancel.store(true, Relaxed); }
        }
    }
    /// Runs `f` and counts what this thread, and pool workers for it, allocate meanwhile.
    pub fn count<T>(&'static self, f: impl FnOnce() -> T) -> T {
        struct Leave(*const Job, &'static Job);
        impl Drop for Leave {
            fn drop(&mut self) {
                slot::set(self.0);
                active(|l| if let Some(i) = l.iter().position(|j| std::ptr::eq(*j, self.1)) { l.swap_remove(i); });
            }
        }
        active(|l| l.push(self));
        let _back = Leave(slot::get(), self);
        slot::set(self);
        f()
    }
    /// Runs `f`, which starts one script thread through kit, and counts what both threads allocate. A `Repl` made in `f` must have answered
    /// once before `f` returns.
    pub fn track<T>(&'static self, f: impl FnOnce() -> T) -> T {
        self.count(|| {
            let me = self as *const Job as *mut Job;
            // kit makes the script thread itself, so the allocator recognises it by its stack and hands it the job waiting here
            while NEXT.compare_exchange(std::ptr::null_mut(), me, AcqRel, Relaxed).is_err() { std::thread::yield_now(); }
            struct Clear(*mut Job);
            impl Drop for Clear { fn drop(&mut self) { NEXT.compare_exchange(self.0, std::ptr::null_mut(), AcqRel, Relaxed).ok(); } }
            let _clear = Clear(me);
            f()
        })
    }
}

#[cfg(all(windows, target_arch = "x86_64"))]
mod slot {
    //! One pointer per thread. `thread_local!` allocates on this toolchain, which an allocator must not.
    use super::*;
    use std::sync::atomic::AtomicU32;
    #[link(name = "kernel32")]
    extern "system" { fn TlsAlloc() -> u32; fn TlsSetValue(k: u32, p: *const u8) -> i32; }
    static KEY: AtomicU32 = AtomicU32::new(u32::MAX);
    /// marks a thread that was looked at and belongs to no job
    const NOBODY: *const Job = 1 as *const Job;
    const SCRIPT_STACK: usize = 64 << 20;
    pub fn init() {
        // SAFETY: a plain call. Past the first 64 slots, which are read below, jobs simply go uncounted
        let k = unsafe { TlsAlloc() };
        if k < 64 { KEY.store(k, Relaxed); }
    }
    pub fn set(p: *const Job) {
        let k = KEY.load(Relaxed);
        // SAFETY: k came from TlsAlloc
        if k < 64 { unsafe { TlsSetValue(k, if p.is_null() { NOBODY } else { p }.cast()); } }
    }
    /// the job of this thread or null
    #[inline]
    pub fn get() -> *const Job {
        let k = KEY.load(Relaxed);
        if k >= 64 { return std::ptr::null(); }
        let p: *const Job;
        // SAFETY: TlsSlots of the thread's environment block, what TlsGetValue reads for the first 64 keys
        unsafe { std::arch::asm!("mov {p}, gs:[0x1480 + {k} * 8]", k = in(reg) k as u64, p = lateout(reg) p, options(nostack, readonly, preserves_flags)); }
        if p.is_null() { classify() } else if p == NOBODY { std::ptr::null() } else { p }
    }
    #[cold]
    fn classify() -> *const Job {
        let (top, bottom): (usize, usize);
        // SAFETY: StackBase and DeallocationStack of the thread's environment block
        unsafe { std::arch::asm!("mov {a}, gs:[0x08]", "mov {b}, gs:[0x1478]", a = out(reg) top, b = out(reg) bottom, options(nostack, readonly, preserves_flags)); }
        // only `script::with_stack` makes stacks this large, and a job waits in NEXT until its thread is here
        let p: *const Job = if top - bottom >= SCRIPT_STACK { NEXT.swap(std::ptr::null_mut(), AcqRel) } else { std::ptr::null() };
        set(p);
        p
    }
}
#[cfg(not(all(windows, target_arch = "x86_64")))]
mod slot {
    //! shortcut: script threads are not recognised here, so memory is only right for one job at a time; add it when kiln is used off Windows
    use super::Job;
    pub fn init() {}
    pub fn set(_: *const Job) {}
    pub fn get() -> *const Job { std::ptr::null() }
}
/// set in the pointer of a pool worker: what it allocates counts for the job, but it is never stopped, for every job needs it
const HELPER: usize = 2;
/// the job this thread allocates for, or null
#[inline]
fn whose() -> *const Job { (slot::get() as usize & !HELPER) as *const Job }
/// the job this thread belongs to, or null
#[inline]
fn own() -> *const Job { let j = slot::get(); if j as usize & HELPER == 0 { j } else { std::ptr::null() } }
/// call once, first thing in main
pub fn init() {
    slot::init();
    base::par::follow(|| match slot::get() as usize { 0 => 0, j => j | HELPER }, |j| slot::set(j as *const Job));
}

/// The allocator of the binary: `script::Pool` plus the counting.
pub struct Meter;
/// blocks from here on carry a header that names their owner
const BIG: usize = 4096;
/// no block is larger; keeps the sums below from overflowing
const HUGE: usize = isize::MAX as usize / 2;
/// The block with its header in front: 16 bytes, more when the alignment asks for it.
#[inline]
fn framed(l: Layout) -> (Layout, usize) {
    let pad = l.align().max(16);
    // SAFETY: a power of two, and sizes are at most HUGE
    (unsafe { Layout::from_size_align_unchecked(l.size() + pad, pad) }, pad)
}
#[inline]
fn count(j: *const Job, n: isize) {
    // SAFETY: jobs are leaked
    if j.is_null() { SHARED.fetch_add(n, Relaxed); } else { unsafe { (*j).add(n); } }
}
/// A failed allocation aborts the process, all other assets included. The thread of a job stops here instead and the scheduler reports the job;
/// what it holds stays taken until the process ends.
#[cold]
fn stop(j: *const Job) -> ! {
    // SAFETY: jobs are leaked
    unsafe { (*j).over.store(true, Relaxed); (*j).dead.store(true, Release); }
    loop { std::thread::sleep(std::time::Duration::from_secs(3600)); }
}
/// Before `n` more bytes: stops a job's own thread when that is so far over its limit that waiting for the next cancel point would hurt the machine.
#[inline]
fn grant(n: usize) {
    if n < 1 << 20 { return; }
    let j = own();
    // SAFETY: jobs are leaked
    if !j.is_null() && unsafe { let l = (*j).limit; (*j).held.load(Relaxed).saturating_add_unsigned(n) > l + (l / 2).max(256 << 20) } { stop(j); }
}
#[cold]
fn refused() -> *mut u8 { let j = own(); if j.is_null() { std::ptr::null_mut() } else { stop(j) } }
/// Writes the header of a new block of `n` bytes and counts it.
#[inline]
unsafe fn open(p: *mut u8, pad: usize, n: usize) -> *mut u8 {
    if p.is_null() { return refused(); }
    let mut j = whose();
    if j.is_null() { j = SOLE.load(Relaxed); }
    p.cast::<*const Job>().write(j);
    count(j, n as isize);
    p.add(pad)
}
// SAFETY: small blocks go to script::Pool unchanged; large ones too, `pad` bytes longer, with the caller's part behind the header and aligned as asked
unsafe impl GlobalAlloc for Meter {
    #[inline]
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if l.size() < BIG { return script::Pool.alloc(l); }
        if l.size() > HUGE { return refused(); }
        grant(l.size());
        let (f, pad) = framed(l);
        open(script::Pool.alloc(f), pad, l.size())
    }
    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        if l.size() < BIG { return script::Pool.alloc_zeroed(l); }
        if l.size() > HUGE { return refused(); }
        grant(l.size());
        let (f, pad) = framed(l);
        open(script::Pool.alloc_zeroed(f), pad, l.size())
    }
    #[inline]
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        if l.size() < BIG { return script::Pool.dealloc(p, l); }
        let (f, pad) = framed(l);
        let p = p.sub(pad);
        count(p.cast::<*const Job>().read(), -(l.size() as isize));
        script::Pool.dealloc(p, f)
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, size: usize) -> *mut u8 {
        if l.size() < BIG && size < BIG { return script::Pool.realloc(p, l, size); }
        if l.size() < BIG || size < BIG {
            let q = self.alloc(Layout::from_size_align_unchecked(size, l.align()));
            if !q.is_null() { p.copy_to_nonoverlapping(q, l.size().min(size)); self.dealloc(p, l); }
            return q;
        }
        if size > HUGE { return refused(); }
        grant(size.saturating_sub(l.size()));
        let (f, pad) = framed(l);
        let q = script::Pool.realloc(p.sub(pad), f, size + pad);
        if q.is_null() { return refused(); }
        count(q.cast::<*const Job>().read(), size as isize - l.size() as isize);
        q.add(pad)
    }
}

/// What this process has reserved of the machine's memory, visible to other kiln processes as the length in MB of a file only we can lock.
/// The system drops the lock with the process, however it ends.
pub struct Budget { dir: PathBuf, mine: Option<(PathBuf, File)>, mb: usize }
static BUDGET: Mutex<Option<Budget>> = Mutex::new(None);
impl Budget {
    fn open() -> Budget {
        let dir = std::env::temp_dir().join("kiln-budget");
        std::fs::create_dir_all(&dir).ok();
        let p = dir.join(format!("{}.mb", std::process::id()));
        let mine = File::options().create(true).truncate(true).write(true).open(&p).ok().filter(|f| f.try_lock().is_ok()).map(|f| (p, f));
        Budget { dir, mine, mb: 0 }
    }
    /// what living processes hold; files of dead ones are removed
    fn others(&self) -> usize {
        let me = self.mine.as_ref().map(|m| &m.0);
        std::fs::read_dir(&self.dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e == "mb") && Some(p) != me).map(|p| {
            // opened for writing: a file that is just being deleted cannot be opened and counts nothing
            let Ok(f) = File::options().write(true).open(&p) else { return 0 };
            if f.try_lock().is_ok() { drop(f); std::fs::remove_file(&p).ok(); return 0; }
            f.metadata().map_or(0, |m| m.len().min(1 << 24) as usize)
        }).sum()
    }
    /// One process at a time decides. The lock goes with its owner; without the folder every process is on its own.
    fn gate(&self) -> Option<File> { let f = File::options().create(true).truncate(false).write(true).open(self.dir.join("gate")).ok()?; f.lock().ok()?; Some(f) }
    fn put(&mut self, mb: usize) { self.mb = mb; if let Some((_, f)) = &self.mine { f.set_len(mb as u64).ok(); } }
}
/// Reserves memory for the first of `want` that fits, given as (MB, the project's `limits.mem_mb`, 0 = half of what is free), and returns
/// its index. `waited`: long enough; a process that runs nothing then starts its smallest job whatever the others hold.
pub fn reserve(want: &[(usize, usize)], waited: bool) -> Option<usize> {
    let mut g = BUDGET.lock().unwrap_or_else(|e| e.into_inner());
    let b = g.get_or_insert_with(Budget::open);
    let _gate = b.gate();
    let others = b.others();
    let avail = sys::avail_mem() >> 20;
    // what is reserved may not be allocated yet, so it still shows as free
    let half = (avail + others + b.mb) / 2;
    let fits = |&(mb, limit): &(usize, usize)| b.mb + others + mb <= if limit > 0 { limit } else { half } && mb < avail;
    let i = want.iter().position(fits).or_else(|| if b.mb + others == 0 { Some(0) } else if b.mb == 0 && waited { want.len().checked_sub(1) } else { None }).filter(|&i| i < want.len())?;
    let m = b.mb + want[i].0;
    b.put(m);
    Some(i)
}
/// Gives back what `reserve` granted.
pub fn release(mb: usize) {
    if let Some(b) = &mut *BUDGET.lock().unwrap_or_else(|e| e.into_inner()) { let _gate = b.gate(); let m = b.mb.saturating_sub(mb); b.put(m); }
}
/// Removes this process's file; the lock alone would do, this keeps the folder clean.
pub fn leave() { if let Some(b) = &mut *BUDGET.lock().unwrap_or_else(|e| e.into_inner()) { if let Some((p, f)) = b.mine.take() { drop(f); std::fs::remove_file(p).ok(); } } }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blocks_keep_owner_content_and_alignment() {
        init();
        let j = Job::new(1 << 30);
        let kept = j.count(|| {
            let mut v: Vec<u8> = (0..100).collect();
            for n in [4000, 5000, 100000, 4096, 9000] { v.resize(n, 7); v.shrink_to_fit(); assert!((0..100).all(|i| v[i] == i as u8) && v[100..].iter().all(|x| *x == 7)); }
            #[repr(align(64))]
            #[derive(Clone)]
            struct Wide([u8; 64]);
            let w = vec![Wide([3; 64]); 1000];
            assert!(w.as_ptr() as usize % 64 == 0 && w[999].0[63] == 3);
            assert!(vec![0u32; 1 << 20].iter().all(|x| *x == 0));
            v
        });
        if cfg!(all(windows, target_arch = "x86_64")) { assert!(j.held.load(Relaxed) >= 9000 && j.peak() >= 4 << 20, "{} {}", j.held.load(Relaxed), j.peak()); }
        // as a difference: other tests of this binary allocate meanwhile, and the only running job is charged for them
        let (before, size) = (j.held.load(Relaxed), kept.capacity() as isize);
        drop(kept);
        assert!(size >= 4096 && before - j.held.load(Relaxed) >= size, "freed by a thread without a job, still taken off its owner");
    }
    #[test]
    fn a_workers_blocks_count_for_the_job_it_helps() {
        init();
        let (a, b) = (Job::new(1 << 30), Job::new(1 << 30));
        let gate = std::sync::Barrier::new(2);
        std::thread::scope(|s| {
            s.spawn(|| b.count(|| { gate.wait(); gate.wait(); vec![1u8; 8192].len() }));
            a.count(|| {
                gate.wait();
                let all = base::par::map(64, |_| { std::thread::sleep(std::time::Duration::from_millis(1)); vec![0u8; 2 << 20] });
                gate.wait();
                assert_eq!(all.len(), 64);
            });
        });
        if cfg!(all(windows, target_arch = "x86_64")) { assert!(a.peak() >= 128 << 20 && b.peak() < 32 << 20, "{} {}", a.peak(), b.peak()); }
    }
}
