class V:
    __slots__ = ('x', 'y')
    def __init__(s, x, y): s.x, s.y = x, y
    def __add__(s, o): return V(s.x + o.x, s.y + o.y) if isinstance(o, V) else NotImplemented
    def __radd__(s, o): return V(s.x + o, s.y + o)
    def __sub__(s, o): return V(s.x - o.x, s.y - o.y)
    def __mul__(s, k): return V(s.x * k, s.y * k)
    __rmul__ = __mul__
    def __neg__(s): return V(-s.x, -s.y)
    def __pos__(s): return s
    def __invert__(s): return 'inv'
    def __abs__(s): return abs(s.x) + abs(s.y)
    def __eq__(s, o): return isinstance(o, V) and (s.x, s.y) == (o.x, o.y)
    def __hash__(s): return hash((s.x, s.y))
    def __repr__(s): return f'V({s.x}, {s.y})'
    def __getitem__(s, i): return (s.x, s.y)[i]
    def __setitem__(s, i, v): setattr(s, 'xy'[i], v)
    def __len__(s): return 2
    def __iter__(s): return iter((s.x, s.y))
    def __contains__(s, v): return v == s.x
    def __call__(s, *a, **k): return a, k
    def __bool__(s): return s.x != 0
    def __matmul__(s, o): return s.x * o.x + s.y * o.y
    def __truediv__(s, k): return V(s.x / k, s.y / k)
    def __floordiv__(s, k): return 'fd'
    def __mod__(s, k): return 'mod'
    def __pow__(s, k): return 'pow'
    def __rsub__(s, o): return 'rsub'
    def __lshift__(s, o): return 'ls'
    def __and__(s, o): return 'and'
    def __ror__(s, o): return 'ror'
    def __iadd__(s, o): s.x += 100; return s
    def __float__(s): return 1.5
    def __int__(s): return 7
    def __index__(s): return 1
    def __round__(s, n=None): return ('round', n)
a, b = V(1, 2), V(3, 4)
print(a + b, 5 + a, a - b, a * 2, 2 * a, -a, +a, ~a, abs(a), a == V(1, 2), a != b, a == 1, a != 1, {a: 1}[V(1, 2)], a[0], a[-1], a[:], len(a), list(a), 1 in a, 2 in a, a(1, k=2), bool(V(0, 1)), not a, a @ b, a / 2, a // 1, a % 1, a ** 2, 9 - a, a << 1, a & 1, 1 | a, float(a), int(a), [10, 20][a], round(a), round(a, 2), max(a), sum(a), tuple(a), [*a])
c = a; c += 1; print(c, c is a); a[0] = 9; print(a); x, y = a; print(x, y)
try: a + 1
except TypeError as e: print('TE')
class W:
    def __init__(s): object.__setattr__(s, 'd', {})
    def __getattr__(s, n):
        if n.startswith('_'): raise AttributeError(n)
        return 'dyn_' + n
    def __setattr__(s, n, v): s.d[n] = v
    def __delattr__(s, n): print('del', n)
w = W(); w.a = 1; print(w.zz, w.d, hasattr(w, '_p'), getattr(w, '_q', 0)); del w.k
class O:
    def __init__(s, v): s.v = v
    def __lt__(s, o): return s.v < o.v
    def __le__(s, o): return s.v <= o.v
print(O(1) < O(2), O(1) > O(2), O(1) <= O(1), O(1) >= O(2), min(O(3), O(2)).v)
class Neq:
    def __eq__(s, o): return True
print(Neq() == 5, Neq() != 5, 5 == Neq(), Neq() in [1], 1 in [Neq()])
try: hash(Neq())
except TypeError: print('unhashable')
class K:
    def __getitem__(s, k): return k
print(K()[1, 2], K()[1:2], K()[::3], K()[..., 1], K()[1:2, 3], K()['a'])
class It:
    def __init__(s): s.i = 0
    def __iter__(s): return s
    def __next__(s):
        s.i += 1
        if s.i > 3: raise StopIteration
        return s.i
print(list(It()), [x for x in It()], sum(It()), 2 in It(), dict(zip(It(), 'abc')))
class Seq:
    def __getitem__(s, i):
        if i > 2: raise IndexError
        return i * 10
print(list(Seq()), 20 in Seq())
class Sub(V):
    def __radd__(s, o): return 'sub radd'
print(V(1, 1) + Sub(1, 1))
