class R:
    log = []
    def __init__(s, n): s.n = n
    def __enter__(s): R.log.append('+' + s.n); return s.n
    def __exit__(s, *a): R.log.append('-' + s.n + (a[0].__name__ if a[0] else '')); return s.n == 'x'
with R('a') as p, R('b') as q: R.log.append(p + q)
with R('x'): raise KeyError
def f():
    for i in range(3):
        with R(str(i)):
            if i == 1: return 'ret'
print(f(), R.log); a = [1, 2, 3]; del a[1]; print(a); d = {'k': 1, 'j': 2}; del d['k']; print(d); x = 1; del x
try: x
except NameError: print('gone')
b = 1; c = 2; del b, c; o = R('o'); del o.n; print(hasattr(o, 'n')); g = 0
def inc():
    global g
    g += 1
    def inner():
        global g
        g += 10
    inner()
inc(); print(g)
def outer():
    v = 1
    def a():
        nonlocal v; v = 2
        def b():
            nonlocal v; v += 5
        b()
    a(); return v
print(outer()); t = (del_ := 5); print(t, del_)
def loop():
    fs = {}
    for name in ('a', 'b'):
        def h(x, name=name): return name + x
        fs[name] = h
    return fs['a']('1'), fs['b']('2')
print(loop())
