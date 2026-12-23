t = [(3, 'c', 1.0), (1, 'a', 2.0), (3, 'a', 0.0), (1, 'b', 2.0)]
print(sorted(t), sorted(t, key=lambda r: r[0]), sorted(t, key=lambda r: -r[2]), sorted(t, key=lambda r: (r[0], -ord(r[1])), reverse=True), sorted(t, key=lambda r: r[0], reverse=True)); t.sort(key=lambda r: r[1]); print(t)
import random
r = random.Random(5); big = [(r.randrange(20), i) for i in range(300)]; print(sorted(big, key=lambda p: p[0])[:40], sorted(big, key=lambda p: p[0], reverse=True)[:40]); fl = [r.random() for _ in range(200)]; print(sorted(fl)[::20], sorted(fl, reverse=True)[:2], sum(fl), max(fl), min(fl), sorted(map(str, fl))[:2])
words = 'the cat sat on the mat the end'.split(); c = {}
for w in words: c[w] = c.get(w, 0) + 1
print(c, sorted(c.items(), key=lambda kv: (-kv[1], kv[0])), max(c, key=c.get), {v: k for k, v in c.items()}, {k: [w for w in words if w[0] == k] for k in sorted({w[0] for w in words})})
m = [[1, 2, 3], [4, 5, 6]]; print([list(r) for r in zip(*m)], [x for r in m for x in r], [[r[i] for r in m] for i in range(3)], sum(m, []), list(map(sum, m)), [*map(max, *m)], [a * b for a, b in zip(*m)], [[0] * 2 for _ in range(2)], any(5 in r for r in m), m[1][::-1], m[-1][-1], [r[:] for r in m] == m)
m2 = m[:]; m2.append([7]); m2[0][0] = 'X'; print(m, len(m), m2)
g = [[0] * 3] * 2; g[0][0] = 1; print(g); l = [1, 2, 3, 4, 5]; print([l.pop() for _ in range(2)], l); l[len(l):] = [9]; l[0:0] = [7, 8]; print(l); l *= 2; print(l, l.index(7, 1), l[-1:]); del l[-1]; del l[0], l[0]; print(l)
for a, (b, *c) in [(1, (2, 3, 4)), (5, [6])]: print(a, b, c)
first, *_, last = range(5); print(first, last); (x, y), z = [1, 2], 3; print(x, y, z); x, y = y, x; print(x, y)
