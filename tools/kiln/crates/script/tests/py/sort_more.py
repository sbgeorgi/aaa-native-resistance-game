d = [('b', 2), ('a', 2), ('c', 1), ('d', 1)]; print(sorted(d, key=lambda t: t[1]), sorted(d, key=lambda t: t[1], reverse=True), sorted(d, key=lambda t: (-t[1], t[0])), sorted(d), sorted(d, reverse=True)); d.sort(key=lambda t: t[0]); print(d)
print(sorted([3, 1.5, True, 2, 0]), sorted(['b', 'A', 'a', 'B'], key=str.lower), sorted(['b', 'A', 'a', 'B']), sorted([[2], [1, 5], [1]]), sorted({'b': 1, 'a': 2}), sorted('hello'), sorted([(1, 'b'), (1, 'a')]), sorted([], key=len), sorted(['aa', 'b', 'cc', 'd'], key=len, reverse=True), sorted([-1, 1, -2], key=abs), sorted([1.0, 1, True], reverse=True))
x = 7; l = []
for i in range(300): x = (x * 1103515245 + 12345) & 0x7FFFFFFF; l.append(x % 97)
print(sorted(l) == sorted(l, key=lambda v: v), sorted(range(300), key=lambda i: l[i])[:40], sorted(range(300), key=lambda i: l[i], reverse=True)[:40], sorted(range(300), key=lambda i: (l[i] % 5, -l[i]))[:40]); m = [str(v) for v in l]; m.sort(); print(m[:20]); m.sort(key=int, reverse=True); print(m[:20])
import functools
print(sorted([3, 1, 2], key=functools.cmp_to_key(lambda a, b: b - a)), min([(2, 'a'), (1, 'b')]), max('abc', 'abd'), min([[1, 2], [1]]), max([1, 1.0]), max([1.0, 1]), min([], default=5), max([3, 5, 5], key=lambda v: v % 5), sorted([float('inf'), -1, float('-inf')]))
try: [3, 'a'].sort()
except TypeError: print('TE')
def bad(v): raise ValueError('k')
l = [2, 1]
try: l.sort(key=bad)
except ValueError: print(l)
