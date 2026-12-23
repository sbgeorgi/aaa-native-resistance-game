from itertools import *
import itertools as it
print(list(chain([1], 'ab', (2,))), list(chain.from_iterable([[1], [2, 3]])), list(islice(range(10), 2, 8, 3)), list(islice('abc', 2)), list(islice(count(5, 2), 3)), list(islice(cycle('ab'), 5)), list(repeat(1, 3)))
print(list(product('ab', [1, 2])), list(product([0, 1], repeat=3))[:4], list(permutations([1, 2, 3])), list(permutations('abc', 2)), list(combinations('abcd', 2)), list(combinations_with_replacement('ab', 2)))
print(list(accumulate([1, 2, 3])), list(accumulate([1, 2, 3], lambda a, b: a * b)), list(accumulate([1, 2], initial=10)), [(k, list(g)) for k, g in groupby('aabbca')], [(k, list(g)) for k, g in groupby([1, 3, 2, 4], key=lambda x: x % 2)])
print(list(zip_longest([1, 2, 3], 'a', fillvalue='-')), list(starmap(pow, [(2, 3), (3, 2)])), list(takewhile(lambda x: x < 3, [1, 2, 3, 1])), list(dropwhile(lambda x: x < 3, [1, 2, 3, 1])), list(filterfalse(lambda x: x % 2, range(5))), list(compress('abc', [1, 0, 1])), list(pairwise([1, 2, 3])), list(batched('abcde', 2)))
a, b = tee(iter([1, 2, 3])); print(next(a), list(b), list(a)); print(list(product()), list(combinations([1], 2)), list(permutations([])))
