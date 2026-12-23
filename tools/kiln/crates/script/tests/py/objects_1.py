class V:
    __slots__ = ('x', 'y')
    def __init__(s, x, y=0): s.x, s.y = x, y
    def __add__(s, o): return V(s.x + o.x, s.y + o.y) if isinstance(o, V) else NotImplemented
    def __radd__(s, o): return V(s.x + o, s.y)
    def __mul__(s, k): return V(s.x * k, s.y * k)
    __rmul__ = __mul__
    def __neg__(s): return V(-s.x, -s.y)
    def __eq__(s, o): return isinstance(o, V) and (s.x, s.y) == (o.x, o.y)
    def __hash__(s): return hash((s.x, s.y))
    def __lt__(s, o): return s.x < o.x
    def __repr__(s): return f'V({s.x}, {s.y})'
    def __str__(s): return 'v!'
    def __len__(s): return 2
    def __getitem__(s, i): return (s.x, s.y)[i]
    def __iter__(s): yield s.x; yield s.y
    def __contains__(s, v): return v == s.x
    def __bool__(s): return s.x != 0
    def __call__(s, *a): return a
    def __abs__(s): return 7
    def __format__(s, f): return f'<{f}>'
    def __matmul__(s, o): return 'mat'
    def __iadd__(s, o): s.x += o.x; return s
    def __divmod__(s, o): return 'dm'
    def __float__(s): return 1.25
    def __int__(s): return 3
    def __index__(s): return 1
v = V(1, 2); print(v, [v], v + V(1), 5 + v, v * 2, 2 * v, -v, v == V(1, 2), v != V(1, 2), v < V(2), v > V(0), max(V(1), V(3)), sorted([V(2), V(1)]), len(v), v[0], v[-1], list(v), 1 in v, bool(V(0)), v(1, 2), abs(v), f'{v:abc} {v} {v!r}', v @ 1, {v: 1}[V(1, 2)], float(v), int(v), [5, 6][v], sum([v, v]))
w = v; v += V(10); print(repr(w), w is v)
try: v + 'a'
except TypeError as e: print('te')
try: v - 1
except TypeError as e: print(e)
class B: pass
try: B() < B()
except TypeError as e: print(e)
try: len(B())
except TypeError as e: print(e)
try: B().foo
except AttributeError as e: print(e)
try: B()()
except TypeError as e: print(e)
try: iter(B())
except TypeError as e: print(e)
try: None.x
except AttributeError as e: print(e)
try: None[0]
except TypeError as e: print(e)
try: None()
except TypeError as e: print(e)
try:
    for x in 5: pass
except TypeError as e: print('it')
try: a, b = 5
except TypeError as e: print(e)
try: [1, 2]['a']
except TypeError as e: print(e)
try: a, b = [1]
except ValueError as e: print(e)
try: a, b = 1, 2, 3
except ValueError as e: print('many')
try: (1, 2)[5]
except IndexError as e: print('ix')
try: (1, 2)[0] = 1
except TypeError as e: print(e)
try: 'abc'[0] = 'x'
except TypeError as e: print(e)
try: -'a'
except TypeError as e: print(e)
try: 1 < 'a'
except TypeError as e: print(e)
