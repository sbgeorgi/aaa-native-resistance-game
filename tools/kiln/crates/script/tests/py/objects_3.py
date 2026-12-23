from dataclasses import dataclass, field, asdict, replace, astuple, fields
@dataclass
class P:
    x: int
    y: float = 0.5
    t: list = field(default_factory=list)
    h: int = field(default=3, repr=False, compare=False)
    def area(self): return self.x * self.y
p = P(2); print(p, p == P(2), p != P(3), p.area(), asdict(p), astuple(p), replace(p, x=9), P(1).t is P(1).t, [f.name for f in fields(p)], P(1, 2, [3], h=4).h)
@dataclass(frozen=True, order=True)
class Q(object):
    x: int
    z: str = 'z'
    def __post_init__(self): object.__setattr__(self, 'w', self.x + 1)
try: Q(1)
except TypeError as e: print(e)
