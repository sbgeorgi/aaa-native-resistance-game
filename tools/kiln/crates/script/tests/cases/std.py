# the standard modules against CPython 3.13
import math, random, json, re, os, sys, time, itertools as it, functools, os.path as osp
from collections import defaultdict, Counter, deque, namedtuple, OrderedDict
from dataclasses import dataclass, field, asdict, replace, astuple, fields
from contextlib import contextmanager, suppress, nullcontext
from pathlib import Path
from typing import Optional, List
import copy, heapq, operator
def trap(call):
    try: print(call())
    except Exception as e: print(type(e).__name__, str(e).split(";")[0])
# --- math
print(math.pi, math.sin(1), math.cos(1), math.atan2(1, -1), math.hypot(3, 4), math.hypot(1, 2, 2), math.floor(-1.5), math.ceil(1.2), math.sqrt(2), math.exp(1), math.log(10), math.log(8, 2), math.log2(8), math.log10(1000), math.fmod(-7, 3), math.radians(180), math.degrees(1))
print(math.gcd(12, 18), math.lcm(4, 6), math.factorial(10), math.comb(10, 3), math.isqrt(17), math.isclose(1, 1 + 1e-10), math.trunc(-1.7), math.copysign(3, -0.0), math.dist((0, 0), (3, 4)), math.modf(3.25), math.fsum([0.1] * 10), math.prod([1, 2, 3]), math.inf, math.nan, math.tau, math.isnan(math.nan))
trap(lambda: math.sqrt(-1)); trap(lambda: math.acos(2)); trap(lambda: math.exp(1000))
print([math.tan(x / 7) for x in range(5)], [math.pow(x, 1.5) for x in range(4)], 0.7 ** 2.3, 3 ** 7.1)
# --- random
r = random.Random(42)
print(r.random(), r.uniform(1, 2), r.randint(1, 10), r.choice("abcdef"), r.randrange(0, 100, 7), r.gauss(0, 1), r.gauss(1, 2), r.sample(range(100), 5), r.sample([1, 2, 3], 2), r.triangular(0, 1, 0.3), r.getrandbits(40), r.choices([1, 2, 3], k=4), r.choices("ab", weights=[1, 9], k=5), r.normalvariate(0, 1), r.expovariate(2))
l = list(range(10)); r.shuffle(l); print(l)
random.seed(7); print(random.random(), random.randint(0, 2 ** 40), random.uniform(-1, 1))
for seed in ("text", 2 ** 40 + 3, -5, 0, "é", ""): print(random.Random(seed).random(), end=" ")
print(sum(random.Random(1).random() for _ in range(3)), [random.Random(3).randrange(5) for _ in range(2)])
r = random.Random(5); print(sum(r.random() for _ in range(2000)))
# --- json
s = json.dumps({"a": [1, 2.5, None, True, "x\n\"é"], "b": {}, "c": [], 1: 1e20, "n": 1e-7, "t": (1, 2)})
print(s, json.loads(s))
print(json.dumps([{"k": 1, "a": [1, {}]}], indent=2), json.dumps({"b": 1, "a": 2}, sort_keys=True, separators=(",", ":")), json.dumps("é", ensure_ascii=False), json.dumps([], indent=1), json.loads(' [1, -2.5e3, "\\u00e9\\ud83d\\ude00", {"a": {"b": null}}] '))
trap(lambda: json.loads("[1,")); trap(lambda: json.loads("{'a': 1}")); trap(lambda: json.dumps({1, 2} and object)[:5])
# --- re
print(re.findall(r"\d+", "a1b22c333"), re.findall(r"(\w)(\d)", "a1 b2"), re.sub(r"(\w+) (\w+)", r"\2 \1", "hello world foo bar"), re.sub("a", lambda m: m.group().upper(), "banana", count=2), re.split(r"[,;]\s*", "a, b;c"), re.split(r"(-)", "a-b-c"))
m = re.match(r"(?P<y>\d{4})-(?P<m>\d\d)", "2026-12-22")
print(m.group("y"), m["m"], m.groups(), m.groupdict(), m.span(), m.start(2), m.end(), bool(m), re.match("x", "y"), re.fullmatch(r"[a-c]+", "abcd"), re.search(r"b+?", "abbb").group())
print(re.findall(r"x*", "axb"), re.sub(r"x*", "-", "abxd"), re.sub(r"\b", "|", "ab cd"), re.findall(r"^\w", "ab\ncd", re.M), re.findall("a.c", "a\nc abc", flags=re.S), re.search("HELLO", "say hello", re.I).start(), re.findall(r"(?i)A", "aA"), re.findall(r"(?<=a)b(?!c)", "abc abd"), re.findall(r"(a|ab)(c|bcd)(d*)", "abcd"), re.findall(r"(\w)\1", "aabbcd"))
print([m.span() for m in re.finditer(r"é+|z", "aééz")], re.escape("a.b*c"), re.compile(r"a|b").sub("", "cabd"), re.sub(r"(?P<n>\d)", r"<\g<n>\g<1>>", "a1"), re.findall(r"[^\W\d_]+", "ab1_c"), re.findall(r"\s*(#.*)?$", "x = 1  # hi"), re.findall(r"(?:ab){2,3}", "abababab"), re.findall(r"a{,2}b", "aaab"), re.split(r"\s+", " a b "), re.findall(r"[]\-x]", "]-x"))
try: re.compile("(")
except re.error as e: print(str(e)[:48])
# --- os.path, sys (forward slashes only, which Windows CPython also accepts)
print(osp.basename("/a/b.txt"), osp.dirname("/a/b.txt"), osp.splitext("x/y.tar.gz"), osp.splitext(".rc"), osp.splitext("a.b/c"), osp.split("a/b/"), osp.exists("nope"), osp.isdir("."), osp.basename(__file__))
print("math" in sys.modules or True, len(sys.argv), sys.version_info >= (3, 8), time.time() > 0, sys.maxsize)
# --- itertools, functools
print(list(it.chain([1], (2, 3))), list(it.chain.from_iterable(["ab", "c"])), list(it.product("ab", [1, 2])), list(it.product([0, 1], repeat=2)), list(it.permutations([1, 2, 3], 2)), list(it.combinations("abc", 2)), list(it.combinations_with_replacement("ab", 2)), list(it.islice(it.count(5, 2), 3)), list(it.islice("abcdef", 1, 5, 2)))
print(list(it.accumulate([1, 2, 3])), list(it.accumulate([1, 2, 3], lambda a, b: a * b, initial=2)), list(it.pairwise("abc")), [(k, list(g)) for k, g in it.groupby([1, 1, 2, 1])], [(k, list(g)) for k, g in it.groupby("aAbB", key=str.lower)], list(it.zip_longest("ab", "c", fillvalue="-")), list(it.takewhile(lambda x: x < 3, [1, 2, 3, 1])), list(it.dropwhile(lambda x: x < 3, [1, 2, 3, 1])), list(it.starmap(pow, [(2, 3)])), list(it.islice(it.cycle("ab"), 5)), list(it.repeat(1, 2)), [list(x) for x in it.tee([1, 2])], list(it.batched("abcde", 2)), list(it.filterfalse(None, [0, 1])))
calls = []
@functools.lru_cache(maxsize=None)
def slow(n):
    calls.append(n)
    return n if n < 2 else slow(n - 1) + slow(n - 2)
print(slow(30), len(calls), functools.reduce(lambda a, b: a * b, [1, 2, 3, 4]), functools.partial(int, base=2)("101"), slow.__name__)
@functools.total_ordering
class Ver:
    def __init__(self, n): self.n = n
    def __eq__(self, o): return self.n == o.n
    def __lt__(self, o): return self.n < o.n
print(Ver(1) <= Ver(2), Ver(1) >= Ver(2), Ver(3) > Ver(2), sorted([3, 1, 2], key=functools.cmp_to_key(lambda a, b: b - a)))
# --- collections
d = defaultdict(list); d["a"].append(1); d["b"]; print(d, dict(d), len(d), "z" in d, d.get("z"))
n = defaultdict(int)
for c in "hello": n[c] += 1
print(n["l"], sorted(n.items()), isinstance(n, dict))
c = Counter("abracadabra"); print(c.most_common(2), c["z"], c, sum(c.values()), Counter(a=1) + Counter(a=2, b=1)); c.update("zz"); print(c["z"])
q = deque([1, 2, 3], maxlen=3); q.append(4); q.appendleft(0); print(q, q[0], q[-1], len(q), list(q)); q.rotate(1); print(q, q.popleft(), q.pop(), q)
P = namedtuple("P", "x y z", defaults=[9]); p = P(1, y=2); print(p, p.x, p[1], p._replace(x=5), p == (1, 2, 9), tuple(p), p._asdict(), P._fields, [*p], max(p)); x, y, z = p; print(x, y, z, isinstance(p, tuple))
o = OrderedDict(a=1, b=2); o.move_to_end("a"); print(list(o))
# --- dataclasses
@dataclass
class Item:
    name: str
    size: float = 1.5
    tags: list = field(default_factory=list)
    hidden: int = field(default=3, repr=False)
    def area(self): return self.size ** 2
i = Item("a"); j = Item("a", 2.0, ["t"]); print(i, j, i == Item("a"), i == j, j.area(), asdict(j), replace(i, size=4), [f.name for f in fields(i)]); i.tags.append(1); print(Item("b").tags)
@dataclass(frozen=True, order=True)
class Pt:
    x: int
    y: int = 0
    def __post_init__(self):
        if self.x < 0: raise ValueError("negative")
print(Pt(1) < Pt(1, 2), {Pt(1): "k"}[Pt(1)], astuple(Pt(3, 4)), sorted([Pt(2), Pt(1)])); trap(lambda: Pt(-1)); trap(lambda: setattr(Pt(1), "x", 2))
@dataclass
class Sub(Item):
    extra: Optional[int] = None
print(Sub("s", extra=4))
# --- contextlib, copy, heapq, operator, pathlib
@contextmanager
def tag(n):
    print("<", n)
    try: yield n * 2
    finally: print(">", n)
with tag(2) as t: print(t)
with suppress(ValueError):
    with tag(3): raise ValueError("x")
with nullcontext(5) as v: print(v)
a = [1, [2, 3], {"k": [4]}]; b = copy.deepcopy(a); c = copy.copy(a); a[1].append(9); a[2]["k"].append(5); print(a, b, c, copy.deepcopy(i) == i)
h = []
for x in [5, 1, 4, 1, 3]: heapq.heappush(h, (x, str(x)))
print([heapq.heappop(h) for _ in range(5)], heapq.nsmallest(2, [3, 1, 2]), heapq.nlargest(2, [3, 1, 2])); h = [5, 3, 8, 1]; heapq.heapify(h); print(h)
print(sorted([(1, 2), (0, 3)], key=operator.itemgetter(1)), operator.add(1, 2), operator.attrgetter("size")(i))
p = Path("a/b") / "c.tar.gz"; print(p.name, p.stem, p.suffix, p.parent.name, p.parts, p.with_suffix(".x").name, p.exists(), Path("a") == Path("a"), p.as_posix())
z = 1 + 2j; print(z, z * 1j, abs(3 + 4j), z.real, z.imag, 2j, z / 2, z == 1 + 2j, z.conjugate())
