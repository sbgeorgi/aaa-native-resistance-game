import json, os, sys, math, random, functools, itertools, collections
from dataclasses import dataclass, field
# a typical asset script skeleton
OUT = 'x'
@dataclass
class Part:
    name: str
    verts: list = field(default_factory=list)
    faces: list = field(default_factory=list)
    meta: dict = field(default_factory=dict)
    scale: float = 1.0
    def add(self, vs, fs):
        o = len(self.verts); self.verts += vs; self.faces += [tuple(i + o for i in f) for f in fs]; return self
    @property
    def tris(self): return sum(len(f) - 2 for f in self.faces)
def ring(n, r, z, jitter=0.0, rng=None):
    return [(r * math.cos(2 * math.pi * i / n) + (rng.uniform(-jitter, jitter) if rng else 0), r * math.sin(2 * math.pi * i / n), z) for i in range(n)]
def loft(rings):
    n = len(rings[0]); vs = [v for r in rings for v in r]
    return vs, [(a * n + i, a * n + (i + 1) % n, (a + 1) * n + (i + 1) % n, (a + 1) * n + i) for a in range(len(rings) - 1) for i in range(n)]
rng = random.Random('oak:7')
p = Part('trunk').add(*loft([ring(8, .5 - .1 * k, k * .7, .05, rng) for k in range(4)])).add([(0, 0, 0)], [(0, 1, 2)])
print(p.tris, len(p.verts), p.verts[5], p.faces[-2:], json.dumps({'name': p.name, 'b': [round(min(c), 4) for c in zip(*p.verts)], 'v': p.verts[:2]}))
edges = collections.Counter(tuple(sorted((f[i], f[(i + 1) % len(f)]))) for f in p.faces for i in range(len(f)))
print(sum(1 for c in edges.values() if c == 1), edges.most_common(3))
adj = collections.defaultdict(set)
for a, b in edges: adj[a].add(b); adj[b].add(a)
seen, stack = set(), [0]
while stack:
    q = stack.pop()
    if q in seen: continue
    seen.add(q); stack.extend(sorted(adj[q] - seen, reverse=True))
print(len(seen), sorted(adj[0]))
def lerp(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))
def smooth(e0, e1, x): t = min(1, max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t)
print([round(smooth(.2, .8, i / 10), 3) for i in range(11)], lerp((0, 0, 1), (1, 2, 3), .25))
LEVELS = {'lod0': {'tris': 1500, 'px': 1024}, 'lod1': {'tris': 400, 'px': 512}}
for name, (tris, px) in ((k, v.values()) for k, v in LEVELS.items()): print(f'{name:<6}{tris:>6,}{px:>5}px {px ** 2 / 1e6:6.2f} MP')
print('\n'.join(f"{k}: {', '.join(f'{a}={b!r}' for a, b in v.items())}" for k, v in LEVELS.items()))
if __name__ == '__main__': sys.exit(None) if False else print('done')
