for i in range(5):
    if i == 3: break
else: print('no')
for i in []: pass
else: print('else empty')
i = 0
while i < 3:
    i += 1
    if i == 2: continue
    print(i, end=' ')
else: print('welse')
for a, b in [(1, 2), (3, 4)]: print(a + b, end=';')
print()
for i, (k, v) in enumerate({'x': 1, 'y': 2}.items()): print(i, k, v)
n = 5
while (n := n - 1): print(n, end=',')
print(n); x = 5 if n else 6; print(x)
def f(x):
    if x > 2: return 'big'
    elif x > 1: return 'mid'
    return
print(f(3), f(2), f(1))
def multi():
    for i in range(3):
        for j in range(3):
            if i * j == 2: return i, j
print(multi()); print([(i, j) for i in range(3) if i for j in range(i) if j != 1], [a for a, in [(1,), (2,)]], [x if x else -1 for x in range(3)])
if 1: a = 1; b = 2
print(a, b); pass; x = y = z = 0; print(x, y, z)
class A: pass
o = A(); o.v = [1, 2]; o.v[0] += 5; o.v[1] *= 3; print(o.v); o.n = 1; o.n -= 4; o.n //= 2; o.n **= 2; o.n %= 3; o.n <<= 2; o.n |= 1; o.n ^= 3; o.n &= 6; o.n >>= 1; print(o.n)
d = {'a': {'b': [1]}}; d['a']['b'][0] += 1; d['a']['c'] = d['a'].get('c', 0) + 1; print(d)
def idx(): print('once'); return 0
l = [1]; l[idx()] += 1; print(l)
print(1 if True else 1 / 0, (lambda: (yield))() is not None, [*range(3)][::-1], not (1 and 0))
