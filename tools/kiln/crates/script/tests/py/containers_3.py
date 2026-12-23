class E(Exception):
    def __init__(self, a, b=2): super().__init__(a); self.b = b
def f(k):
    try:
        print('try', k)
        if k == 1: raise E('x')
        if k == 2: return 'ret'
        if k == 3: raise KeyError('q')
        if k == 4: {}['z']
    except E as e: print('E', e, e.b, e.args); return 'e'
    except (KeyError, IndexError) as e: print(type(e), e); raise ValueError('new') from e
    else: print('else'); return 'else'
    finally: print('fin', k)
for k in range(5):
    try: print(f(k))
    except ValueError as e: print(repr(e), repr(e.__cause__))
def g():
    for i in range(3):
        try:
            if i == 1: continue
            if i == 2: break
            print('body', i)
        finally: print('f', i)
    try: return 1
    finally: return 2
print(g())
def h():
    x = 1
    try: return x
    finally: x = 5
print(h())
try: raise E
except TypeError as e: print('te')
try:
    try: raise ValueError('a')
    finally: print('inner')
except ValueError:
    try: raise
    except ValueError as e2: print('re', e2)

try: assert 1 == 2, 'msg'
except AssertionError as e: print(e, e.args)
try: assert 0
except AssertionError as e: print(repr(e), str(e) == '')
print(issubclass(E, Exception), E.__mro__, E.__name__, E.__bases__, isinstance(E(1), Exception), str(E('a')), repr(E('a')), str(Exception(1, 2)), str(Exception()), repr(Exception()), Exception('a') == Exception('a'), OSError(2, 'nope'))
class M:
    def __enter__(self): print('en'); return 5
    def __exit__(self, t, v, tb): print('ex', t, v); return t is ValueError
with M() as m, M(): print(m); raise ValueError('v')
try:
    with M(): raise KeyError('k')
except KeyError: print('out')
with (M() as a, M() as b): print(a, b)
def w():
    with M(): return 'r'
print(w())
for i in range(2):
    with M(): continue
else: print('for-else')
while True: break
else: print('no')
try: 1 / 0
except Exception as e: print(type(e).__name__, e, e.__class__.__name__)
for t in ('1 % 0', '1 // 0.0', '1.0 / 0', '1 % 0.0', '0.0 ** -1', '0 ** -1'):
    try: eval(t) if False else {'1 % 0': lambda: 1 % 0, '1 // 0.0': lambda: 1 // 0.0, '1.0 / 0': lambda: 1.0 / 0, '1 % 0.0': lambda: 1 % 0.0, '0.0 ** -1': lambda: 0.0 ** -1, '0 ** -1': lambda: 0 ** -1}[t]()
    except ZeroDivisionError as e: print(t, e)
