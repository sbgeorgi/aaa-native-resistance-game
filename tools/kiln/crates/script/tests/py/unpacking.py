a, (b, *c), d = 1, (2, 3, 4), 5; print(a, b, c, d); *a, b = 'xyz'; print(a, b); a, *b, c = range(6); print(a, b, c); [a, b] = [1, 2]; (a, b) = b, a; print(a, b); a = b, = [7]; print(a, b); x = [1, 2, 3]; x[0], x[1] = x[1], x[0]; print(x)
i, x[i] = 1, 9; print(i, x); d = {}; d['a'], d['b'] = 1, 2; print(d); print([*'ab', *range(2), *{'k': 1}], (*[1], 2), {*[1], *[1]}, {**{'a': 1}, 'a': 2, **{'c': 3}}); a = 1; a, b = b, a; print(a, b)
def f(*a, **k): return a, k
print(f(*[1, 2], 3, *(4,), **{'x': 1}, y=2, **{'z': 3}), f(*'ab'), f(**{}), f(*()))
for a, (b, c) in [(1, (2, 3))]: print(a, b, c)
for a, *b in [(1, 2, 3), 'xyz']: print(a, b)
print([a + c for a, _, c in [(1, 2, 3)]], *[1, 2], sep='-'); first, *_ = [1]; print(first, _); print(max(*[1, 5, 2]), dict(**{'q': 1}, r=2), list(zip(*[(1, 2), (3, 4)]))); (a), b = 1, 2; print(a, b); a, b = {'x': 1, 'y': 2}; print(a, b); a = b = c = []; a.append(1); print(c); x = 1, ; print(x); a, b = 1, 2 if 0 else 3; print(a, b)
def sw(d, k, v): d[k], old = v, d.get(k); return old
print(sw(d, 'a', 5), d)
