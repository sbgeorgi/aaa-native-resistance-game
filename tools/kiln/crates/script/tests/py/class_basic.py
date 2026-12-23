class A:
    n = 0
    items = []
    def __init__(self, x=1): self.x = x; A.n += 1
    def m(self): return 'A.m', self.x
    @classmethod
    def make(cls, v): return cls(v * 2)
    @staticmethod
    def st(a): return a + 1
    @property
    def dbl(self): return self.x * 2
    @dbl.setter
    def dbl(self, v): self.x = v // 2
class B(A):
    def __init__(self, x): super().__init__(x + 1); self.y = x
    def m(self): return ('B.m',) + super().m()
b = B(1); print(b.m(), A.n, B.make(4).x, type(B.make(1)).__name__, b.st(1), A.st(2), b.dbl); b.dbl = 10; print(b.x, b.__dict__, B.n, b.n)
b.n = 5; print(b.n, A.n, vars(b)); A.items.append(1); print(b.items, isinstance(b, A), isinstance(b, (int, B)), issubclass(B, A), B.__mro__ == (B, A, object), B.__bases__, B.__name__, b.__class__ is B)
try: b.dbl2
except AttributeError as e: print('AE')
class C:
    @property
    def ro(self): return 1
try: C().ro = 2
except AttributeError: print('ro')
print(hasattr(b, 'x'), hasattr(b, 'q'), getattr(b, 'q', 7), getattr(b, 'x')); setattr(b, 'q', 3); print(b.q); del b.q; print(hasattr(b, 'q'))
f = b.m; print(f(), A.m(b)); A.m = lambda self: 'patched'; print(A().m())
class E: pass
e = E(); e.a = 1; e.b = [e.a]; print(e.__dict__, E.__name__, E, type(e) is E, type(type(e)), callable(E), callable(e))
class F:
    x: int = 5
    y: str
    def __init_subclass__(cls, **kw): super().__init_subclass__(); print('sub', cls.__name__, kw)
class G(F): pass
print(G.x, E() == E(), e == e, e != e, bool(e), e in [e], {e: 1}[e])
