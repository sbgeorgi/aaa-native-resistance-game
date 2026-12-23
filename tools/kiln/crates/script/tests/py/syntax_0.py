# scoping
x = 1
def f():
    try: print(x)
    except UnboundLocalError as e: print(type(e).__name__)
    x = 2
f()
def g():
    def h(): return y
    try: h()
    except NameError as e: print(type(e).__name__)
    y = 5
    print(h())
    del y
    try: h()
    except NameError as e: print(type(e).__name__)
g()
class A:
    x = 5
    y = [x for _ in range(2)]
    z = [i * 2 for i in range(x)]
    def m(self): return x
    w = lambda self: x
print(A.y, A.z, A().m(), A().w())
def outer():
    n = 0
    def inc():
        nonlocal n
        n += 1
        return n
    def get(): return n
    return inc, get
i, g = outer(); i(); i(); print(g())
fs = [lambda: k for k in range(3)]; print([q() for q in fs])
fs = [lambda k=k: k for k in range(3)]; print([q() for q in fs])
def gen():
    for k in range(3): yield lambda: k
print([q() for q in gen()], [q() for q in list(gen())])
try:
    try: 1 / 0
    except ZeroDivisionError as e: pass
    print(e)
except NameError as z: print('ne')
