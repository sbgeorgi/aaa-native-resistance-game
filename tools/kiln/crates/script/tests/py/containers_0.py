d = {'b': 1, 'a': 2}; d['c'] = 3; d['b'] = 9; del d['a']; d['a'] = 0
print(d, list(d), d.get('z'), d.get('z', 5), d.pop('c'), d.pop('zz', None), d.setdefault('q', []), d, 'b' in d, len(d), d.popitem(), list(reversed(d)))
print({**d, 'b': 5}, d | {'x': 1}, dict(a=1, **{'b c': 2}), dict([(1, 2), (3, 4)]), dict.fromkeys('ab', 0), dict(zip('ab', (1, 2))), {1: 'a', 1.0: 'b', True: 'c'}, d.keys(), d.values(), d.items())
d |= {'k': 1}; print(d, sorted(d.keys() & {'k', 'b'}), sorted(d.keys() | {'m'}), d == dict(reversed(list(d.items()))))
try: d['nope']
except KeyError as e: print(e, repr(e), e.args)
try:
    for k in d: d[k + 'x'] = 1
except RuntimeError as e: print('rt')
try: {[]: 1}
except TypeError as e: print('te')
try: d.popitem(); {}.popitem()
except KeyError as e: print(e)
from collections import defaultdict, OrderedDict, Counter, deque, namedtuple
dd = defaultdict(list); dd['a'].append(1); print(dd, dd['b'], dict(dd), 'c' in dd, dd.get('c'), len(dd))
c = Counter('abracadabra'); print(c, c.most_common(2), c['z'], c + Counter('ab'), c - Counter('aab'), sum(c.values()), sorted(c.elements())[:3], c.total()); c.update('zzz'); print(c.most_common(1), c)
q = deque([1, 2, 3], maxlen=3); q.append(4); q.appendleft(0); print(q, q[0], q.popleft(), q.pop(), len(q)); q.extend([5, 6]); q.rotate(1); print(q, list(q), 5 in q); q.extendleft('ab'); print(q, q.maxlen, deque([1]))
P = namedtuple('P', 'x y z', defaults=[0]); p = P(1, 2); print(p, p.x, p[1], p._replace(x=5), p._asdict(), P._fields, p == (1, 2, 0), [*p], P(y=1, x=2), P._make([1, 2, 3]))
x, y, z = p; print(x, y, z, isinstance(p, tuple), hash(p) == hash((1, 2, 0)))
o = OrderedDict(a=1); o['b'] = 2; print(o, o == {'b': 2, 'a': 1})
