d = {'b': 1, 'a': 2}
d['c'] = 3; d['b'] = 9; print(d); del d['a']; d['a'] = 5; print(d, list(d), list(d.values()), list(d.items()))
print(d.pop('b'), d.pop('zz', None), d.popitem(), d, d.setdefault('n', []), d.setdefault('n', 1), d.get('q'), d.get('q', 7))
d.update({'x': 1}, y=2); d.update([('z', 3)]); print(d, len(d), 'x' in d, 'q' not in d)
e = d.copy(); e['x'] = 100; print(d['x'], e['x'], {**d, 'x': 0, **{'w': 1}}, d | {'x': 5}, dict(a=1, **{'b': 2}), dict([(1, 2)]), dict(zip('ab', [1, 2])))
print({1: 'a', 1.0: 'b', True: 'c'}, {i % 3: i for i in range(7)}, dict.fromkeys('aba', 0), dict.fromkeys([1, 2]))
d |= {'new': 1}; print(d); d.clear(); print(d, bool(d))
k = {(1, 2): 'a', (1, (2, 3)): 'b', None: 'n', 'x': 1, 1.5: 'f', frozenset([1]): 'fs'}
print(k[1, 2], k[(1, (2, 3))], k[None], k[1.5], k[frozenset({1})], k)
try:
    q = {1: 1, 2: 2}
    for x in q: q[x + 10] = 1
except RuntimeError as e: print('changed')
print(d.keys() == set(), {'a': 1, 'b': 2}.keys() & {'a'}, {'a': 1}.keys() | {'b'} >= {'a'}, {'a': 1}.items() == {('a', 1)}, {'a': 1, 'b': 2}.keys() - {'a'})
print(list(reversed({'a': 1, 'b': 2})), list(reversed({'a': 1, 'b': 2}.values())), sorted({'b': 1, 'a': 2}), sorted({'b': 1, 'a': 2}.items(), key=lambda kv: kv[1]), max({'b': 1, 'a': 2}, key={'b': 1, 'a': 2}.get), {'a': {}}, [*{'a': 1}], str({'a': 'b'}), repr({}.keys()), {'a': 1}.keys(), {'a': 1}.values(), {'a': 1}.items())
def t(f):
    try: print(f())
    except Exception as x: print(type(x).__name__)
t(lambda: {}.popitem()); t(lambda: {}.pop('a')); t(lambda: dict([1])); t(lambda: dict([(1, 2, 3)])); t(lambda: {1: 2}[3]); t(lambda: {'a': 1}[('b', 1)])
big = {i: i * i for i in range(1000)}
for i in range(0, 1000, 2): del big[i]
for i in range(5): big[i] = -i
print(list(big.items())[:3], list(big.items())[-6:], len(big), sum(big.values()))
self_d = {}; self_d['me'] = self_d; print(self_d); sl = [1]; sl.append(sl); print(sl)
