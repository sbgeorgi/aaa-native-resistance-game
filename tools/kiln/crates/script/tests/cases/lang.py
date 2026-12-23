# every line printed here must match CPython 3.13 (expected output in lang.out)
import sys

# --- calls, defaults, star args, keyword-only
def f(a, b=2, *args, c=3, **kw):
    return (a, b, args, c, kw)
print(f(1), f(1, 5, 6, 7, c=8, d=9), f(*[1, 2, 3], **{"c": 4, "z": 5}), f(b=1, a=0))
def g(a, /, b, *, c): return a + b + c
print(g(1, b=2, c=3))
def trap(call):
    try:
        print(call())
    except Exception as e:
        print(type(e).__name__, str(e).split(";")[0])
def h(x, acc=[]):
    acc.append(x)
    return acc
print(h(1), h(2), h(3, []), h(4))

# --- closures and scopes
fs = [lambda: i for i in range(3)]
print([q() for q in fs])
fs = [lambda i=i: i for i in range(3)]
print([q() for q in fs])
def counter():
    n = 0
    def inc(k=1):
        nonlocal n
        n += k
        return n
    return inc
c1, c2 = counter(), counter()
print(c1(), c1(5), c2(), c1())
total = 0
def add():
    global total, fresh
    total += 1
    fresh = "new"
add(); add()
print(total, fresh)
x = "outer"
def shadow():
    r = [x for x in range(3)]
    return r, x
print(shadow())
def late():
    try:
        print(undefined_yet)
    except NameError:
        print("name error")
    y = 1
    del y
    try:
        print(y)
    except UnboundLocalError:
        print("unbound")
late()

# --- control flow
for i in range(5):
    if i == 1: continue
    if i == 4: break
    print(i, end=" ")
else:
    print("never")
print()
for i in range(2): pass
else: print("else ran", i)
n = 0
while n < 3:
    n += 1
else:
    print("while else", n)
print(1 < 2 < 3, 1 < 3 < 2, 1 == 1.0 != 2, not 1 in [2], 3 not in (1, 2))
print(0 or "a", 1 and "b", None or 0 or [], "x" if n > 5 else "y")
a = b = [1]
a += [2]
print(b, a is b)
a, b = 1, 2
a, b = b, a
print(a, b)
(p, *q), r = (1, 2, 3), 4
print(p, q, r)
*q, r = "abc"
print(q, r)
l = [0, 0, 0]
i = 0
i, l[i] = 1, 9
print(i, l)
if (m := 5) > 3: print("walrus", m)
print([y := 1, y ** 2])

# --- try / finally / with
def t1():
    for i in range(3):
        try:
            if i == 1: continue
            if i == 2: return "ret"
            print("body", i)
        finally:
            print("fin", i)
print(t1())
def t2():
    try:
        return "a"
    finally:
        return "b"
print(t2())
def t3():
    try:
        raise ValueError("v")
    except (KeyError, ValueError) as e:
        try:
            raise TypeError("t") from e
        except TypeError as e2:
            return repr(e2), repr(e2.__cause__), e2.args
    else:
        return "else"
print(t3())
def t4():
    while True:
        try:
            try:
                1 / 0
            finally:
                print("inner")
        except ZeroDivisionError as e:
            print(e)
            break
        else:
            print("no")
    return "done"
print(t4())
class CM:
    def __init__(self, name, eat=False): self.name, self.eat = name, eat
    def __enter__(self): print("enter", self.name); return self
    def __exit__(self, t, v, tb): print("exit", self.name, t and t.__name__, v); return self.eat
with CM("a") as a, CM("b", True):
    raise KeyError("k")
print("after")
def t5():
    with CM("r"):
        return 5
print(t5())
def t6():
    for i in range(3):
        with CM(i):
            if i == 1: break
t6()
class MyErr(ValueError):
    def __init__(self, code): super().__init__(f"code {code}"); self.code = code
try:
    raise MyErr(7)
except ValueError as e:
    print(e, e.code, isinstance(e, MyErr))
try:
    try: raise KeyError("a")
    except KeyError: raise
except LookupError as e: print(repr(e), str(e))
trap(lambda: assert_it(0))
def assert_it(v): assert v, "must be set"
trap(lambda: assert_it(0))

# --- generators
def gen(n):
    got = None
    for i in range(n):
        got = yield (i, got)
    return "end"
g1 = gen(3)
print(next(g1), g1.send("s"), next(g1))
try: next(g1)
except StopIteration as e: print("stop", e.value)
def deleg():
    r = yield from gen(2)
    print("r", r)
    yield from [7, 8]
print(list(deleg()))
def closing():
    try:
        yield 1
        yield 2
    finally:
        print("closed")
g2 = closing(); next(g2); g2.close()
g3 = closing(); next(g3)
trap(lambda: g3.throw(ValueError("thrown")))
print(sum(i * i for i in range(10)), list(x * y for x in range(3) for y in range(x) if x != y))
def fib():
    a, b = 0, 1
    while True:
        yield a
        a, b = b, a + b
for v in fib():
    if v > 50: break
    print(v, end=",")
print()

# --- classes
class Base:
    kind = "base"
    count = 0
    def __init__(self, v): self.v = v; Base.count += 1
    def show(self): return f"{type(self).__name__}:{self.v}:{self.kind}"
    @property
    def double(self): return self.v * 2
    @double.setter
    def double(self, x): self.v = x / 2
    @staticmethod
    def st(a): return a + 1
    @classmethod
    def make(cls, v): return cls(v)
    def __repr__(self): return f"<{self.show()}>"
class Kid(Base):
    kind = "kid"
    def __init__(self, v, w): super().__init__(v); self.w = w
    def show(self): return super().show() + f":{self.w}"
    @classmethod
    def make(cls, v): return cls(v, "made")
k = Kid(3, "w")
print(k.show(), k.double, Kid.st(4), k.st(1), Kid.make(9), Base.make(1), Base.count)
k.double = 10
print(k.v, isinstance(k, Base), issubclass(Kid, Base), type(k) is Kid, k.__class__.__name__)
trap(lambda: k.nope)
class A:
    def who(self): return "A"
class B(A):
    def who(self): return "B" + super().who()
class C(A):
    def who(self): return "C" + super().who()
class D(B, C):
    def who(self): return "D" + super().who()
print(D().who(), [c.__name__ for c in D.__mro__])
class Vec:
    __slots__ = ("x", "y")
    def __init__(self, x, y): self.x, self.y = x, y
    def __add__(self, o): return Vec(self.x + o.x, self.y + o.y) if isinstance(o, Vec) else NotImplemented
    def __mul__(self, k): return Vec(self.x * k, self.y * k)
    __rmul__ = __mul__
    def __matmul__(self, o): return self.x * o.x + self.y * o.y
    def __neg__(self): return Vec(-self.x, -self.y)
    def __eq__(self, o): return isinstance(o, Vec) and (self.x, self.y) == (o.x, o.y)
    def __hash__(self): return hash((self.x, self.y))
    def __lt__(self, o): return self.x < o.x
    def __getitem__(self, i): return (self.x, self.y)[i]
    def __len__(self): return 2
    def __iter__(self): yield self.x; yield self.y
    def __bool__(self): return bool(self.x or self.y)
    def __call__(self, z): return self.x + z
    def __contains__(self, v): return v in (self.x, self.y)
    def __repr__(self): return f"Vec({self.x}, {self.y})"
    def __format__(self, s): return f"<{self.x:{s}}|{self.y:{s}}>"
    def __abs__(self): return (self.x ** 2 + self.y ** 2) ** 0.5
v, w = Vec(1, 2), Vec(3, 4)
print(v + w, 2 * v, v * 3, v @ w, -v, v == Vec(1, 2), v != w, v < w, sorted([w, v]), v[1], len(v), list(v), bool(Vec(0, 0)), v(10), 2 in v, f"{v:.1f}", abs(w), {v: 1}[Vec(1, 2)])
a1, a2 = v
print(a1, a2, max(v, w), [*v, *w])
trap(lambda: v + 1)
trap(lambda: v > "a")
v += w
print(v)
class Dyn:
    def __init__(self): self.d = {}
    def __getattr__(self, n):
        if n.startswith("x"): return "dyn " + n
        raise AttributeError(n)
    def __setitem__(self, k, v): self.d[k] = v
    def __delitem__(self, k): del self.d[k]
    def __enter__(self): return self
    def __exit__(self, *a): pass
d = Dyn(); d["a"] = 1; d["b"] = 2; del d["a"]
print(d.xyz, d.d, hasattr(d, "q"), getattr(d, "q", 5))
class L(list):
    def total(self): return sum(self)
l = L([1, 2]); l.append(3)
print(l.total(), l, len(l), isinstance(l, list), l[0], l == [1, 2, 3])
class K:
    a = 1
    b = a + 1
    c = [a for _ in range(2)] if False else b
print(K.b, K.c, K.__name__)
def deco(tag):
    def wrap(fn):
        def inner(*a, **k): return (tag, fn(*a, **k))
        return inner
    return wrap
@deco("outer")
@deco("inner")
def dd(x): return x
print(dd(1))
class It:
    def __init__(self): self.i = 0
    def __iter__(self): return self
    def __next__(self):
        self.i += 1
        if self.i > 3: raise StopIteration
        return self.i
print(list(It()), dict(a=1, **{"b": 2}), [*It()], {**{"a": 1}, "a": 2})

# --- errors (texts say more than CPython's; tests/script.rs checks them)
def trap(call):
    try: print(call())
    except Exception as e: print(type(e).__name__)
trap(lambda: [1][5])
trap(lambda: {"a": 1}["b"])
trap(lambda: 1 / 0)
trap(lambda: 1 // 0)
trap(lambda: int("x"))
trap(lambda: float("y"))
trap(lambda: "a" + 1)
trap(lambda: [] < {})
trap(lambda: (1, 2).index(3))
trap(lambda: iter(5))
trap(lambda: len(5))
trap(lambda: next(iter([])))
trap(lambda: None.x)
def unpack2(v):
    a, b = v
trap(lambda: unpack2([1]))
trap(lambda: unpack2([1, 2, 3]))
trap(lambda: {[]: 1})
# deep recursion is an error, not a crash
def deep(n): return deep(n + 1)
try: deep(0)
except RecursionError: print("recursion")
def ev(d, s="", *, sep="-"):
    "doc text"
    return f"{d}{sep}{s}"
print(ev.__doc__, ev.__name__, ev(1, sep="+"))
print(*[1, 2], sep=";", end="!\n")
exec_order = []
def o(x): exec_order.append(x); return x
{o("k1"): o("v1"), o("k2"): o("v2")}; o(1) + o(2) * o(3); f(o(4), c=o(5), b=o(6))
print(exec_order)
lst = [1, 2, 3, 4, 5, 6]
lst[1:3] = ["a"]; print(lst); del lst[0]; print(lst); lst[::2] = [0, 0]; print(lst); del lst[1:]; print(lst)
if __name__ == "__main__": print("main", len(sys.argv) > 0)
