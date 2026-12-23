//! Length-limited Huffman code lengths by package-merge (Larmore & Hirschberg 1990), used by deflate and JPEG.

/// Code length per symbol, 0 for unused, none above `max`. Always a complete code: fewer than two used symbols are padded to two.
pub fn lengths(freq: &[u32], max: usize) -> Vec<u8> {
    let mut s: Vec<(u64, usize)> = freq.iter().enumerate().filter(|f| *f.1 > 0).map(|(i, &f)| (f as u64, i)).collect();
    for i in 0..freq.len() {
        if s.len() >= 2 { break; }
        if freq[i] == 0 { s.push((1, i)); }
    }
    s.sort_unstable();
    let n = s.len();
    // per level, which entries of the merged list are leaves (the rest are pairs from the level below)
    let mut levels = vec![vec![true; n]];
    let mut prev: Vec<u64> = s.iter().map(|x| x.0).collect();
    for _ in 1..max {
        let (mut w, mut leaf) = (Vec::with_capacity(2 * n), Vec::with_capacity(2 * n));
        let (mut i, mut j) = (0, 0);
        while i < n || j + 1 < prev.len() {
            let pair = if j + 1 < prev.len() { prev[j] + prev[j + 1] } else { u64::MAX };
            if i < n && s[i].0 <= pair { w.push(s[i].0); leaf.push(true); i += 1; } else { w.push(pair); leaf.push(false); j += 2; }
        }
        levels.push(leaf);
        prev = w;
    }
    let mut len = vec![0u8; freq.len()];
    let mut take = 2 * n - 2;
    for level in levels.iter().rev() {
        let leaves = level[..take].iter().filter(|&&l| l).count();
        for x in &s[..leaves] { len[x.1] += 1; }
        take = 2 * (take - leaves);
    }
    len
}

#[test]
fn limited_and_complete() {
    // Fibonacci weights force the deepest possible tree
    let mut f = vec![1u32, 1];
    for i in 2..30 { f.push(f[i - 1] + f[i - 2]); }
    for max in [7, 15] {
        let l = lengths(&f[..if max == 7 { 19 } else { 30 }], max);
        assert!(l.iter().all(|&x| x as usize <= max && x > 0));
        assert_eq!(l.iter().map(|&x| 1u64 << (max - x as usize)).sum::<u64>(), 1 << max);
    }
    assert_eq!(lengths(&[0, 0, 9], 15), [1, 0, 1]);
    assert_eq!(lengths(&[0, 0, 0], 15), [1, 1, 0]);
}
