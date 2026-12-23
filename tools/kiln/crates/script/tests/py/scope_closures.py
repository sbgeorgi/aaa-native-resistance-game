fs = [lambda: i for i in range(3)]
print([f() for f in fs])
fs = [lambda i=i: i for i in range(3)]
print([f() for f in fs])
fs = []
for k in range(3):
    def g(): return k
    fs.append(g)
print([f() for f in fs])
def mk():
    out = []
    for j in range(3):
        out.append(lambda: j)
    j = 99
    return out
print([f() for f in mk()])
def counter():
    n = 0
    def inc(by=1):
        nonlocal n
        n += by
        return n
    def get(): return n
    return inc, get
a, b = counter(); c, d = counter()
a(); a(5); c()
print(b(), d())
def deep():
    x = 'a'
    def l1():
        def l2():
            def l3():
                nonlocal x
                x += 'b'
            l3()
            return x
        return l2()
    return l1(), x
print(deep())
def fact(n): return 1 if n < 2 else n * fact(n - 1)
print(fact(20))
def argclos(a, *b, c=3, **d):
    return lambda: (a, b, c, d)
print(argclos(1, 2, 3, c=4, e=5)())
gen = (x * m for m in [2, 3] for x in range(m))
m = 100
print(list(gen))
print([[i * j for j in range(3)] for i in range(3)])
print({k: (lambda v: v + k)(1) for k in range(3)})
def shadow(list): return [len(x) for x in list]
print(shadow(['a', 'bb']))
z = [y := 5, y ** 2]
print(z, y)
def wal(xs):
    return [t for x in xs if (t := x * 2) > 2], t
print(wal([1, 2, 3]))
def default_mut(x, acc=[]):
    acc.append(x); return acc
print(default_mut(1), default_mut(2))
