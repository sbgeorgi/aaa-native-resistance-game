d = {'a': 1, 'b': 2}; print(d.setdefault('a', 5), d.setdefault('c', []), d.pop('a'), d.pop('z', None), d); d.update({'x': 1}, y=2); d.update([('p', 1)]); print(d, d.popitem(), list(d.items())[-1], 'x' in d, d.keys() & {'x', 'q'}, sorted(d.keys() | {'q'}), d.get('no', 'df')); d2 = d | {'x': 5}; d |= {'n': 0}; print(d2, d, dict(zip('ab', range(2))), dict.fromkeys('ab', 0), {1: 'a', 1.0: 'b', True: 'c'}, {(1, 2): 3}[(1, 2)], {None: 1, 'k': None})
print({'a': 1, 'b': 2} == {'b': 2, 'a': 1}, list(reversed({'a': 1, 'b': 2})), len({}), [k for k in d], list(d.values()), {'a': {'b': [1]}}['a']['b'][0], max(d2, key=lambda k: str(d2[k])), str({'a': "it's", 1: 2.0}), {**d2}, sorted(d2.items(), key=lambda kv: str(kv[1])))
d = {i: i * i for i in range(50)}
for i in range(0, 50, 2): del d[i]
d[0] = 'z'; d[1] = 'one'; print(d)
try:
    for k in d: d[k + 100] = 1
except RuntimeError: print('RE')
try: d['nokey']
except KeyError as e: print(repr(e))
c = d.copy(); c[7] = 0; print(d[7], c[7], d.items() == d.copy().items(), 3 in d.values() if False else '', (1, 'one') in d.items()); g = {}
for w in 'the cat the dog'.split(): g[w] = g.get(w, 0) + 1
print(g, sorted(g, key=g.get, reverse=True)[0]); n = {}; n.setdefault('l', []).append(1); n.setdefault('l', []).append(2); print(n); d.clear(); print(d, bool(d))
