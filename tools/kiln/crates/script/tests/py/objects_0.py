def g():
    try:
        x = yield 1; print('got', x)
        y = yield x; print('got', y)
    except ValueError as e: print('caught', e); yield 'c'
    finally: print('cleanup')
i = g(); print(next(i), i.send('a')); print(i.throw(ValueError('z')))
try: next(i)
except StopIteration as e: print('stop', e.value)
i = g(); next(i); i.close(); print(next(i, 'done'))
def r():
    a = yield from [1, 2]; b = yield from s(); print('b', b); return 9
def s(): yield 5; return 'sr'
print(list(r()))
def cnt():
    n = 0
    while True: yield n; n += 1
import itertools as it
print(list(it.islice(cnt(), 3)), list(it.chain([1], 'a')), list(it.chain.from_iterable([[1], [2]])), list(it.product('ab', [1, 2])), list(it.product([0, 1], repeat=2)), list(it.permutations([1, 2, 3], 2)), list(it.combinations('abc', 2)), list(it.combinations_with_replacement('ab', 2)), list(it.zip_longest([1, 2], 'a', fillvalue=0)), list(it.accumulate([1, 2, 3])), list(it.accumulate([1, 2, 3], lambda a, b: a * b, initial=2)), [(k, list(v)) for k, v in it.groupby('aabbc')], list(it.takewhile(lambda x: x < 3, cnt())), list(it.dropwhile(lambda x: x < 3, range(5))), list(it.repeat(1, 2)), list(it.islice(it.cycle('ab'), 5)), list(it.islice(it.count(1, 2.5), 3)), list(it.starmap(pow, [(2, 3)])), list(it.pairwise([1, 2, 3])), list(it.compress('abc', [1, 0, 1])), list(it.filterfalse(lambda x: x % 2, range(4))), list(it.batched('abcde', 2)), [list(t) for t in it.tee([1, 2])], list(it.islice(range(10), 2, 8, 3)))
gen = (x for x in [1, 2]); print(next(gen), list(gen), list(gen))
def e(): raise ValueError('in gen'); yield
try: list(e())
except ValueError as x: print(x)
def st(): raise StopIteration; yield
try: list(st())
except RuntimeError as x: print('rt')
def fib(a=0, b=1):
    while 1: yield a; a, b = b, a + b
print([x for x, _ in zip(fib(), range(10))], *it.islice(fib(), 4), sep='-', end='!\n')
print(max(x for x in (3, 1)), 2 in (x for x in range(5)), dict((i, i) for i in range(2)), sorted(x for x in 'ba'), ','.join(c for c in 'ab'), tuple(i for i in 'q'), any(i > 1 for i in cnt()))
a, *b = (i for i in range(4)); print(a, b)
