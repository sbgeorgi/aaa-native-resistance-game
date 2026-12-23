a = list(range(10))
for s in [slice(None, None, -1), slice(None, None, -2), slice(8, 2, -1), slice(2, 8, -1), slice(-1, -5, -1), slice(-100, 100), slice(100, -100, -3), slice(None, 3, -1), slice(3, None, -1), slice(-3, None), slice(0, 0), slice(5, 5, -1), slice(None, None, 100), slice(None, None, -100), slice(1, 9, 3), slice(0, -1, 2)]:
    print(s, a[s], tuple(a)[s], 'abcdefghij'[s], bytes(a)[s], range(10)[s], list(range(10)[s]) == a[s], s.indices(10))
b = a[:]
b[2:5] = ['x']; print(b)
b[1:1] = [7, 8]; print(b)
b[::2] = [0] * len(b[::2]); print(b)
b[5:2] = ['ins']; print(b)
b[::-1] = list(range(len(b))); print(b)
del b[::3]; print(b)
del b[-1]; print(b)
del b[1:3]; print(b)
c = list(range(10)); del c[::-2]; print(c)
c[len(c):] = 'xyz'; print(c)
c[-2:] = []; print(c)
c[:0] = (1, 2); print(c)
try: c[::2] = [1]
except ValueError as e: print(e)
try: a[::0]
except ValueError as e: print(e)
try: a['1']
except TypeError as e: print('te')
print('héllo wörld'[::-1], 'héllo'[1:3], 'héllo'[-4])
print(a[True], a[-10])
s = slice(1, 5, 2); print(s.start, s.stop, s.step, s == slice(1, 5, 2))
l = [1, 2, 3]; l[1:2] = l; print(l)
l = [1, 2, 3]; l += l; print(l); l *= 2; print(l); l[:] = []; print(l)
print(range(10, 0, -3)[1:], range(10, 0, -3)[-1], range(0, 10, 3)[::-1], len(range(10, 0, -3)))
