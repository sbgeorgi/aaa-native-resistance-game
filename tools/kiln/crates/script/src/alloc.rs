//! A small-block cache over the system heap. Scripts make and drop a small object every few dozen nanoseconds, about what one Windows heap call costs.
use std::{alloc::{GlobalAlloc, Layout, System}, cell::Cell, ptr::null_mut};

const STEP: usize = 16;
const CLASSES: usize = 32;
/// bytes kept per size: at most 32 times this, 128 MB, on a thread that runs scripts
const KEEP: usize = 4 << 20;
/// Opt in from a binary: `#[global_allocator] static A: script::Pool = script::Pool;`. Only threads that hold a `Vm` cache anything.
/// Blocks up to 512 bytes are aligned to 16.
pub struct Pool;
/// What a thread keeps while it holds a `Vm`
struct Local {
    vms: u32,
    /// bytes the thread took from the system since its first Vm and has not given back; a block freed by another thread is counted there
    held: isize,
    deep: Cell<u32>,
    /// first cached block of every size, and how many more may be cached
    free: [(*mut u8, u32); CLASSES],
}
/// One pointer per thread. `thread_local!` on windows-gnu goes through a lazily made box and an OS call, 10 ns for every access, and the allocator needs two per object.
#[cfg(all(windows, target_arch = "x86_64"))]
mod slot {
    use super::Local;
    use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
    #[link(name = "kernel32")]
    extern "system" { fn TlsAlloc() -> u32; fn TlsFree(k: u32) -> i32; fn TlsGetValue(k: u32) -> *mut u8; fn TlsSetValue(k: u32, p: *mut u8) -> i32; }
    const NONE: u32 = u32::MAX;
    static KEY: AtomicU32 = AtomicU32::new(NONE);
    #[inline(always)]
    pub fn get() -> *mut Local {
        let k = KEY.load(Relaxed);
        if k < 64 {
            let p;
            // SAFETY: the first 64 TLS slots of a thread are the array TlsSlots at 0x1480 of its environment block; TlsGetValue reads the same place
            unsafe { std::arch::asm!("mov {p}, gs:[0x1480 + {k} * 8]", k = in(reg) k as u64, p = lateout(reg) p, options(nostack, readonly, preserves_flags)); }
            return p;
        }
        // SAFETY: k came from TlsAlloc
        if k == NONE { std::ptr::null_mut() } else { unsafe { TlsGetValue(k) as *mut Local } }
    }
    /// false when the process is out of slots: the thread then runs without a cache
    pub fn set(p: *mut Local) -> bool {
        // SAFETY: plain calls; a slot that lost the race to be the one is freed unused
        unsafe {
            if KEY.load(Relaxed) == NONE { let k = TlsAlloc(); if k != NONE && KEY.compare_exchange(NONE, k, Relaxed, Relaxed).is_err() { TlsFree(k); } }
            let k = KEY.load(Relaxed);
            k != NONE && TlsSetValue(k, p as *mut u8) != 0
        }
    }
}
#[cfg(not(all(windows, target_arch = "x86_64")))]
mod slot {
    use super::Local;
    thread_local! { static P: std::cell::Cell<*mut Local> = const { std::cell::Cell::new(std::ptr::null_mut()) }; }
    pub fn get() -> *mut Local { P.get() }
    pub fn set(p: *mut Local) -> bool { P.set(p); true }
}
/// null on a thread without a Vm
#[inline(always)]
fn local() -> *mut Local { slot::get() }
/// what the calling thread holds; 0 unless `Pool` is the global allocator
// SAFETY, for every use of local(): only this thread reaches its Local, which lives as long as the slot points at it, and no reference to it outlasts an expression
pub(crate) fn held() -> usize { let l = local(); if l.is_null() { 0 } else { unsafe { (*l).held.max(0) as usize } } }
/// how many containers are being dropped inside each other on this thread; None without a Vm
#[inline]
pub(crate) fn deep<'a>() -> Option<&'a Cell<u32>> { let l = local(); if l.is_null() { None } else { unsafe { Some(&*&raw const (*l).deep) } } }
unsafe fn count(n: isize) { let l = local(); if !l.is_null() { (*l).held += n; } }
unsafe fn take(l: Layout) -> *mut u8 { count(l.size() as isize); System.alloc(l) }
unsafe fn give(p: *mut u8, l: Layout) { count(-(l.size() as isize)); System.dealloc(p, l) }
/// every small block has its class's full size, so any thread may cache what another one allocated
#[inline(always)]
fn class(l: Layout) -> Option<(usize, Layout)> {
    if l.size() == 0 || l.size() > STEP * CLASSES || l.align() > STEP { return None; }
    let c = (l.size() - 1) / STEP;
    // SAFETY: a non-zero multiple of 16 up to 512, aligned to 16
    Some((c, unsafe { Layout::from_size_align_unchecked((c + 1) * STEP, STEP) }))
}
// SAFETY: blocks come from System with the rounded layout and go back with the same one; a cached block is in one list of one thread and nowhere else; its first word is the list link.
unsafe impl GlobalAlloc for Pool {
    #[inline]
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let Some((c, full)) = class(l) else { return take(l) };
        let t = local();
        if !t.is_null() { let f = &raw mut (*t).free[c]; let (p, n) = *f; if !p.is_null() { *f = (*(p as *mut *mut u8), n + 1); return p; } }
        take(full)
    }
    #[inline]
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        let Some((c, full)) = class(l) else { return give(p, l) };
        let t = local();
        if !t.is_null() { let f = &raw mut (*t).free[c]; let (next, n) = *f; if n > 0 { *(p as *mut *mut u8) = next; *f = (p, n - 1); return; } }
        give(p, full)
    }
    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        if class(l).is_none() { count(l.size() as isize); return System.alloc_zeroed(l); }
        let p = self.alloc(l);
        if !p.is_null() { p.write_bytes(0, l.size()); }
        p
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, size: usize) -> *mut u8 {
        let new = Layout::from_size_align_unchecked(size, l.align());
        match (class(l), class(new)) {
            (None, None) => { let q = System.realloc(p, l, size); if !q.is_null() { count(size as isize - l.size() as isize); } q }
            (Some((a, _)), Some((b, _))) if a == b => p,
            _ => { let q = self.alloc(new); if !q.is_null() { p.copy_to_nonoverlapping(q, l.size().min(size)); self.dealloc(p, l); } q }
        }
    }
}
/// Held by every `Vm`: the last one on a thread gives the cached blocks back.
pub(crate) struct Caching(std::marker::PhantomData<*mut u8>);
const LOCAL: Layout = Layout::new::<Local>();
impl Caching {
    pub(crate) fn new() -> Caching {
        // SAFETY: the Local comes from System, not from the pool that needs it, and is complete before the slot shows it
        unsafe {
            let mut t = local();
            if t.is_null() {
                t = System.alloc(LOCAL) as *mut Local;
                if !t.is_null() { t.write(Local { vms: 0, held: 0, deep: Cell::new(0), free: std::array::from_fn(|c| (null_mut(), (KEEP / STEP / (c + 1)) as u32)) }); if !slot::set(t) { System.dealloc(t as *mut u8, LOCAL); t = null_mut(); } }
            }
            if !t.is_null() { (*t).vms += 1; }
        }
        Caching(std::marker::PhantomData)
    }
}
impl Drop for Caching {
    fn drop(&mut self) {
        let t = local();
        // SAFETY: the lists hold blocks of exactly their class, taken from System; the slot is cleared before the Local goes
        unsafe {
            if t.is_null() { return; }
            (*t).vms -= 1;
            if (*t).vms > 0 { return; }
            slot::set(null_mut());
            for (c, f) in (*t).free.into_iter().enumerate() {
                let mut p = f.0;
                while !p.is_null() { let next = *(p as *mut *mut u8); System.dealloc(p, Layout::from_size_align_unchecked((c + 1) * STEP, STEP)); p = next; }
            }
            System.dealloc(t as *mut u8, LOCAL);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blocks_are_reused_and_returned() {
        let l = Layout::from_size_align(40, 8).unwrap();
        // SAFETY: every block is freed once with the layout it was made with
        unsafe {
            let held = Caching::new();
            let a = Pool.alloc(l);
            assert_eq!(a as usize % 16, 0);
            a.write_bytes(7, 40);
            Pool.dealloc(a, l);
            assert_eq!(Pool.alloc_zeroed(l), a);
            assert_eq!(std::slice::from_raw_parts(a, 40), [0; 40]);
            *a = 9;
            assert_eq!(Pool.realloc(a, l, 48), a);
            let l = Layout::from_size_align(48, 8).unwrap();
            let b = Pool.realloc(a, l, 5000);
            assert_eq!(*b, 9);
            let b = Pool.realloc(b, Layout::from_size_align(5000, 8).unwrap(), 20);
            assert_eq!(*b, 9);
            Pool.dealloc(b, Layout::from_size_align(20, 8).unwrap());
            drop(held);
            assert!(local().is_null());
        }
    }
}
