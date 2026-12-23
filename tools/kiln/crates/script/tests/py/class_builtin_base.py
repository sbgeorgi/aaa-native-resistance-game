class L(list):
    def total(s): return sum(s)
l = L([1, 2]); l.append(3); print(l, l.total(), len(l), l[0], l == [1, 2, 3], isinstance(l, list), l + [4], type(l + [4]).__name__, l[1:], sorted(l, reverse=True), 3 in l)
class D(dict):
    def __missing__(s, k): return 'miss ' + str(k)
    def __getattr__(s, k): return s[k]
d = D(a=1); d['b'] = 2; print(d['a'], d['zz'], d.b, d.get('zz'), dict(d), len(d), 'a' in d, list(d.items()), isinstance(d, dict), {**d})
class S(str):
    def shout(s): return s.upper() + '!'
s = S('hi'); print(s.shout(), s + 'x', len(s), s == 'hi', {s: 1}['hi'], f'{s:>4}')
class I(int):
    def __repr__(s): return f'I({int(s)})'
i = I(5); print(i, i + 1, repr(i), [i], i == 5, i > 3, int(i))
class T(tuple):
    def __new__(cls, a, b): return super().__new__(cls, (a, b))
    @property
    def first(self): return self[0]
t = T(1, 2); print(t, t.first, t == (1, 2), len(t)); a, b = t; print(a, b)
class E(Exception):
    def __str__(s): return 'custom'
try: raise E('x')
except E as e: print(e, e.args, f'{e}')
class F(float): pass
print(F(1.5) + 1, F(2) * 2)
