# run by examples/np_bench.rs here and in CPython; prints "name milliseconds result", best of five
import time
import numpy as np

rng = np.random.default_rng(1)
P = rng.uniform(-1, 1, (200_000, 3))
G = rng.normal(size=(256, 3))
G = G / np.linalg.norm(G, axis=1, keepdims=True)
PERM = np.tile(rng.permutation(256), 3)

def noise(p):
    i = np.floor(p).astype(int)
    f = p - i
    i &= 255
    u = f * f * f * (f * (f * 6 - 15) + 10)
    r = 0
    for c in range(8):
        d = np.array([c >> 2, c >> 1 & 1, c & 1])
        h = PERM[PERM[PERM[i[:, 0] + d[0]] + i[:, 1] + d[1]] + i[:, 2] + d[2]]
        w = np.where(d, u, 1 - u)
        r = r + (G[h] * (f - d)).sum(axis=1) * w[:, 0] * w[:, 1] * w[:, 2]
    return r
def fields():
    x, y, z = P.T
    d = np.sqrt(x * x + y * y) - 0.4 + 0.1 * np.sin(z * 9)
    return np.clip(np.minimum(d, np.abs(z) - 0.8), -0.1, 0.1).sum()
def tubes():
    t = 0
    for k in range(40):
        a = np.linspace(0, 6, 60)
        path = np.stack([np.cos(a), np.sin(a), a * 0.1 + k], axis=1)
        d = np.gradient(path, axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        n = np.cross(d, [0, 0, 1])
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        b = np.cross(d, n)
        s = np.linspace(0, 2 * np.pi, 12, endpoint=False)
        ring = path[:, None] + (n[:, None] * np.cos(s)[:, None] + b[:, None] * np.sin(s)[:, None]) * 0.05
        i = np.arange(59 * 12).reshape(59, 12)
        f = np.concatenate([np.stack([i, np.roll(i, -1, 1), i + 12], -1).reshape(-1, 3), np.stack([np.roll(i, -1, 1), np.roll(i, -1, 1) + 12, i + 12], -1).reshape(-1, 3)])
        t += ring.reshape(-1, 3)[f].mean()
    return t
def small():
    p = np.array([0.0, 0.0, 0.0]); v = np.array([0.1, 0.2, 0.3])
    for i in range(5000):
        p = p + v * 0.01
        v = v - p * 0.01
        p[0] += 0.001
    return p.sum()
def scalars():
    t = 0
    for x in P[:5000]:
        t += x[0] * x[1] - x[2] / 2
    return t
def draws():
    r = np.random.default_rng(5)
    return sum(r.uniform(0.5, 1.5) * r.random() + r.integers(5) for _ in range(5000))
def lists():
    return np.array([(i * 0.5, i, 1.0) for i in range(20000)]).sum()
def grid():
    h = P[:, 0].reshape(400, 500)
    gx, gy = np.gradient(h)
    n = np.stack([-gx, -gy, np.ones_like(h)], axis=-1)
    return (n / np.linalg.norm(n, axis=2, keepdims=True)).sum()
def order():
    x = P[:, 0]
    return np.argsort(x, kind='stable')[::1000].sum() + np.unique(np.round(x, 3)).size + np.interp(x, [-1, 0, 1], [0, 3, 1]).sum()

for f in [lambda: noise(P * 4).sum(), fields, tubes, small, scalars, draws, lists, grid, order]:
    best = 1e9
    for _ in range(5):
        t0 = time.perf_counter()
        r = f()
        best = min(best, time.perf_counter() - t0)
    print(getattr(f, '__name__', 'noise').replace('<lambda>', 'noise'), f'{best * 1000:.3f}', f'{float(r):.8g}')
