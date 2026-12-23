print([x + y for x in 'ab' for y in 'cd'], {x: x * x for x in range(3)}, {x % 2 for x in range(5)}, [[y for y in range(x)] for x in range(3)], [x for x in range(20) if x % 2 if x % 3], [(x, y) for x, y in zip('ab', range(2))])
class A:
    n = 3
    l = [i for i in range(n)]
    m = [i * 2 for i in l]
print(A.l, A.m)
def f(k): return [k + i for i in range(3)], {i: k for i in range(2)}, sum(k * i for i in range(4)), [lambda: k + i for i in range(2)][0]()
print(f(10)); m = [[1, 2], [3, 4]]; print([[r[i] for r in m] for i in range(2)], [v for r in m for v in r], list(map(list, zip(*m))), sum(v for r in m for v in r)); x = 'out'; [x for x in range(3)]; print(x)
print([y for x in range(4) if (y := x * x) > 1], {**{k: 1 for k in 'ab'}, 'c': [i for i in 'xy']}, [i for i in range(5) if i not in (1, 3)], dict([(i, j) for i, j in enumerate('ab')]), [a and b for a, b in [(1, 2), (0, 3)]], all(x for x in [1, 2]), next((x for x in [1, 2] if x > 5), 'none'))
