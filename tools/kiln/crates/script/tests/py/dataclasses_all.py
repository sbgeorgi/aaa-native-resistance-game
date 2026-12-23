from dataclasses import dataclass, field, asdict, replace, astuple, fields
@dataclass
class A:
    x: int
    y: float = 2.0
    z: list = field(default_factory=list)
    w: int = field(default=3, repr=False, compare=False)
    def total(self): return self.x + self.y
a = A(1); print(a, a == A(1), a == A(2), a.total(), asdict(a), astuple(a), replace(a, x=5), a.w, A(1, 2, [3], 4)); a.z.append(1); print(a, A(1).z, [f.name for f in fields(A)])
@dataclass(frozen=True)
class F:
    a: int
    b: str = 'q'
f = F(1); print(f, hash(f) == hash(F(1)), {f: 1}[F(1)])
try: f.a = 2
except Exception as e: print(type(e).__name__)
@dataclass
class B(A):
    k: str = 'k'
    def __post_init__(self): self.sum = self.x + 1
print(B(1, k='z'), B(1).sum, isinstance(B(1), A))
@dataclass(order=True)
class O:
    a: int
    b: int = 0
print(O(1) < O(2), sorted([O(2), O(1, 5), O(1)]), max(O(1), O(3)))
@dataclass
class N:
    inner: A
    m: dict = field(default_factory=dict)
print(asdict(N(A(1), {'k': A(2)})))
try: A()
except TypeError: print('missing')
try: A(1, q=2)
except TypeError: print('unexpected')
