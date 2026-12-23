x = 1
def f():
    x = 2
    def g():
        nonlocal x
        x += 1
        return x
    return g(), x
print(f(), x)
def h():
    global x, newglob
    x = 10; newglob = 'n'
h(); print(x, newglob)
def u():
    try: print(y)
    except UnboundLocalError as e: print(type(e).__name__)
    y = 1
u()
def v():
    try: return undefined_name
    except NameError as e: return str(e)
print(v())
class A:
    x = 5
    y = [x for _ in range(2)] if False else x
    def get(self): return x
    z = x + 1
print(A.x, A.y, A.z, A().get())
def outer():
    a = 1
    class B:
        b = a
        def m(self): return a
    a = 2
    return B.b, B().m()
print(outer())
def d():
    z = 1
    del z
    try: z
    except UnboundLocalError as e: print('unbound')
d()
print([x for x in range(3)], x)
i = 'keep'
for i in range(3): pass
print(i)
def q():
    for k in []: pass
    try: return k
    except UnboundLocalError: return 'unbound k'
print(q())
try:
    raise ValueError('v')
except ValueError as err: pass
try: err
except NameError as e2: print(e2)
