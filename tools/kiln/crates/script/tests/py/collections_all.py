from collections import defaultdict, Counter, OrderedDict, namedtuple, deque
d = defaultdict(list); d['a'].append(1); d['b'] += [2]; print(d, d['c'], len(d), dict(d), 'z' in d, d.get('z'), isinstance(d, dict))
c = Counter('abracadabra'); print(c, c.most_common(2), c['z'], sum(c.values()), c + Counter('a'), c - Counter('aaaaab'), sorted(c.elements())[:3], Counter(a=2) == Counter('aa')); c.update('zz'); print(c['z']); c['a'] -= 1; print(c['a'], Counter([3, 1, 3]))
P = namedtuple('P', 'x y', defaults=[5]); p = P(1); print(p, p.x, p[1], p._replace(x=9), p._asdict(), P._fields, p == (1, 5), len(p), [*p], P(*[3, 4]), P(x=1, y=2), {p: 1}[(1, 5)], sorted([P(2, 1), P(1, 2)])); x, y = p; print(x, y)
q = deque([1, 2, 3], maxlen=3); q.append(4); q.appendleft(0); print(q, q[0], len(q), q.pop(), q.popleft(), list(q)); q = deque('ab'); q.extend('cd'); q.rotate(1); print(q, 'a' in q, list(reversed(q)), bool(deque())); q.extendleft([1, 2]); print(q); q.clear(); print(q)
o = OrderedDict([('a', 1), ('b', 2)]); o.move_to_end('a'); print(list(o), o.popitem(last=False), o == {'a': 1})
dd = defaultdict(lambda: defaultdict(int)); dd['x']['y'] += 1; print(dd['x']['y'], {k: dict(v) for k, v in dd.items()}); di = defaultdict(int, a=1); print(di['a'], di['q'])
