"""numpy's times for the lines of bench.rs (oracle only; kiln never runs this)."""
import time

import numpy as np

N, K = 1_000_000, 100_000
r = np.random.default_rng(1)
a, b, v, w = r.normal(size=N), r.normal(size=N), r.normal(size=(K, 3)), r.normal(size=(K, 3))
f, ix, mask, p, q, c = a.astype(np.float32), r.integers(0, K, N), a > 0, v[0], w[0], v[:, 0]
row, ln, m, big = v[1], np.linalg.norm(v, axis=1, keepdims=True), r.normal(size=(3, 3)), r.normal(size=(400, 400))

pos, mk, zero, a2 = np.abs(a), a > 0, np.zeros(N, bool), a.copy()
fp, ii, ev, od, xp, fp1 = pos.astype(np.float32), ix - 5000, a[::2], b[::-2], np.linspace(-3, 3, 1000), np.linspace(-3, 3, 1000)


def bump():
    global c
    c += 1e-9


for name, g in [
    ("3-vector a + b", lambda: p + q), ("3-vector norm", lambda: np.linalg.norm(p)), ("1M a + b", lambda: a + b), ("1M a * 2.5 f32", lambda: f * 2.5),
    ("1M sin", lambda: np.sin(a)), ("1M exp", lambda: np.exp(a)), ("1M tanh", lambda: np.tanh(a)), ("1M arctan2", lambda: np.arctan2(a, b)),
    ("1M a % 1.0", lambda: a % 1.0), ("1M sum", lambda: a.sum()), ("100kx3 v[:, 0] += 1e-9", bump), ("100kx3 v - row", lambda: v - row),
    ("100kx3 v / len[:, None]", lambda: v / ln), ("100kx3 sum(axis=1)", lambda: v.sum(axis=1)), ("100kx3 sum(axis=0)", lambda: v.sum(axis=0)),
    ("100kx3 min(axis=0)", lambda: v.min(axis=0)), ("100kx3 norm(axis=1)", lambda: np.linalg.norm(v, axis=1)), ("100kx3 cross", lambda: np.cross(v, w)),
    ("100kx3 v @ m", lambda: v @ m), ("100kx3 v[1M idx]", lambda: v[ix]), ("1M a[mask]", lambda: a[mask]), ("1M sort", lambda: np.sort(a)),
    ("1M argsort", lambda: np.argsort(a, kind="stable")), ("1M cumsum", lambda: np.cumsum(a)), ("400x400 matmul", lambda: big @ big),
    ('1M sqrt', lambda: np.sqrt(pos)),
    ('1M cos', lambda: np.cos(a)),
    ('1M tan', lambda: np.tan(a)),
    ('1M log', lambda: np.log(pos)),
    ('1M log f32', lambda: np.log(fp)),
    ('1M exp f32', lambda: np.exp(f)),
    ('1M floor', lambda: np.floor(a)),
    ('1M abs', lambda: np.abs(a)),
    ('1M round(a, 3)', lambda: np.round(a, 3)),
    ('1M a ** 2', lambda: a ** 2),
    ('1M pos ** 1.7', lambda: pos ** 1.7),
    ('1M a / b', lambda: a / b),
    ('1M a // 0.3', lambda: a // 0.3),
    ('1M hypot', lambda: np.hypot(a, b)),
    ('1M maximum', lambda: np.maximum(a, b)),
    ('1M a > b', lambda: a > b),
    ('1M a[::2] + b[::-2]', lambda: ev + od),
    ('1M i64 * i64', lambda: ii * ii),
    ('1M i64 // 7', lambda: ii // 7),
    ('1M i64 % 7', lambda: ii % 7),
    ('1M clip', lambda: np.clip(a, -0.5, 0.5)),
    ('1M where', lambda: np.where(mk, a, b)),
    ('1M astype f32', lambda: a.astype(np.float32)),
    ('1M astype i32', lambda: a.astype(np.int32)),
    ('1M copy of .T', lambda: v.T.copy()),
    ('1M sum f32', lambda: f.sum()),
    ('1M max', lambda: a.max()),
    ('1M argmax', lambda: a.argmax()),
    ('1M std', lambda: a.std()),
    ('1M any', lambda: zero.any()),
    ('1M count_nonzero', lambda: np.count_nonzero(mk)),
    ('1M median', lambda: np.median(a)),
    ('1M nonzero', lambda: np.nonzero(mk)),
    ('1M a[mask] = 0', lambda: a2.__setitem__(mk, 0)),
    ('1M a[idx] = b', lambda: a2.__setitem__(ix, b)),
    ('1M add.at', lambda: np.add.at(a2, ix, b)),
    ('1M bincount', lambda: np.bincount(ix)),
    ('1M concatenate', lambda: np.concatenate([a, b])),
    ('1M diff', lambda: np.diff(a)),
    ('1M gradient', lambda: np.gradient(a)),
    ('1M repeat 2', lambda: np.repeat(a, 2)),
    ('1M roll', lambda: np.roll(a, 7)),
    ('1M interp', lambda: np.interp(a, xp, fp1)),
    ('1M searchsorted', lambda: np.searchsorted(xp, a)),
    ('1M unique i64', lambda: np.unique(ix, return_index=True, return_inverse=True, return_counts=True)),
    ('1M linspace', lambda: np.linspace(0, 1, N)),
    ('1M arange', lambda: np.arange(N)),
    ('1M isclose', lambda: np.isclose(a, b)),
    ('1M meshgrid 1000x1000', lambda: np.meshgrid(xp, xp)),
    ('1M einsum ij,ij->i', lambda: np.einsum("ij,ij->i", v, w)),
    ("1M rng.random", lambda: r.random(N)), ("1M rng.normal", lambda: r.normal(0, 1, N)), ("1M rng.integers(100)", lambda: r.integers(0, 100, N)),
]:
    best, runs, start = 1e9, 0, time.perf_counter()
    while runs < 5 or (time.perf_counter() - start < 0.3 and runs < 200_000):
        t = time.perf_counter()
        g()
        best = min(best, time.perf_counter() - t)
        runs += 1
    print(f"{name:<34} {best * 1e6:>10.3f} us")
