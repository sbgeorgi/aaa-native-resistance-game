//! What the scheduler and the reports need from the OS.
#[cfg(windows)]
mod imp {
    #[repr(C)] #[derive(Default)]
    struct Pmc { cb: u32, faults: u32, peak_ws: usize, ws: usize, qpp: usize, qp: usize, qpn: usize, qn: usize, pagefile: usize, peak_pagefile: usize }
    #[repr(C)] #[derive(Default)]
    struct Msx { len: u32, load: u32, total: u64, avail: u64, tp: u64, ap: u64, tv: u64, av: u64, ave: u64 }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn K32GetProcessMemoryInfo(h: isize, p: *mut Pmc, cb: u32) -> i32;
        fn GlobalMemoryStatusEx(m: *mut Msx) -> i32;
    }
    pub fn peak() -> usize {
        let mut p = Pmc { cb: std::mem::size_of::<Pmc>() as u32, ..Default::default() };
        unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut p, p.cb) };
        p.peak_ws
    }
    pub fn avail() -> usize {
        let mut m = Msx { len: std::mem::size_of::<Msx>() as u32, ..Default::default() };
        unsafe { GlobalMemoryStatusEx(&mut m) };
        m.avail as usize
    }
}
#[cfg(not(windows))]
mod imp {
    fn kb(file: &str, key: &str) -> usize {
        std::fs::read_to_string(file).ok().and_then(|s| s.lines().find(|l| l.starts_with(key))?.split_whitespace().nth(1)?.parse().ok()).unwrap_or(0) * 1024usize
    }
    pub fn peak() -> usize { kb("/proc/self/status", "VmHWM:") }
    pub fn avail() -> usize { kb("/proc/meminfo", "MemAvailable:") }
}
/// peak resident bytes of this process
pub fn peak_mem() -> usize { imp::peak() }
/// physical bytes the machine has free now
pub fn avail_mem() -> usize { imp::avail() }
#[test]
fn reads_something() { assert!(peak_mem() > 1 << 20 && avail_mem() > 1 << 20); }
