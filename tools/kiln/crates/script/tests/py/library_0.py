import itertools, functools, collections, heapq, operator, copy, random
print(list(itertools.chain()), list(itertools.product()), list(itertools.product([1], [])), list(itertools.permutations('abc')), list(itertools.permutations([1, 2], 3)), list(itertools.combinations(range(4), 3)), list(itertools.combinations([1], 2)), list(itertools.combinations_with_replacement([1, 2], 3)), list(itertools.accumulate([], initial=5)), list(itertools.accumulate([3, 1, 4], max)), list(itertools.zip_longest('ab', [1], [])), [(k, [*g]) for k, g in itertools.groupby([1, 1, 2, 1], key=lambda v: v > 1)], list(itertools.islice('abcdef', 1, None, 2)), list(itertools.islice('abc', 0)), [next(itertools.count(5, -2))], list(itertools.repeat('x', 0)), list(itertools.islice(itertools.count(0.5), 3)))
a, b = itertools.tee(x * 2 for x in range(3)); print(next(a), list(b), list(a))
print(functools.reduce(operator.mul, range(1, 6)), functools.partial(print, 'a', sep='|')('b'), functools.partial(lambda x, y=1, *z: (x, y, z), 5)(6, 7))
try: functools.reduce(operator.add, [])
except TypeError as e: print('empty reduce')
@functools.lru_cache(maxsize=2)
def sq(x): print('sq', x); return x * x
print(sq(1), sq(2), sq(1), sq(3), sq(1), sq(2)); sq.cache_clear(); sq(1)
