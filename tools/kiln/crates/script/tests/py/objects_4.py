from dataclasses import dataclass
@dataclass(frozen=True, order=True)
class Q:
    a: int; b: str = 'b'
    def __post_init__(self): object.__setattr__(self, 'w', self.a + 1)
q = Q(1); print(q, q.w, q < Q(2), sorted([Q(2), Q(1)]), {q: 1}[Q(1)], hash(q) == hash(Q(1)))
try: q.a = 5
except Exception as e: print(type(e).__name__)
try: Q()
except TypeError as e: print('missing')
@dataclass
class R(Q if False else object):
    v: 'list[int]' = None
print(R(), R([1]), R.__annotations__ if False else '')
@dataclass(kw_only=True, slots=True)
class S:
    a: int
    b: int = 2
print(S(a=1))
