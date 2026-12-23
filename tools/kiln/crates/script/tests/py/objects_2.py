class A:
    n = 0; items = []
    def __init__(self, **k): self.__dict__.update(k); A.n += 1; self.__priv = 1
    @property
    def p(self): return self._p
    @p.setter
    def p(self, v): self._p = v * 2
    @staticmethod
    def s(a): return a
    @classmethod
    def c(cls, *a): return cls.__name__, a
    def m(self): return 'A.m'
    def __getattr__(self, n):
        if n.startswith('dyn'): return n
        raise AttributeError(n)
class B(A):
    def m(self): return 'B' + super().m()
    @classmethod
    def c(cls, *a): return 'B', super().c(*a)
    def q(self): return [super(B, self).m() for _ in range(1)]
class C(A):
    def m(self): return 'C' + super().m()
class D(B, C): pass
a = A(x=1); a.p = 4; print(a.p, a.x, a.dyn5, A.s(3), a.s(4), A.c(1), B.c(2), D().m(), [k.__name__ for k in D.__mro__], B().q(), A.n, sorted(a.__dict__), hasattr(a, 'zz'), getattr(a, 'zz', 5))
try: a.zz
except AttributeError as e: print(e)
D.k = lambda self: 'k'; print(D().k(), type(a).__name__, isinstance(D(), (int, A)), type(D()) is D, a.__class__ is A, callable(a), callable(A), type(5), type('a'), type(None), type([]), type(A), int, A.m.__name__)
f = a.m; print(f(), A.m(a), B.m(D()))
class F:
    def __set_name__(self, o, n): self.n = n
    def __get__(self, i, o): return self if i is None else i.__dict__.get(self.n, 'unset')
    def __set__(self, i, v): i.__dict__[self.n] = v + 1
class G: f = F()
g = G(); print(g.f); g.f = 1; print(g.f)
class S:
    def __init_subclass__(cls, tag=None, **k): cls.tag = tag
    def __new__(cls, *a): o = super().__new__(cls); o.made = a; return o
    def __init__(self, *a): self.i = a
class T(S): pass
print(T.tag, T(1).made, T(2).i)
def deco(k):
    def d(f):
        def w(*a): return k * f(*a)
        return w
    return d
@deco(3)
@deco(2)
def fn(x): return x
print(fn(1), str(object())[:7], isinstance(5, object))
class I(int):
    def __add__(self, o): return I(int(self) + o + 100)
print(I(5) + 1, I(5) * 2, type(I(5) + 1).__name__, I(3) == 3)
class L(list):
    def first(self): return self[0]
l = L([1, 2]); l.append(3); print(l, l.first(), len(l), l[1:], isinstance(l, list), l == [1, 2, 3], [*l], sum(l))
class DD(dict):
    def __missing__(self, k): return k * 2
    def __getattr__(self, k): return self[k]
d = DD(a=1); print(d['zz'], d.a, d, d.get('q'), len(d))
class It:
    def __init__(s): s.i = 0
    def __iter__(s): return s
    def __next__(s):
        s.i += 1
        if s.i > 3: raise StopIteration
        return s.i
print(list(It()), sum(It()), [*It()], 2 in It(), dict.fromkeys(It()), *It())
class Seq:
    def __getitem__(s, i):
        if i > 2: raise IndexError
        return i * 10
print(list(Seq()), 20 in Seq())
class CM:
    def __eq__(s, o): return 'weird'
print(CM() == 1, CM() != 1, 1 == CM())
