def f(a, b=2, *c, d, e=5, **g): return a, b, c, d, e, g
print(f(1, d=4), f(1, 2, 3, 4, d=0, z=9), f(*[1, 2, 3], **{'d': 1, 'q': 2}), f(*(1,), *[2], 3, d=1, **{'x': 1}, **{'y': 2}), f(d=1, a=2))
def po(a, /, b, *, c): return a, b, c
print(po(1, 2, c=3), po(1, b=2, c=3))
def kw(**k): return list(k.items())
print(kw(b=1, a=2, **{'c': 3}))
a, *b, c = range(5); print(a, b, c)
*a, b = 'ab'; print(a, b); a, (b, *c), d = 1, 'xyz', 2; print(a, b, c, d); [p, q] = 1, 2; print(p, q)
print([*range(3), *'ab'], (*[1], 2), {*[1], 1}, {**{'a': 1}, 'b': 2}, *[1, 2], sep='-')
for i, (a, *b) in enumerate([(1, 2, 3), 'xy']): print(i, a, b)
a = b = []; a.append(1); print(b); x, y = 1, 2; x, y = y, x; print(x, y)
i = 0; arr = [0, 0, 0]; i, arr[i] = 1, 9; print(i, arr)
def t(f):
    try: print(f())
    except TypeError as x: print('TypeError')
    except ValueError as x: print('ValueError')
def two(a, b): pass
t(lambda: two(1)); t(lambda: two(1, 2, 3)); t(lambda: two(1, 2, c=3)); t(lambda: two(1, a=2)); t(lambda: two()); t(lambda: f(1)); t(lambda: po(a=1, b=2, c=3)); t(lambda: po(1, 2, 3)); t(lambda: two(**{'a': 1}, **{'a': 2})); t(lambda: two(*5)); t(lambda: two(**5))
def ex():
    a, b = [1]
t(ex)
print((lambda *a, **k: (a, k))(1, x=2), (lambda a, b=3: a + b)(1), (lambda: ())())
def rec(*args): return len(args) if not args else args[0] + rec(*args[1:])
print(rec(1, 2, 3)); print(*(), end='|\n'); print(1, 2, sep='', end='!\n'); print(sep='x'); print('a', None, 1.0, sep=', ')
def tail(*, k=1): return k
print(tail(), tail(k=3))
