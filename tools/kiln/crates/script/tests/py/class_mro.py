class A:
    def f(s): return ['A']
class B(A):
    def f(s): return ['B'] + super().f()
class C(A):
    def f(s): return ['C'] + super().f()
class D(B, C):
    def f(s): return ['D'] + super().f()
print(D().f(), [k.__name__ for k in D.__mro__])
class M1:
    def __init__(s, **k): s.m1 = k.pop('m1', 0); super().__init__(**k)
class M2:
    def __init__(s, **k): s.m2 = k.pop('m2', 0); super().__init__(**k)
class Z(M1, M2): pass
z = Z(m1=1, m2=2); print(z.m1, z.m2)
try:
    class X(A, B): pass
except TypeError as e: print('mro error')
print(super(B, D()).f(), super(D, D()).f(), B.f(D()))
class Base:
    @classmethod
    def name(cls): return cls.__name__
    @property
    def p(self): return 'base'
class Der(Base):
    @classmethod
    def name(cls): return 'D' + super().name()
    @property
    def p(self): return super().p + '+der'
print(Der.name(), Der().name(), Der().p)
class Out:
    class In:
        v = 3
    def get(self): return self.In.v, Out.In.v
print(Out().get(), Out.In.__name__)
