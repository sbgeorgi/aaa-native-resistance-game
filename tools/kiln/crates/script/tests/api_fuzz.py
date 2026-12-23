# Every builtin, method and module function with odd arguments. An ordinary exception is a fine answer; a panic, a hang or an abort of the host is not.
import math, json, re, itertools, functools, collections, heapq, operator, random, os, copy, contextlib, dataclasses, time, sys, builtins

class O: pass
class Bad:
    def __len__(s): return -1
    def __iter__(s): return 5
    def __getitem__(s, i): raise ValueError('no')
    def __eq__(s, o): raise ValueError('eq')
    def __hash__(s): return 'x'
    def __index__(s): return 'x'
    def __repr__(s): return 5
    def __bool__(s): return 5
    def __lt__(s, o): return s
def gen(): yield 1
big = 9223372036854775807
def args():
    return [None, True, 0, -1, 3, big, -big - 1, 1.5, float('nan'), float('inf'), 1e300, '', 'a', 'é😀x', '%s{', '{:>99}', b'', b'\xff\x00a', [], [1, 2, 3], ['a', 'b'], [[1, 2], [3, 4]], (), (1, 'a'), {}, {'a': 1}, set(), {1, 2},
        frozenset([1]), range(3), range(2000), slice(None, None, -1), iter([1, 2]), gen(), O, O(), Bad(), len, str, lambda *a: a, lambda a: 1 / 0, 2j, math, ValueError('x'), property(len)]
skip = {'input', 'exit', 'print', 'open', 'sleep', 'stdout', 'stderr', 'vonmisesvariate'}  # the last never ends for nan, in CPython as well
targets = []
def add(name, o):
    for n in dir(o):
        try: f = getattr(o, n)
        except Exception: continue
        if n not in skip and callable(f): targets.append((name + '.' + n, f))
for m in (builtins, math, json, re, itertools, functools, collections, heapq, operator, random, os, os.path, copy, contextlib, dataclasses, time, sys): add(m.__name__, m)
for v in args() + [collections.deque([1, 2], 3), collections.Counter('ab'), collections.defaultdict(int), random.Random(1), re.compile('(a)|b'), re.match('(a)', 'a'), {'a': 1}.items(), collections.namedtuple('P', 'x y')(1, 2), itertools.count()]:
    add(type(v).__name__, v)
    add('type ' + type(v).__name__, type(v))
r = random.Random(int(sys.argv[1]))
calls = 0
def use(f, *a):
    global calls
    calls += 1
    try: x = f(*a)
    except Exception: return
    for g in (repr, str, bool, hash, copy.copy, lambda x: f'{x:>5}', lambda x: x == x, lambda x: list(itertools.islice(iter(x), 5))):
        try: g(x)
        except Exception: pass
def splice(x, y):
    q = [1, 2, 3]; q[x:y] = [5]; q[x] = y; del q[y]
for name, f in targets:
    use(f)
    for a in args(): use(f, a)
    for n in (2, 2, 2, 3, 4): use(f, *[r.choice(args()) for _ in range(n)])
for x in args():
    for y in args():
        for f in (operator.add, operator.sub, operator.mul, operator.truediv, operator.floordiv, operator.mod, operator.pow, operator.eq, operator.lt, operator.and_, operator.contains, operator.getitem, splice, lambda x, y: 'abc'[x:y]): use(f, x, y)
    for z in 'd|>5|s|.3f|,|08.3e|x|%|_b|^9|c|n|#o|=+9|.0|99999999999|.99999999999|\0|é>5|.f|5.|+s|-| |0|#|1$'.split('|'):
        use(format, x, z)
        use(operator.mod, '%' + z, x)
print(calls, len(targets))
