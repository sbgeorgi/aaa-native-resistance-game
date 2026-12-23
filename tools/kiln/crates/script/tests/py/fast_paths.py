# what the interpreter does without its general routes must not be told apart from them
class A:
    k = 1
    def __init__(self, x=0): self.x = x
    def m(self): return "A.m"
    @property
    def p(self): return self.x * 2
class B(A): pass
def look(o): return (o.m(), o.k, o.p, o.x)
b = B(3)
print(look(b), look(b))
A.m = lambda self: "new m"
A.k = 2
print(look(b))
B.k = 5
B.m = lambda self: "B.m"
print(look(b))
B.p = property(lambda self: "B.p")
print(look(b))
del B.k, B.m, B.p
print(look(b))
b.m = lambda: "own"
b.k = 9
print(look(b))
def put(o, v): o.x = v
put(b, 1)
A.__setattr__ = lambda self, n, v: print("set", n, v)
put(b, 2)
print(b.x)
del A.__setattr__
put(b, 4)
print(b.x)
def make(): return A(6).x
print(make())
def init(self, x=0): self.x = -x if isinstance(x, int) else x
A.__init__ = init
print(make())
class C:
    def __init__(self): return 1
try: C()
except TypeError as e: print(e)

# temporaries that hold the last reference to what is read from them
def temps():
    return A([1, 2]).x, [[1], [2]][1], ([3], [4])[-1], {"a": [5]}["a"], A(A([6])).x.x, [x for x in ([7], [8])]
print(temps())
[0][0] = [1]
v = [[1], [2]]
v[0] = v
v[-1] = 3
print(v[1], v[0] is v)
def loops(l):
    out = []
    for x in l:
        if len(l) < 6: l.append(x + 1)
        out.append(x)
    return out
print(loops([1]), loops([]))
for x in [[1, 2], [3]]:
    for x in x: print(x, end=" ")
print()
def kw(n, *, step=1): return 0 if n <= 0 else 1 + kw(n - step, step=step)
print(kw(600), kw(600, step=2))

# numbers
n = float("nan")
tests = (lambda a, b: a < b, lambda a, b: a <= b, lambda a, b: a > b, lambda a, b: a >= b, lambda a, b: a == b, lambda a, b: a != b)
print([f(a, b) for a, b in ((1, 2), (2, 2), (2.0, 2), (3, 2.5), (n, 1), (1, n), (2**53 + 1, 2.0**53), (2.0**53, 2**53 + 1), (True, 1)) for f in tests])
def when(a, b):
    r = ""
    if a < b: r += "<"
    if a <= b: r += "l"
    if a > b: r += ">"
    if a >= b: r += "g"
    if a == b: r += "="
    if not a != b: r += "e"
    return r
few = (1, 1.0, 2, 2.5, n, 2**53 + 1, 2.0**53, "a", "b")
print([when(a, b) for a in few for b in few if isinstance(a, str) == isinstance(b, str)])
print([(a % b, a // b) for a in (7, -7, 0, 7.5, -7.5) for b in (3, -3, 2.5)], [a & 6 for a in (7, -7)])
print(min(1, 2), max(1, 2), min(2, 1.0), max((3, 1.5, 9)), min((4,)), max("b", "a"), min((1, 1.0)), max((True, 1)), min([3, 2]), max(1, 5, key=lambda x: -x))
for bad in ((), (1, "a"), 5):
    try: print(min(bad))
    except (TypeError, ValueError) as e: print(type(e).__name__)

# text
x = [0.5, 1.5, 2.5, 0.125, 0.375, 2.675, 1.005, 0.0, -0.0, -0.04, 1e-300, 5e-324, 123456.789, 999.9999999, 1e8 + 0.05, 999999999.99999, 1e9, 1e22, -1.25, 3.0, 1 / 3]
for a in x: print(f"{a:.0f} {a:.1f} {a:.2f} {a:.4f} {a:.9f} {-a:.3f}")
i = -9223372036854775807 - 1
print(f"{i} {0} {-5}{10}|{i:d}", f"{7}", f"{'s'}", f"{True} {None} {1.5} {[1]}", f"{3!r:>4}", f"{'':>2}|")
print("-".join(["a"]), "-".join(()), "".join(str(c) for c in range(12)), len("ab".join(["xy"] * 200000)))
try: ",".join(["a", 1])
except TypeError as e: print("TypeError")

# dicts and lists
d = {}
print(d.get(1), d.get(1, 2), d.setdefault(1, []), d.setdefault(1, 5), d.get(1.0), d.get(True))
d.setdefault((1, 2.0), []).append(3)
print(d, d.get((1.0, 2)), [].append(1))
for i in range(3000): d[(i, i + 1)] = i
for i in range(0, 3000, 2): del d[(i, i + 1)]
print(len(d), d[(2999, 3000)], d.get((4, 5)), sum(d[(i, i + 1)] for i in range(1, 3000, 2)))
try: {}.get([])
except TypeError as e: print("TypeError")
a, (b, c) = 1, (2, 3)
a, b = b, a
print(a, b, c)
try: a, b = (1, 2, 3)
except ValueError as e: print("ValueError")
def swap(t):
    t, u = t
    return t, u
print(swap(("x", ["y"])))

# generators
def g():
    x = yield 1
    print("got", x)
    try: yield 2
    except KeyError: yield 3
    return 4
def h(): print("ret", (yield from g()))
i = h()
print(next(i), i.send("v"), i.throw(KeyError()), list(i))
print(sum(x * y for x in range(5) for y in (x, 2)))
