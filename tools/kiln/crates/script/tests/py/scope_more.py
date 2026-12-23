x = 'g'
def b():
    try: print(z)
    except UnboundLocalError: print('ULE')
    except NameError: print('NE')
    z = 1
b()
def c():
    def inner(): return q
    try: inner()
    except NameError: print('NE free')
    q = 1; return inner()
print(c())
def d():
    global made
    made = 5
d(); print(made)
def e(x): x = x + 'l'; return x
print(e(x), x); len_ = len; len = lambda v: 'mine'; print(len('a')); del len; print(len('ab'))
class K:
    a = 1
    b = a + 1
    def f(self): return K.a, self.b
    a = 5
print(K().f(), K.a); del K.a; print(hasattr(K, 'a'))
for i in range(2): last = i
print(i, last); f = [i for i in 'zz']; print(i)
def outer(a, b=[1]):
    c = 3
    def mid(d):
        e = a + d
        def inn(): return a, b, c, d, e
        return inn
    return mid
print(outer(1)(2)()); import math as m, sys as _s; print(m.pi > 3, _s.argv is not None)
if False: never = 1
try: never
except NameError: print('never')
def f(a, b): a, b = b, a; return a, b
print(f(1, 2), (lambda a: [a for a in range(a)])(3)); fn = lambda: (yield 1); print(list(fn()))
