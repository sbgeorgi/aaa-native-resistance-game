def g(n):
    for i in range(n):
        r = yield i * 2
        if r: print('got', r)
    return 'done'
x = g(3); print(next(x), x.send('hi'), next(x), next(x, 'dflt'), next(x, None))
def d():
    r = yield from g(2)
    print('r', r)
    yield from [7, 8]
    yield from 'ab'
print(list(d()))
def fib():
    a, b = 0, 1
    while True: yield a; a, b = b, a + b
import itertools
print(list(itertools.islice(fib(), 10)), next(x for x in fib() if x > 50))
try:
    it = g(1); next(it); next(it)
except StopIteration as e: print('stop', e.value)
def t():
    while True:
        try: v = yield 'w'
        except ValueError as e: yield f'caught {e}'
q = t(); print(next(q), q.throw(ValueError('boo')), next(q))
def bad():
    yield 1
    raise RuntimeError('in gen')
try:
    for v in bad(): print(v)
except RuntimeError as e: print(e)
def si():
    yield 1
    raise StopIteration
try: list(si())
except RuntimeError as e: print('RE')
e = (print('lazy', i) or i for i in range(3)); print('made'); print(next(e)); print(sum(e))
print(sum(x * x for x in range(5)), max((len(s) for s in ['a', 'bbb'])), tuple(i for i in range(3)), any(i > 1 for i in range(3)), all(()), ''.join(str(i) for i in range(4)), dict((i, i) for i in range(2)), set(i for i in (1, 1)))
class Tree:
    def __init__(s, v, *k): s.v, s.k = v, k
    def __iter__(s):
        yield s.v
        for c in s.k: yield from c
print(list(Tree(1, Tree(2, Tree(3)), Tree(4))))
def acc():
    tot = 0
    while (v := (yield tot)) is not None: tot += v
    return tot
a = acc(); next(a); a.send(5); print(a.send(6))
try: a.send(None)
except StopIteration as s: print(s.value)
def inf():
    try:
        while True: yield 1
    finally: print('cleanup')
z = inf(); next(z); z.close(); print(list(z))
try: g(1).send(5)
except TypeError as e: print(e)
def lam(): return (yield)
l = lam(); next(l)
try: l.send(4)
except StopIteration as s: print(s.value)
i = iter([1, 2, 3]); print(list(zip(i, i)), list(i)); i = iter([1, 2, 3, 4]); print(list(zip(i, i)))
print(iter(i) is i, list(iter(lambda c=[0]: c.append(1) or len(c), 5)))
