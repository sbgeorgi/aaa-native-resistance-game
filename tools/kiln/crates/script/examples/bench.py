# run by examples/script_bench.rs here and in CPython; prints "name milliseconds", best of five
import time, math

def loop(n=1_000_000):
    s = 0
    for i in range(n):
        s += i * 2 % 7
    return s
def floats(n=600_000):
    x, y = 0.5, 0.25
    for i in range(n):
        x = x * 1.0001 + y * 0.5 - 0.1
        y = y - x * 0.001 if x > 1.0 else y + 0.001
    return x + y
def whiles(n=600_000):
    i = c = 0
    while i < n:
        if i & 1 and i % 3 == 0:
            c += 1
        i += 1
    return c
def fib(n=24):
    return n if n < 2 else fib(n - 1) + fib(n - 2)
class P:
    def __init__(self, x, y):
        self.x = x
        self.y = y
    def add(self, o):
        return P(self.x + o.x, self.y + o.y)
def objects(n=150_000):
    a, d = P(0.0, 0.0), P(0.5, 1.5)
    for _ in range(n):
        a = a.add(d)
    return a.x + a.y
def lists(n=300_000):
    v = [0] * 1000
    for i in range(n):
        v[i % 1000] += i
    w = [x * 2 for x in v if x % 2 == 0]
    return sum(w) + len([a + b for a, b in zip(v, v)])
def dicts(n=200_000):
    d = {}
    for i in range(n):
        k = i % 5003
        d[k] = d.get(k, 0) + 1
    return sum(d.values())
def edges(n=60):
    seen = {}
    for y in range(n):
        for x in range(n):
            a, b, c = y * n + x, y * n + x + 1, y * n + x + n
            for e in ((a, b), (b, c), (c, a)):
                k = (min(e), max(e))
                seen.setdefault(k, []).append(a)
    return len(seen)
def strings(n=60_000):
    o = []
    for i in range(n):
        o.append(f"v {i * 0.001:.4f} {i}")
    t = "\n".join(o)
    return len(t.split("\n")) + t.count("9")
def maths(n=300_000):
    s = 0.0
    for i in range(n):
        s += math.sin(i * 0.01) * math.sqrt(i)
    return s
def closures(n=300_000):
    k = 3
    f = lambda x: x * k + 1
    return sum(f(i) for i in range(n))
def sorting(n=60_000):
    v = [(i * 7919) % 100_003 for i in range(n)]
    return sorted(v)[5] + sorted(v, key=lambda x: -x)[5]
def matrices(n=60):
    a = [[(i * j) % 7 + 0.5 for j in range(n)] for i in range(n)]
    c = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            s = 0.0
            for k in range(n):
                s += a[i][k] * a[k][j]
            c[i][j] = s
    return c[3][4]

for f in (loop, floats, whiles, fib, objects, lists, dicts, edges, strings, maths, closures, sorting, matrices):
    best = 1e9
    for _ in range(5):
        t = time.perf_counter()
        r = f()
        best = min(best, time.perf_counter() - t)
    print(f.__name__, best * 1000, r)
