def g():
    x = yield 1
    while x: x = yield x * 2
    return 'done'
i = g(); print(next(i), i.send(5), i.send(7))
try: i.send(0)
except StopIteration as e: print(e.value)
def d(): r = yield from g(); print('r', r); yield 9
i = d(); print(next(i), i.send(3), i.send(None))
def t():
    while True:
        try: yield 'a'
        except ValueError as e: print('in', e); yield 'b'
        except GeneratorExit: print('closed'); raise
i = t(); print(next(i), i.throw(ValueError('v')), next(i)); i.close(); print(list(i))
def fib():
    a, b = 0, 1
    while True: yield a; a, b = b, a + b
import itertools
print(list(itertools.islice(fib(), 15))); print(sum(x * x for x in range(10)), max(len(w) for w in 'a bbb cc'.split()), sorted(x for x in (3, 1, 2)), ','.join(str(x) for x in range(3)))
def tree(t):
    if isinstance(t, list):
        for x in t: yield from tree(x)
    else: yield t
print(list(tree([1, [2, [3, 4], []], 5]))); z = zip(it := iter(range(6)), it); print(list(z)); e = (x for x in [1, 2]); print(1 in e, list(e)); a, *b = (x for x in range(4)); print(a, b)
def lazy():
    print('start'); yield 1; print('end')
l = lazy(); print('made'); print(list(l)); print([*lazy(), 0], dict((k, v) for k, v in [('a', 1)]), any(x > 1 for x in [1, 2, 3]))
class It:
    def __iter__(s): yield from (1, 2)
print(list(It()), 2 in It(), [*It()], dict.fromkeys(It()), tuple(It()), sum(It()))
