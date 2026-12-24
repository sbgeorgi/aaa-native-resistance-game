//! Win32 telemetry, Job Object cleanup, and process-tree memory accounting.

use std::collections::HashSet;
use std::time::{SystemTime, UNIX_EPOCH};
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::NetworkManagement::IpHelper::{
    GetExtendedTcpTable, MIB_TCP_STATE_ESTAB, MIB_TCP_STATE_TIME_WAIT, TCP_TABLE_OWNER_PID_ALL,
};
use windows_sys::Win32::Networking::WinSock::{AF_INET, AF_INET6};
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

/// `root_pid` and all its descendants.
fn process_tree(root_pid: u32) -> HashSet<u32> {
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
    }
    pids
}

struct TcpRow {
    local: u16,
    remote: u16,
    state: i32,
    pid: u32,
}

/// Every TCP connection of the machine in one address family.
fn tcp_rows(family: u16) -> Option<Vec<TcpRow>> {
    // MIB_TCPROW_OWNER_PID and MIB_TCP6ROW_OWNER_PID as 32-bit words: row length, then where these four are
    let (len, local, remote, state, pid) = if family == AF_INET { (6, 2, 4, 0, 5) } else { (14, 5, 11, 12, 13) };
    let mut buf = vec![0u32; 16 * 1024];
    for _ in 0..5 {
        let mut bytes = (buf.len() * 4) as u32;
        let err = unsafe { GetExtendedTcpTable(buf.as_mut_ptr().cast(), &mut bytes, 0, family as u32, TCP_TABLE_OWNER_PID_ALL, 0) };
        if err == 0 {
            let port = |w: u32| u16::from_be(w as u16);
            let rows = buf[1..].chunks_exact(len).take(buf[0] as usize);
            return Some(rows.map(|r| TcpRow { local: port(r[local]), remote: port(r[remote]), state: r[state] as i32, pid: r[pid] }).collect());
        }
        // too small, or another error: a few more tries do no harm
        buf.resize(bytes as usize / 4 + 4096, 0);
    }
    None
}

/// Whether anyone but this process and its children is connected to one of `ports`, or was since the last call. Windows lists a closed
/// connection for two more minutes (TIME_WAIT), without its owner: `closed` keeps those already counted. Also true if Windows does not tell.
pub fn has_clients(ports: &[u16], closed: &mut HashSet<(u16, u16)>) -> bool {
    let (Some(mut rows), Some(v6)) = (tcp_rows(AF_INET), tcp_rows(AF_INET6)) else { return true };
    rows.extend(v6);
    let own = process_tree(std::process::id());
    // on this machine each connection has two rows, one per end: these are the ends our own processes hold
    let own_ends: HashSet<u16> = rows.iter().filter(|r| own.contains(&r.pid)).map(|r| r.local).collect();
    let open = rows.iter().any(|r| r.state == MIB_TCP_STATE_ESTAB && ports.contains(&r.local) && !own_ends.contains(&r.remote));
    let now: HashSet<_> = rows
        .iter()
        .filter(|r| r.state == MIB_TCP_STATE_TIME_WAIT && (ports.contains(&r.local) || ports.contains(&r.remote)))
        .map(|r| (r.local, r.remote))
        .collect();
    let new = !now.is_subset(closed);
    *closed = now;
    open || new
}

/// Sums WorkingSet and PrivateUsage across `root_pid` and all its descendants.
pub fn sample_process_tree(root_pid: u32) -> ProcTreeMem {
    let mut out = ProcTreeMem::default();
    if root_pid == 0 {
        return out;
    }
    let pids = process_tree(root_pid);
    unsafe {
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
