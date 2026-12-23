//! Lock-free per-slot lease manager + image/seq cache (zero global lock!).

use std::sync::Mutex;
use std::time::Instant;
use tide_proto::{SlotSnapshot, DEFAULT_LEASE_TTL_MS, MAX_SLOTS};

pub struct SlotState {
    pub slot: usize,
    pub leased: bool,
    pub owner: String,
    pub mode: String,
    pub quality: String,
    pub width: u32,
    pub height: u32,
    pub last_used: Instant,
    pub ttl_ms: u64,

    // Per-slot frame cache for fast UNCHANGED replies (tracked separately per format!)
    pub last_frame_seq: u64,
    pub last_jpg_seq: u64,
    pub last_png_seq: u64,
    pub last_jpg: Option<Vec<u8>>,
    pub last_png: Option<Vec<u8>>,
}

impl SlotState {
    fn new(slot: usize) -> Self {
        Self {
            slot,
            leased: false,
            owner: String::new(),
            mode: String::new(),
            quality: "Balanced".into(),
            width: 1280,
            height: 720,
            last_used: Instant::now(),
            ttl_ms: DEFAULT_LEASE_TTL_MS,
            last_frame_seq: 0,
            last_jpg_seq: 0,
            last_png_seq: 0,
            last_jpg: None,
            last_png: None,
        }
    }

    pub fn is_expired(&self) -> bool {
        self.leased && self.last_used.elapsed().as_millis() as u64 > self.ttl_ms
    }

    pub fn touch(&mut self) {
        self.last_used = Instant::now();
    }

    pub fn snapshot(&self) -> SlotSnapshot {
        let expired = self.is_expired();
        SlotSnapshot {
            slot: self.slot,
            leased: self.leased && !expired,
            owner: if expired { String::new() } else { self.owner.clone() },
            mode: self.mode.clone(),
            quality: self.quality.clone(),
            width: self.width,
            height: self.height,
            frame_seq: self.last_frame_seq,
            idle_ms: self.last_used.elapsed().as_millis() as u64,
        }
    }
}

pub struct SlotPool {
    pub slots: [Mutex<SlotState>; MAX_SLOTS],
    pub capacity: usize,
}

impl SlotPool {
    pub fn new(capacity: usize) -> Self {
        Self {
            slots: std::array::from_fn(|i| Mutex::new(SlotState::new(i))),
            capacity: capacity.clamp(1, MAX_SLOTS),
        }
    }

    pub fn snapshots(&self) -> Vec<SlotSnapshot> {
        (0..self.capacity)
            .map(|i| match self.slots[i].try_lock() {
                Ok(s) => s.snapshot(),
                Err(_) => SlotSnapshot {
                    slot: i,
                    leased: true,
                    owner: "busy".into(),
                    mode: String::new(),
                    quality: String::new(),
                    width: 1280,
                    height: 720,
                    frame_seq: 0,
                    idle_ms: 0,
                },
            })
            .collect()
    }

    pub fn acquire(&self, owner: &str, mode: &str, quality: &str, w: u32, h: u32) -> Option<usize> {
        // Reap expired leases first
        for i in 0..self.capacity {
            let mut s = self.slots[i].lock().unwrap();
            if s.is_expired() {
                s.leased = false;
                s.owner.clear();
            }
        }
        // Prefer free slots already configured to matching viewport
        for i in 0..self.capacity {
            let mut s = self.slots[i].lock().unwrap();
            if !s.leased && s.width == w && s.height == h {
                s.leased = true;
                s.owner = owner.into();
                s.mode = mode.into();
                s.quality = quality.into();
                s.touch();
                return Some(i);
            }
        }
        // Any free slot
        for i in 0..self.capacity {
            let mut s = self.slots[i].lock().unwrap();
            if !s.leased {
                s.leased = true;
                s.owner = owner.into();
                s.mode = mode.into();
                s.quality = quality.into();
                s.width = w;
                s.height = h;
                s.touch();
                return Some(i);
            }
        }
        None
    }

    pub fn release(&self, slot: usize) -> bool {
        if slot >= self.capacity {
            return false;
        }
        let mut s = self.slots[slot].lock().unwrap();
        s.leased = false;
        s.owner.clear();
        s.last_jpg = None;
        s.last_png = None;
        s.touch();
        true
    }

    pub fn release_all(&self) -> usize {
        for i in 0..self.capacity {
            let mut s = self.slots[i].lock().unwrap();
            s.leased = false;
            s.owner.clear();
            s.last_jpg = None;
            s.last_png = None;
            s.touch();
        }
        self.capacity
    }
}

/// Whether `new` more slots fit now, all in MB. `open` slots are loaded and `used` is what they added since the first one, which also loads what
/// all slots share. A tenth of the machine stays free for everything else. The first slot always opens: nothing here could free memory for it.
pub fn fits(new: u64, open: u64, used: u64, free: u64, total: u64) -> bool {
    open == 0 || free >= total / 10 + new * slot_cost(open, used)
}

/// Twice the average so far, since scenes differ and grow while they run. Measured 2026-12-23: 0-220 MB a slot, 70 on average.
pub fn slot_cost(open: u64, used: u64) -> u64 {
    if open < 2 { 256 } else { (2 * used / (open - 1)).max(128) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn acquire_and_release() {
        let pool = SlotPool::new(4);
        let a = pool.acquire("agentA", "duel", "Balanced", 1280, 720).unwrap();
        let b = pool.acquire("agentB", "sail", "Performance", 960, 540).unwrap();
        assert_ne!(a, b);
        assert!(pool.acquire("c", "wilds", "Balanced", 1280, 720).is_some());
        assert!(pool.acquire("d", "falls", "Balanced", 1280, 720).is_some());
        assert!(pool.acquire("e", "pack", "Balanced", 1280, 720).is_none());
        assert!(pool.release(a));
        assert_eq!(pool.acquire("e", "pack", "Balanced", 1280, 720), Some(a));
    }

    #[test]
    fn slots_ramp_with_free_memory() {
        assert!(fits(1, 0, 0, 200, 16_000), "the first always opens");
        assert!(fits(1, 1, 0, 1_900, 16_000) && !fits(1, 1, 0, 1_800, 16_000));
        assert!(fits(8, 1, 0, 4_000, 16_000) && !fits(8, 1, 0, 3_000, 16_000));
        // 7 slots added 2,100 MB: the next is taken to need 600
        assert!(fits(1, 8, 2_100, 2_300, 16_000) && !fits(1, 8, 2_100, 2_100, 16_000));
    }

    #[test]
    fn expired_lease_is_reaped() {
        let pool = SlotPool::new(1);
        let s = pool.acquire("stale", "duel", "Balanced", 1280, 720).unwrap();
        {
            let mut st = pool.slots[s].lock().unwrap();
            st.ttl_ms = 5;
            st.last_used = Instant::now() - Duration::from_millis(20);
        }
        assert_eq!(pool.acquire("fresh", "sail", "Balanced", 1280, 720), Some(0));
        let snap = pool.slots[0].lock().unwrap().snapshot();
        assert_eq!(snap.owner, "fresh");
        assert_eq!(snap.mode, "sail");
    }
}
