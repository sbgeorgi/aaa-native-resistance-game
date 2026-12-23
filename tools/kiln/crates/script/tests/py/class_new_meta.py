class Single:
    _i = None
    def __new__(cls, *a):
        if cls._i is None: cls._i = super().__new__(cls)
        return cls._i
    def __init__(self, v): self.v = v
a, b = Single(1), Single(2); print(a is b, a.v)
def deco(cls): cls.tag = 'T'; return cls
@deco
class Q: pass
print(Q.tag, Q().tag)
reg = {}
def register(name):
    def w(f): reg[name] = f; return f
    return w
@register('one')
@staticmethod
def one(): return 1
@register('two')
def two(x, *, y=2): return x * y
print(sorted(reg), reg['two'](3), two.__name__)
def trace(f):
    def g(*a, **k): print('call', f.__name__, a, k); return f(*a, **k)
    return g
class R:
    @trace
    def m(self_, x): return x + 1
    @property
    @trace
    def p(self_): return 5
class R2(R):
    def __repr__(s): return 'R2'
print(R2().m(1), R2().p)
class Ctx:
    def __enter__(s): print('in'); return s
    def __exit__(s, t, v, tb): print('out', t and t.__name__, v); return t is ValueError
with Ctx() as c: print(type(c).__name__)
with Ctx(): raise ValueError('sw')
try:
    with Ctx() as a, Ctx() as b: raise KeyError('k')
except KeyError as e: print('KE', e)
def early():
    with Ctx(): return 5
print(early())
for i in range(2):
    with Ctx():
        if i == 0: continue
        break
with (Ctx() as p, Ctx()): pass
