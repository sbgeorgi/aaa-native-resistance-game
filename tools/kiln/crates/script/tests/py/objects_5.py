from contextlib import contextmanager, suppress, nullcontext
@contextmanager
def cm(x):
    print('in', x)
    try: yield x * 2
    except ValueError as e: print('cm caught', e)
    finally: print('out')
with cm(2) as v: print(v)
with cm(3): raise ValueError('q')
try:
    with cm(3): raise KeyError('q')
except KeyError as e: print('KeyError', e)
with suppress(KeyError, ValueError): {}['a']
with nullcontext(5) as n: print(n)
import functools
@functools.lru_cache(maxsize=None)
def fib(n): return n if n < 2 else fib(n - 1) + fib(n - 2)
print(fib(60), functools.reduce(lambda a, b: a * b, [1, 2, 3], 10), functools.partial(int, base=2)('101'))
@functools.wraps(fib)
def z(): pass
print(z.__name__)
class CP:
    @functools.cached_property
    def v(self): print('calc'); return 5
c = CP(); print(c.v, c.v)
@functools.cache
def k(a, b=1): print('run'); return a + b
print(k(1), k(1), k(1, b=1))
@functools.total_ordering
class T:
    def __init__(s, v): s.v = v
    def __eq__(s, o): return s.v == o.v
    def __lt__(s, o): return s.v < o.v
print(T(1) >= T(0), T(1) <= T(1), T(1) > T(2))
