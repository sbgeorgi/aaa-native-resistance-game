class F:
    def __set_name__(self, o, n): self.n = n
    def __get__(self, i, o): return self if i is None else i.__dict__.get(self.n, 'unset')
    def __set__(self, i, v): i.__dict__[self.n] = v + 1
class G:
    "gdoc"
    f = F()
    n = 3
    sq = [i * i for i in range(n)]
    d = {k: v for k, v in zip('ab', range(n))}
g = G(); print(g.f); g.f = 1; print(g.f, g.__dict__, G.__doc__, G.sq, G.d, F.__doc__)
class P:
    def __init__(self): self._v = 1; self.log = []
    def __getattribute__(self, n): return object.__getattribute__(self, n)
    def __setattr__(self, n, v): object.__setattr__(self, n, v)
    @property
    def v(self): return self._v
    v2 = property(lambda s: s._v * 2)
p = P(); p._v = 5; print(p.v, p.v2)
try: p.v = 3
except AttributeError as e: print('AE')
class Base:
    reg = {}
    def __init_subclass__(cls): super().__init_subclass__(); Base.reg[cls.__name__] = cls
    @classmethod
    def make(cls, n): return cls.reg[n]()
    def name(self): return type(self).__name__
class X1(Base): pass
class X2(X1): pass
print(sorted(Base.reg), Base.make('X2').name(), X2.__mro__[1].__name__)
class Stack:
    def __init__(s): s.v = []
    def __enter__(s): s.v.append('in'); return s
    def __exit__(s, *a): s.v.append(a[0].__name__ if a[0] else None); return True
with Stack() as st: 1 / 0
print(st.v)
class Vec(tuple):
    def __new__(cls, *a): return super().__new__(cls, a)
    def __add__(a, b): return Vec(*(p + q for p, q in zip(a, b)))
    @property
    def x(self): return self[0]
v = Vec(1, 2) + Vec(3, 4); print(v, v.x, len(v), v == (4, 6), isinstance(v, tuple), type(v).__name__, [*v])
