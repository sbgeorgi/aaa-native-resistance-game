from collections import Counter, OrderedDict, defaultdict, deque, namedtuple
c = Counter([1, 1, 2]); c[3] += 5; c.subtract([1]); print(c, c[9], dict(c), Counter(a=2) == Counter('aa'), Counter({'x': 3}).most_common(), Counter('ab') | Counter('bb'), Counter('ab') & Counter('bb'), list(Counter('aab').elements()), max(c, key=c.get), sum(Counter('abc').values()), 'q' in c, c.pop(3), len(c))
d = deque('abc'); d.rotate(-1); print(d, d.index('a'), d.count('b')); d.remove('a'); d.insert(1, 'z'); d.reverse(); print(d, d[-1], bool(deque()), [*d], deque(range(5), 2), d == deque(['b', 'z', 'c']), list(reversed(d))); d.clear(); print(len(d))
try: d.popleft()
except IndexError as e: print(e)
dd = defaultdict(lambda: [0, 0]); dd['a'][1] += 2; dd['b']; print(dict(dd), 'c' in dd, list(dd)); n = defaultdict(lambda: defaultdict(int)); n[1][2] += 1; print({k: dict(v) for k, v in n.items()}, dd.setdefault('z', 5), dd.pop('a'))
P = namedtuple('P', ['x', 'y']); p = P(3, y=4); print(p, p + (5,), p < P(3, 5), {p: 1}[(3, 4)], P(*[1, 2]), max(P(1, 2), P(1, 3)), [x + y for x, y in [p]], p._fields, p.index(4), len(p), p[::-1])
try: p.x = 1
except AttributeError: print('ro')
try: P(1)
except TypeError: print('args')
o = OrderedDict([('a', 1), ('b', 2)]); o.move_to_end('a'); o.move_to_end('a', last=False); print(o, list(o.items()))
