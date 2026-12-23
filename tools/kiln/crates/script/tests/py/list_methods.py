l = [3, 1, 2]; l.append(4); l.extend((5, 6)); l.extend('ab'); l.insert(0, 'z'); l.insert(-1, 'y'); l.insert(100, 'end'); print(l, l.index(1), l.count(3), l.pop(), l.pop(0), l.pop(-2), l)
l.remove(3); print(l, l.copy() == l, l.copy() is l); l.clear(); print(l)
print([1, 2] + [3], [0] * 3, [[]] * 2, [1, 2, 3].index(3, 1), (1, 2, 1).count(1), (1, 2).index(2), [1, 2] == [1, 2], [] == [], [1, [2, 3]], (1,), (), [()], ((),))
m = [[0] * 2] * 2; m[0][0] = 1; print(m); m = [[0] * 2 for _ in range(2)]; m[0][0] = 1; print(m)
l = [1, 2, 3, 4]
for x in l:
    if x == 2: l.remove(x)
print(l)
l = [1, 2, 3]
for i, x in enumerate(l):
    if i < 3: l.append(x * 10)
print(l, list(enumerate('ab', 1)), list(zip([1, 2], 'ab', (True, False))), list(zip()), list(map(lambda a, b: a + b, [1, 2], [3, 4])), list(filter(None, [0, 1, '', 'a'])), list(filter(lambda x: x > 1, [1, 2, 3])), list(map(str, [1, 2])))
def t(f):
    try: print(f())
    except Exception as x: print(type(x).__name__)
t(lambda: [].pop()); t(lambda: [1].remove(2)); t(lambda: [1].index(5)); t(lambda: [1].pop(3)); t(lambda: list(zip([1], [1, 2], strict=True))); t(lambda: [1, 2].index(2, 0, 1)); t(lambda: [1][1.0])
a = [1, 2, 3]; a[0], a[2] = a[2], a[0]; print(a, a[-1:], a[5:], a[:-1]); a += (4,); print(a); del a[0], a[0]; print(a)
print(list(range(5, 0, -2)), range(3), range(1, 9, 2), 3 in range(0, 9, 3), 4 in range(0, 9, 3), range(3) == range(0, 3), range(0) == range(5, 5), range(10).index(4), range(10).count(3), range(0, 10, 2)[2], bool(range(0)), tuple(range(2)), all([]), any([]), sum(range(5), 10), divmod(-7, 2), [*range(2)] * 2)
