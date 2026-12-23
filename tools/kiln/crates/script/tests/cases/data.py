# numbers, strings, containers and formatting against CPython 3.13
def trap(call):
    try: print(call())
    except Exception as e: print(type(e).__name__)
# --- numbers
print(7 // 2, -7 // 2, 7 % -3, -7 % 3, 7.5 // 2, -7.5 % 2, 5.0 % -3, 2 ** 10, 2 ** -1, 2 ** 0.5, (-8) ** (1 / 3) if False else "", 1e16, 1e15, 123456789.123)
print(0.1 + 0.2, 1 / 3, 1e-5, 0.0001, 1e300 * 1e10, -0.0, 5e-324, 1.7976931348623157e308, 100.0, 1e22, 1e21, 123456789012345678.0)
print(1 << 10, 255 >> 3, -1 >> 1, 6 & 3, 6 | 3, 6 ^ 3, ~5, 0x1f, 0b101, 0o17, 1_000)
print(round(2.5), round(3.5), round(-2.5), round(2.675, 2), round(1.005, 2), round(1234.5678, -2), round(1234, -2), round(0.5), round(1e20, 2), round(5, 1), round(15, -1), round(25, -1))
print(int(3.9), int(-3.9), int("  42 "), int("ff", 16), int("0x1f", 0), int(True), float("1e3"), float("inf"), float("-inf"), float("nan"))
print(divmod(7, 2), divmod(-7, 2), divmod(7.5, 2), abs(-3), abs(-2.5), pow(2, 5), pow(3, 4, 5), min(3, 1, 2), max([1, 5, 2]), min("b", "a"), max([], default=0), min([3, -4], key=abs))
print(sum([0.1] * 10), sum([1, 2, 3]), sum([[1], [2]], []), sum([0.1, 0.2, 0.3], 1.0), sum(range(101)))
print(1 == 1.0, 1 is not None, True + True, 3 > 2.5, 0.1 + 0.2 == 0.3, 2 ** 53 == 2.0 ** 53, 2 ** 53 + 1 == 2.0 ** 53, float("nan") == float("nan"))
print((1.5).is_integer(), (2.0).is_integer(), (5).bit_length(), (0.5).as_integer_ratio(), bool(0.0), bool("0"), hex(255), hex(-1), bin(5), oct(8), chr(65), ord("z"))
print(int(1e10), 10 ** 18, -(2 ** 62), 1e100, 3.0, 3.14159, -1.5e-7, 12345678901234567890.0)
# --- formatting
x = 3.14159265
print(f"{x:.3f} {x:10.2f}| {x:<10.2f}| {x:^10.2f}| {x:+.1f} {x:010.3f} {x:e} {x:.2e} {x:g} {x:.3g} {x} {x!r:>12} {x:%} {x:.1%}")
print(f"{42:d} {42:5d}| {42:<5}| {42:^5}| {42:05d} {42:+d} {42:x} {42:#x} {42:08b} {42:o} {-42:05d} {1234567:,} {1234567.891:,.2f} {1234567:_} {42:.2f} {42:X}")
print(f"{'ab':>5}| {'ab':<5}| {'ab':^5}| {'ab':*^6} {'abcdef':.3} {'ab':5}|", f"{1e10:g} {1e-5:g} {123456789:g} {0.0001:g} {1e16:g} {100000:g} {1000000.0:g}")
w, p = 8, 2
print(f"{x:{w}.{p}f} {x:>{w}} {'{'}{{}} {x=:.2f} {w=} {w = } {[1, 'a']} {None} {True:d} {1.0:.0f} {0.5:.0f} {1.5:.0f} {2.5:.0f}")
print("{} {1} {0}".replace("{} ", "").format("a", "b"), "{:>4}{name}".format(1, name="n"), "{0[1]} {0}".format([1, 2]), "%d %5.2f %s %r %% %05d %x %-5s|%+d" % (3, 2.5, "s", "r", 42, 255, "l", 5), "%s" % 1.0, "%s %s" % ("a", [1]), "%(a)s" % {"a": 1})
print(f"{1e-7} {1.0} {1e16} {-0.0:.1f} {float('inf'):.2f} {float('nan'):5.1f} {1234.5:.0f} {99.995:.2f} {0.045:.2f}", format(3.7, ".1f"), format("a", ">3"), f"{x:.10g} {1/3:.17g} {2/3:.20f}")
print(f"{'nested ' + f'{1 + 1}'} {'a' 'b'} {(lambda q: q * 2)(3)} {({'k': 1})['k']}")
# --- strings
s = "Hello, World"
print(s.upper(), s.lower(), s.swapcase(), s.title(), "abc def".capitalize(), s.split(", "), s.find("o"), s.rfind("o"), s.find("z"), s.count("l"), s.replace("l", "L", 2), s[::-1], s[1:4], s[-3:], s[100:], len(s))
print("a,b,,c".split(","), " a  b ".split(), "a b c".split(None, 1), "a b c".rsplit(" ", 1), "-".join(["x", "y"]), "x".join([]), "  p ".strip(), "xxaxx".strip("x"), "ab".ljust(4) + "|", "ab".rjust(4), "ab".center(5) + "|", "7".zfill(3), "-7".zfill(4))
print("a=b=c".partition("="), "a=b=c".rpartition("="), "abc".startswith(("x", "a")), "abc".endswith("bc"), "a\nb\r\nc".splitlines(), "ab12".isalnum(), "12".isdigit(), "ab".isalpha(), " ".isspace(), "Ab".isupper(), "ab c".islower(), "x_1".isidentifier())
print(repr("it's"), repr('q"'), repr("a\n\t\\"), repr("\x01é"), repr('\'"'), "é".encode(), b"ab\x00".hex(), b"abc"[1], b"ab" + b"c", bytes([65, 66]), "abc".encode()[0:2], b"x".decode())
print("a" * 3, "b" in "abc", "a" < "b", "abc"[1], "tEST".casefold(), "a-b".translate(str.maketrans("a-", "b_")), "pre_x".removeprefix("pre_"), "x.py".removesuffix(".py"), "a\tb".expandtabs(4), min("hello"), sorted("hello"), "%s" % (1,), "naïve"[2], len("naïve€"), "€"[0])
print(r"raw\n", """tri
ple""", "con" "cat", "\u00e9\x41\101", str(b"x"), str(None), str(1.0), str([1.0, "a", None, True]), ascii_only := "ok")
# --- lists
l = [3, 1, 2]
l.sort(); print(l); l.sort(reverse=True); print(l); l.insert(1, 9); l.extend([7, 7]); print(l, l.index(7), l.count(7), l.pop(), l.pop(0), l); l.remove(9); l.reverse(); print(l, l.copy(), l + [1], l * 2, [0] * 3)
print(sorted([(1, "b"), (1, "a"), (0, "z")]), sorted(["bb", "a", "ccc"], key=len, reverse=True), sorted({3: 1, 1: 2}), sorted([1, 1.0, True, 0]), [1, 2] < [1, 3], [1] < [1, 0], (1, 2) == (1, 2), [1, 2] == (1, 2))
print(l[-1], [1, 2, 3, 4][::2], [1, 2, 3, 4][-2:], [1, 2, 3][5:], [1, 2, 3][::-1], list(range(10))[8:2:-2], list(range(0, 10, 3)), list(range(5, 0, -2)), range(3), len(range(0, 10, 3)), 4 in range(0, 10, 2), range(10)[2:5], range(5)[-1])
m = [[0] * 2 for _ in range(2)]; m[0][1] = 5; print(m); m[0][1] += 2; print(m, [[r[c] for r in m] for c in range(2)])
# --- dicts and sets
d = {"b": 1, "a": 2}
d["c"] = 3; d.update(a=5, z=6); print(d, list(d), list(d.items()), d.get("q"), d.get("q", 0), d.pop("b"), d.pop("nope", None), d.setdefault("n", []), len(d), "a" in d, d.keys(), d.values(), d.items())
del d["a"]; d["a"] = 1; print(d, {k: v for k, v in sorted(d.items(), key=str)}, dict([("x", 1), ("y", 2)]), dict(zip("ab", [1, 2])), {1: "i", 1.0: "f", True: "t"}, {(1, 2): 3}[(1, 2)], dict.fromkeys("ab", 0), {"a": 1} | {"b": 2}, {"a": 1} == {"a": 1.0})
print(d.keys() & {"a", "zz"}, sorted({1, 2} | {3}), {1, 2} & {2, 3}, {1, 2} - {2}, sorted({1, 2} ^ {2, 3}), {1} <= {1, 2}, {1, 2} > {1}, set(), frozenset([1]), len({1, 1.0, True}), {1, 2} == {2, 1}, {1}.isdisjoint({2}), {1, 2}.issubset([1, 2, 3]))
s = {1}; s.add(2); s.discard(9); s.update([3]); s.remove(1); print(sorted(s), s.pop() in (2, 3), len(s))
trap(lambda: {1}.remove(5)); trap(lambda: d.pop("missing")); trap(lambda: [].pop()); trap(lambda: "a".index("b"))
def grow():
    q = {1: 1}
    for k in q: q[k + 1] = 1
trap(grow)
# --- builtins
print(list(enumerate("ab", 1)), list(zip([1, 2, 3], "ab")), list(map(lambda a, b: a + b, [1, 2], [3, 4])), list(filter(None, [0, 1, "", 2])), list(reversed([1, 2])), any([0, 1]), all([]), all([1, 0]), list(map(str, [1])), list(reversed(range(0, 7, 2))))
print(type(1), type("a").__name__, type([]) is list, isinstance(True, int), isinstance(1, (str, int)), callable(len), callable(1), type(None).__name__, isinstance(1.0, int), type(print).__name__)
a, b = zip(*[(1, 2), (3, 4)]); print(a, b, tuple("ab"), list((1, 2)), (1,), (), [()], ((1, 2), [3]), tuple([1]) + (2,), (1, 2) * 2, list(iter([1, 2])), next(iter("z")), next(iter([]), "dflt"))
print(repr([1.5, "a", b"b", (1,), {1: {2}}, None, ..., slice(1, 2)]), [1, 2, 3][slice(0, 2)], hash("a") == hash("a"), hash(1) == hash(1.0), id(l) == id(l))
r = [1]; r.append(r); print(r)
trap(lambda: zip([1], [1, 2], strict=True).__next__()); trap(lambda: list(zip([1], [1, 2], strict=True))); trap(lambda: sorted([1, "a"])); trap(lambda: max([])); trap(lambda: chr(-1)); trap(lambda: "abc"[7]); trap(lambda: [1, 2].index(9)); trap(lambda: int(float("nan")))
