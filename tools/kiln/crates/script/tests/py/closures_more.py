def acc():
    n = 0
    def add(k=1):
        nonlocal n
        n += k; return n
    return add
a, b = acc(), acc(); a(); a(5); b(); print(a(), b()); fs = [lambda: i for i in range(3)]; print([f() for f in fs]); fs = [lambda i=i: i for i in range(3)]; print([f() for f in fs])
def mk():
    out = []
    for i in range(3):
        def f(): return i
        out.append(f)
    i = 99
    return [f() for f in out]
print(mk()); compose = lambda *fs: lambda x: (compose(*fs[1:])(fs[0](x)) if fs else x); print(compose(lambda x: x + 1, lambda x: x * 2)(3))
def deco(n):
    def outer(f):
        def inner(*a, **k): return [f(*a, **k)] * n
        return inner
    return outer
@deco(2)
@deco(1)
def g(x, y=1): return x + y
print(g(1), g(1, y=5)); Y = lambda f: (lambda x: x(x))(lambda y: f(lambda *a: y(y)(*a))); print(Y(lambda s: lambda n: 1 if n < 2 else n * s(n - 1))(10))
def late():
    def f(): return later
    later = 7
    return f()
print(late())
def mut(x, acc=[]): acc.append(x); return acc
mut(1); print(mut(2), mut(3, []), mut.__name__); f = mk; f.tag = 5; print(f.tag, mk.tag)
