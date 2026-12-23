import functools
from functools import partial, reduce, lru_cache, wraps, cached_property, total_ordering, cache
print(reduce(lambda a, b: a + b, [1, 2, 3]), reduce(lambda a, b: a * b, [], 7), partial(int, base=2)('101'), partial(max, 5)(3, 9), partial(lambda a, *b, c=0: (a, b, c), 1, c=2)(3))
n = [0]
@lru_cache(maxsize=None)
def f(x): n[0] += 1; return x * 2
print(f(1), f(1), f(2), n)
@cache
def fib(n): return n if n < 2 else fib(n - 1) + fib(n - 2)
print(fib(80))
def d(fn):
    @wraps(fn)
    def w(*a): return fn(*a) + 1
    return w
@d
def g(x): 'doc'; return x
print(g(1), g.__name__, g.__doc__)
class C:
    c = 0
    @cached_property
    def v(self): C.c += 1; return 5
c = C(); print(c.v, c.v, C.c)
@total_ordering
class T:
    def __init__(s, v): s.v = v
    def __eq__(s, o): return s.v == o.v
    def __lt__(s, o): return s.v < o.v
print(T(1) <= T(1), T(2) > T(1), T(2) >= T(3), T(1) != T(2))
try: reduce(lambda a, b: a, [])
except TypeError: print('empty')
