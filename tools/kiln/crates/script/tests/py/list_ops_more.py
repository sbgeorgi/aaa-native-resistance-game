l = [1, 2, 3, 4, 5]; l[1:3] = ['a']; print(l); l[1:1] = [7, 8]; print(l); l[::2] = [0] * len(l[::2]); print(l); del l[::2]; print(l); l[:] = []; print(l); l = list(range(6)); del l[-2:]; print(l); l[4:] = [9, 9]; print(l); l[2:4] = []; print(l); l += (1, 2); l *= 2; print(l); l[-1:] = 'xy'; print(l, l.count(1), l.index(1), l.index(1, 3))
try: l[::2] = [1]
except ValueError: print('VE')
a = [[0] * 2] * 2; a[0][0] = 1; print(a); b = [[0] * 2 for _ in range(2)]; b[0][0] = 1; print(b); print([1, 2] == [1, 2], [1, 2] < [1, 3], [1] < [1, 0], [] < [0], (1, 2) == [1, 2], [1, 2] is [1, 2], [[1]] == [[1.0]], [1, 2] + [3], [0] * -1, 2 * [1])
s = [3, 1, 2]; t = s; s = s + [4]; print(t, s); t2 = t; t += [5]; print(t2); s.reverse(); print(s); s.insert(-1, 'i'); s.insert(99, 'e'); s.insert(-99, 'b'); print(s, s.pop(0), s.pop(), s.pop(-2)); c = s.copy(); c.clear(); print(s, c); r = [1]; r.append(r); print(r, len(r)); s.extend(x for x in 'ab'); print(s); m = [1, 2, 3, 4]
for v in m:
    if v == 2: m.remove(v)
print(m); print([0, 1, 2, 3][-3:-1], [1, 2, 3][5:], [1, 2, 3][::-2], [1, 2, 3][-100:100], (1, 2, 3)[1:], 'hello'[1:-1:2], [1, 2, 3][slice(None, None, -1)], list(range(10))[7:2:-2], tuple('ab') + (1,), (1,) * 3, (1, 2).index(2), (1, 1).count(1))
