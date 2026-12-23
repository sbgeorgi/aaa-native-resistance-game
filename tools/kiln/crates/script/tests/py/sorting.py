d = [('b', 2), ('a', 2), ('c', 1), ('d', 2), ('e', 1)]
print(sorted(d, key=lambda t: t[1]), sorted(d, key=lambda t: t[1], reverse=True), sorted(d, key=lambda t: (-t[1], t[0])), sorted(d))
l = [3, 1, 2]; print(l.sort(), l, l.sort(reverse=True), l, l.reverse(), l)
print(sorted('bca'), sorted([True, False, 2, -1]), sorted([1.5, 1, 0.5]), sorted(['b', 'A', 'a', 'B'], key=str.lower), sorted([[2], [1, 5], [1]]), sorted({'b': 1, 'a': 0}), sorted([(1, 'b'), (1, 'a')]), sorted((3, 1)))
class V:
    def __init__(s, k, n): s.k, s.n = k, n
    def __lt__(s, o): return s.k < o.k
    def __repr__(s): return f'{s.k}{s.n}'
v = [V(i * 7 % 3, i) for i in range(9)]
print(sorted(v), sorted(v, reverse=True), max(v), min(v))
from functools import cmp_to_key
print(sorted([5, 3, 9, 1], key=cmp_to_key(lambda a, b: b - a)))
import operator
print(sorted([(1, 9), (2, 3)], key=operator.itemgetter(1)), sorted([(1, 9), (2, 3)], key=operator.itemgetter(1, 0)), sorted(v, key=operator.attrgetter('n'))[:2], sorted(['aa', 'b'], key=len), sorted(range(5), key=lambda x: -x), list(reversed([1, 2])), list(reversed('ab')), list(reversed(range(3))))
import random
r = random.Random(1); xs = [(r.randrange(10), i) for i in range(200)]
s = sorted(xs, key=lambda t: t[0]); print(all(a[0] < b[0] or a[0] == b[0] and a[1] < b[1] for a, b in zip(s, s[1:])), s[:5])
s = sorted(xs, key=lambda t: t[0], reverse=True); print(all(a[0] > b[0] or a[0] == b[0] and a[1] < b[1] for a, b in zip(s, s[1:])), s[:5])
nan = float('nan'); print(len(sorted([3, nan, 1])), sorted([0.0, -0.0]), sorted([-0.0, 0.0]))
l = [5, 4];
try: l.sort(key=lambda x: 1 / 0)
except ZeroDivisionError: print(l)
