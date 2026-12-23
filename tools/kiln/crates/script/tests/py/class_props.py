class T:
    count = 0
    def __init__(self, c): self._c = c; T.count += 1
    @property
    def f(self): return self._c * 1.8 + 32
    @f.setter
    def f(self, v): self._c = (v - 32) / 1.8
    @classmethod
    def zero(cls): return cls(0)
    @staticmethod
    def add(a, b): return a + b
    @property
    def ro(self): return 1
t = T(100); print(t.f); t.f = 32; print(t._c, T.zero().f, T.add(1, 2), t.add(3, 4), T.count)
try: t.ro = 5
except AttributeError: print('AE')
class S(T):
    @property
    def f(self): return super().f + 1
    @classmethod
    def zero(cls): o = super().zero(); o.tag = cls.__name__; return o
s = S.zero(); print(s.f, s.tag, type(s).__name__, isinstance(s, T), S.count, S.__mro__[1].__name__, S.__name__, issubclass(S, T), s.__dict__ == {'_c': 0, 'tag': 'S'}, hasattr(s, 'zz'), getattr(s, 'zz', 3))
s.count = 50; print(s.count, S.count); setattr(s, 'q', 1); print(s.q, sorted(vars(s))); m = s.add; print(m(1, 1)); T.new = lambda self: self._c; print(s.new())
class Sl:
    __slots__ = ('a',)
    def __init__(s): s.a = 1
print(Sl().a)
