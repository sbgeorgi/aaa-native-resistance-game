def f(a, /, b, *, c, d=4, **k): return a, b, c, d, k
print(f(1, 2, c=3), f(1, b=2, c=3, a=9), f(*[1], **{'b': 2, 'c': 3, 'z': 1}))
for t in ('f(a=1, b=2, c=3)', 'f(1, 2)', 'f(1, 2, 3, c=1)', 'f(1, 2, c=3, b=4)'):
    try:
        if t == 'f(a=1, b=2, c=3)': f(a=1, b=2, c=3)
        elif t == 'f(1, 2)': f(1, 2)
        elif t == 'f(1, 2, 3, c=1)': f(1, 2, 3, c=1)
        else: f(1, 2, c=3, b=4)
    except TypeError as e: print(t, 'TypeError')
def g(x, l=[]): l.append(x); return l
print(g(1), g(2), g(3, []), g.__defaults__, g.__name__, g.__doc__)
def h(*a, **k):
    "doc"
    return a, k
print(h(*range(3), 9, *'ab', x=1, **{'y': 2}), h.__doc__, h.__name__, h.__qualname__)
try: h(x=1, **{'x': 2})
except TypeError as e: print('dup')
def o(): 
    return 1, *[2, 3], 4
print(o())
a, (b, *c), d = 1, 'xyz', [4]; print(a, b, c, d)
*a, = range(3); print(a)
for i, (p, q) in enumerate({'a': 1}.items()): print(i, p, q)
[a, b] = 3, 4; print(a, b)
a = b = []; a.append(1); print(b)
l = [0, 1, 2]; i = 0
i, l[i] = 2, 9; print(i, l)
l = [1, 2, 3, 4]; l[1:3] = 'abc'; print(l); l[::2] = [0] * len(l[::2]); print(l); del l[::2]; print(l)
l = list(range(10)); print(l[8:2:-2], l[::-3], l[-3:], l[:-3:-1], l[100:], l[5:2], l[-100:2]); del l[2:8:3]; print(l)
try: l[::2] = [1]
except ValueError as e: print(e)
l[3:1] = ['x']; print(l)
s = slice(1, None, 2); print(s, s.start, s.stop, s.indices(9), 'abcdef'[s], (1, 2, 3, 4)[s])
