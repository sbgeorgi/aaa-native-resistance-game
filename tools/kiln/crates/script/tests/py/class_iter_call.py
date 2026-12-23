class V:
    def __init__(s, *x): s.x = list(x)
    def __repr__(s): return f'V({", ".join(map(str, s.x))})'
    def __len__(s): return len(s.x)
    def __getitem__(s, i): return V(*s.x[i]) if isinstance(i, slice) else s.x[i]
    def __setitem__(s, i, v): s.x[i] = v
    def __delitem__(s, i): del s.x[i]
    def __contains__(s, v): return v in s.x
    def __call__(s, k): return V(*[a * k for a in s.x])
    def __add__(s, o): return V(*[a + b for a, b in zip(s.x, o.x)])
    def __radd__(s, o): return s if o == 0 else NotImplemented
    def __mul__(s, k): return s(k) if isinstance(k, int) else NotImplemented
    __rmul__ = __mul__
    def __iadd__(s, o): s.x = [a + b for a, b in zip(s.x, o.x)]; return s
    def __neg__(s): return s(-1)
    def __eq__(s, o): return isinstance(o, V) and s.x == o.x
    def __bool__(s): return any(s.x)
    def __matmul__(s, o): return sum(a * b for a, b in zip(s.x, o.x))
    def __abs__(s): return sum(map(abs, s.x))
    def __round__(s, n=0): return V(*[round(a, n) for a in s.x])
    def __format__(s, f): return '<' + '|'.join(format(a, f) for a in s.x) + '>'
v = V(1, 2, 3); w = v; w += V(1, 1, 1); print(v, len(v), v[0], v[1:], v[-1], 3 in v, v(2), v + v, sum([v, v]), 2 * v, v * 2, -v, v == V(2, 3, 4), v != v, bool(V(0)), v @ v, abs(-v), f'{v:.2f}', '%s' % v, str(v), [v]); v[0] = 9; del v[1]; print(v, list(v), [*reversed(v)], [a for a in v], round(V(1.234), 1)); a, b = v; print(a, b)
for bad in (lambda: v * 'a', lambda: v + 1, lambda: 'a' + v, lambda: v < v):
    try: bad()
    except (TypeError, AttributeError) as e: print(type(e).__name__)
class Num:
    def __init__(s, v): s.v = v
    def __index__(s): return s.v
    def __int__(s): return s.v
    def __float__(s): return s.v + 0.5
    def __lt__(s, o): return s.v < o.v
print([1, 2, 3][Num(1)], int(Num(4)), float(Num(4)), list(range(Num(2))), min(Num(3), Num(2)).v, [n.v for n in sorted([Num(2), Num(1)])])
