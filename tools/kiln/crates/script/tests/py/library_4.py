# generators with state, pipelines and recursion through yield from
def walk(t, d=0):
    yield d, t[0]
    for c in t[1:]: yield from walk(c, d + 1)
print(list(walk(('a', ('b', ('c',)), ('d',)))))
def chunks(it, n):
    b = []
    for x in it:
        b.append(x)
        if len(b) == n: yield b; b = []
    if b: yield b
print(list(chunks(range(7), 3)), [sum(c) for c in chunks((i * i for i in range(6)), 2)])
def primes():
    s = {}
    q = 2
    while True:
        if q not in s: yield q; s[q * q] = [q]
        else:
            for p in s.pop(q): s.setdefault(p + q, []).append(p)
        q += 1
p = primes(); print([next(p) for _ in range(20)])
def inter(*its):
    its = [iter(i) for i in its]
    while its:
        for i in its[:]:
            try: yield next(i)
            except StopIteration: its.remove(i)
print(list(inter('abc', [1], (x for x in 'yz'))))
g = (print('eval', x) or x for x in range(3)); print('lazy'); next(g); print(list(g)); z = zip([1, 2, 3], (y for y in 'ab')); print(list(z)); e = enumerate('ab', start=5); print(next(e), list(e)); m = map(lambda a, b=2: a * b, [1, 2]); print(next(m), [*m]); print([*zip(*[iter(range(6))] * 2)])
r = iter(range(3)); print(next(r), list(r), list(r)); f = filter(lambda q: q % 2, range(6)); print(list(f)); it = iter([1, 2, 3]); print([(x, next(it, None)) for x in it]); l = [1, 2, 3]; print([l.remove(x) or x for x in l], l)
d = {'a': 1, 'b': 2}; it = iter(d.items()); print(next(it), list(it)); print(next(reversed(d)), [k for k in d.copy() if d.pop(k)], d)
