//! Win32 telemetry, Job Object cleanup, and process-tree memory accounting.

use std::collections::HashSet;
use std::time::{SystemTime, UNIX_EPOCH};
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX};
use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows_sys::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA,
    PROCESS_TERMINATE, PROCESS_VM_READ,
};

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Copy, Default)]
pub struct ProcTreeMem {
    pub proc_count: u32,
    pub ws_mb: u64,
    pub priv_mb: u64,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct SysMem {
    pub avail_phys_mb: u64,
    pub total_phys_mb: u64,
    pub free_commit_mb: u64,
    pub self_rss_mb: u64,
    pub self_priv_mb: u64,
}

pub fn sample_sysmem() -> SysMem {
    let mut sm = SysMem::default();
    unsafe {
        let mut ms: MEMORYSTATUSEX = std::mem::zeroed();
        ms.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        if GlobalMemoryStatusEx(&mut ms) != 0 {
            sm.avail_phys_mb = ms.ullAvailPhys >> 20;
            sm.total_phys_mb = ms.ullTotalPhys >> 20;
            sm.free_commit_mb = ms.ullAvailPageFile >> 20;
        }
        let mut pmc: PROCESS_MEMORY_COUNTERS_EX = std::mem::zeroed();
        pmc.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        if K32GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut pmc as *mut _ as *mut _,
            std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
        ) != 0
        {
            sm.self_rss_mb = (pmc.WorkingSetSize as u64) >> 20;
            sm.self_priv_mb = (pmc.PrivateUsage as u64) >> 20;
        }
    }
    sm
}

/// Sums WorkingSet and PrivateUsage across `root_pid` and all its descendants.
pub fn sample_process_tree(root_pid: u32) -> ProcTreeMem {
    let mut out = ProcTreeMem::default();
    if root_pid == 0 {
        return out;
    }
    let mut pids = HashSet::new();
    pids.insert(root_pid);
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap != INVALID_HANDLE_VALUE && !snap.is_null() {
            let mut entries = Vec::new();
            let mut pe: PROCESSENTRY32W = std::mem::zeroed();
            pe.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            if Process32FirstW(snap, &mut pe) != 0 {
                loop {
                    entries.push((pe.th32ProcessID, pe.th32ParentProcessID));
                    if Process32NextW(snap, &mut pe) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
            let mut changed = true;
            while changed {
                changed = false;
                for &(pid, ppid) in &entries {
                    if pids.contains(&ppid) && pids.insert(pid) {
                        changed = true;
                    }
                }
            }
        }
        let mut ws_bytes = 0u64;
        let mut priv_bytes = 0u64;
        let mut alive = 0u32;
        for pid in pids {
            let mut hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
            if hp.is_null() {
                hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            }
            if !hp.is_null() {
                let mut pmc: PROCESS_MEMORY_COUNTERS_EX = std::mem::zeroed();
                pmc.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
                if K32GetProcessMemoryInfo(
                    hp,
                    &mut pmc as *mut _ as *mut _,
                    std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
                ) != 0
                {
                    ws_bytes += pmc.WorkingSetSize as u64;
                    priv_bytes += pmc.PrivateUsage as u64;
                    alive += 1;
                }
                CloseHandle(hp);
            }
        }
        out.proc_count = alive;
        out.ws_mb = ws_bytes >> 20;
        out.priv_mb = priv_bytes >> 20;
    }
    out
}

/// Win32 Job Object configured with KILL_ON_JOB_CLOSE so child trees die cleanly on exit.
pub struct JobGuard {
    handle: HANDLE,
}

unsafe impl Send for JobGuard {}
unsafe impl Sync for JobGuard {}

impl JobGuard {
    pub fn new() -> Option<Self> {
        unsafe {
            let h = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if h.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                h,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if ok == 0 {
                CloseHandle(h);
                return None;
            }
            Some(Self { handle: h })
        }
    }

    pub fn assign_pid(&self, pid: u32) {
        if pid == 0 {
            return;
        }
        unsafe {
            let hp = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
            if !hp.is_null() {
                AssignProcessToJobObject(self.handle, hp);
                CloseHandle(hp);
            }
        }
    }
}

impl Drop for JobGuard {
    fn drop(&mut self) {
        unsafe {
            if !self.handle.is_null() {
                CloseHandle(self.handle);
            }
        }
    }
}
