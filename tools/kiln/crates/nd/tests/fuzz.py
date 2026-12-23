"""Prints random cases with numpy's answers, one JSON object a line, for fuzz.rs.  python -X utf8 fuzz.py SEED COUNT

A case is {o: op, a: [operands], p: {parameters}, t: tolerance, w: [result arrays] or "ExceptionName"}.
Results in dtypes nd does not have are mapped to the documented stand-in: uint64 -> int64, float16 -> computed in float64."""
import json
import sys
import warnings

import numpy as np

warnings.simplefilter("ignore")
np.seterr(all="ignore")
R = np.random.default_rng(int(sys.argv[1]))
DT = ["bool", "uint8", "int32", "uint32", "int64", "float32", "float64"]
FL = ["float32", "float64"]


def ri(a, b): return int(R.integers(a, b))
def pick(l): return l[ri(0, len(l))]
def chance(p): return R.random() < p


def shape(nd=None, lo=0):
    nd = pick([0, 1, 1, 2, 2, 3, 4]) if nd is None else nd
    return tuple(max(lo, pick([0, 1, 1, 2, 3, 3, 4, 5, 9]) if nd > 1 else pick([0, 1, 2, 5, 8, 17, 40, 130])) for _ in range(nd))


def values(sh, dt, wild=0.15, small=False):
    dt = np.dtype(dt)
    if dt == bool: return R.integers(0, 2, sh).astype(bool)
    if dt.kind in "iu":
        lo, hi = (0 if dt.kind == "u" else -9), 10
        if not small and chance(wild): lo, hi = np.iinfo(dt).min, np.iinfo(dt).max
        return R.integers(lo, hi, sh, dtype=dt, endpoint=True) if hi > 10 else R.integers(lo, hi, sh).astype(dt)
    a = R.normal(size=sh) * pick([1, 3, 100]) if chance(0.5) else R.integers(-8, 9, sh) / pick([1, 2, 4])
    a = np.asarray(a).astype(dt)
    if not small and chance(wild) and a.size:
        for _ in range(3): a.reshape(-1)[ri(0, a.size)] = pick([np.nan, np.inf, -np.inf, -0.0, 0.0, 1e300, 1e-310])
    return a


class V:
    """an operand: base array plus the view steps that lead to .a"""
    def __init__(s, a, steps=()): s.a, s.base, s.steps = a, a, list(steps)


def view(sh, dt, **k):
    """an array of shape sh that is often a transposed, stepped, reversed or stretched view"""
    if not sh or chance(0.35): return V(np.asarray(values(sh, dt, **k)))
    n = len(sh)
    perm = [int(i) for i in R.permutation(n)] if chance(0.5) else list(range(n))
    inv = [perm.index(i) for i in range(n)]
    key, base = [], []
    for i in inv:
        d, st = sh[i], pick([1, 1, -1, 2, -2, 3])
        off = ri(0, 3)
        key.append(["s", off, None, st] if st > 0 else ["s", -1 - off, None, st])
        base.append(off + (max(d, 1) - 1) * abs(st) + ri(1, abs(st) + 1) if d else off)
    v = V(np.asarray(values(tuple(base), dt, **k)), [["k", key], ["t", perm]])
    v.a = v.base[pykey(key)].transpose(perm)
    assert v.a.shape == sh, (v.a.shape, sh, key, base)
    return v


def pykey(key):
    f = {"i": lambda k: k[1], "s": lambda k: slice(*k[1:]), "n": lambda k: None, "e": lambda k: Ellipsis, "a": lambda k: k[1].a}
    return tuple(f[k[0]](k) for k in key)


def mates(sh):
    """a shape that broadcasts with sh"""
    s = [1 if chance(0.3) else d for d in sh]
    return tuple(s[ri(0, len(s) + 1) if chance(0.4) else 0:])


def pyval(): return pick([lambda: ri(-3, 6), lambda: float(R.normal()), lambda: ri(-8, 9) / 2, lambda: chance(0.5)])()


def rkey(sh, fancy):
    key, left, mask = [], list(sh), 0
    fsh = pick([(), (3,), (4,), (2, 3), (1,), (0,)])
    while left and not chance(0.15):
        d, c = left[0], R.random()
        if fancy and c < 0.4 and d:
            t = tuple(1 if chance(0.2) else x for x in fsh)[ri(0, len(fsh) + 1) if chance(0.2) else 0:]
            key.append(["a", V(np.asarray(R.integers(-d, d, t)).astype(pick(["int64", "int32"])))])
        elif fancy and c < 0.5 and not mask:
            n, mask = ri(1, min(2, len(left)) + 1), 1
            key.append(["a", V(R.random(left[:n]) < 0.5)])
            left = left[n - 1:]
        elif c < 0.7 and d: key.append(["i", ri(-d, d) if chance(0.97) else d + 2])
        else: key.append(["s"] + [None if chance(0.4) else ri(-d - 2, d + 3) for _ in "ab"] + [pick([None, 1, 1, 2, -1, -2, 3, -7])])
        left = left[1:]
    if chance(0.3): key.insert(ri(0, len(key) + 1), ["n"])
    if left and chance(0.4) or chance(0.15):
        # an ellipsis stands for the axes at the end, so it goes last, before any axes it skips are used
        key.append(["e"])
    return key


def axis(n, none=0.3): return None if chance(none) or not n else ri(-n, n)


def axes(n):
    if chance(0.3): return None
    if chance(0.5) and n: return (ri(-n, n),)
    return tuple(int(i) - (n if chance(0.5) else 0) for i in R.permutation(n)[:ri(0, n + 1)])


BIN = dict(Add=np.add, Sub=np.subtract, Mul=np.multiply, Div=np.divide, FloorDiv=np.floor_divide, Mod=np.remainder, Fmod=np.fmod, Pow=np.power, Max=np.maximum,
           Min=np.minimum, Fmax=np.fmax, Fmin=np.fmin, Hypot=np.hypot, Atan2=np.arctan2, LogAddExp=np.logaddexp, Copysign=np.copysign, And=np.bitwise_and,
           Or=np.bitwise_or, Xor=np.bitwise_xor, Shl=np.left_shift, Shr=np.right_shift, Lt=np.less, Le=np.less_equal, Gt=np.greater, Ge=np.greater_equal,
           Eq=np.equal, Ne=np.not_equal, LogicalAnd=np.logical_and, LogicalOr=np.logical_or, LogicalXor=np.logical_xor)
UN = dict(Neg=np.negative, Pos=np.positive, Abs=np.absolute, Sign=np.sign, Square=np.square, Reciprocal=np.reciprocal, Floor=np.floor, Ceil=np.ceil, Trunc=np.trunc,
          Rint=np.rint, Invert=np.invert, Sqrt=np.sqrt, Cbrt=np.cbrt, Exp=np.exp, Exp2=np.exp2, Expm1=np.expm1, Log=np.log, Log2=np.log2, Log10=np.log10,
          Log1p=np.log1p, Sin=np.sin, Cos=np.cos, Tan=np.tan, Asin=np.arcsin, Acos=np.arccos, Atan=np.arctan, Sinh=np.sinh, Cosh=np.cosh, Tanh=np.tanh,
          Asinh=np.arcsinh, Acosh=np.arccosh, Atanh=np.arctanh, Radians=np.radians, Degrees=np.degrees, IsNan=np.isnan, IsInf=np.isinf, IsFinite=np.isfinite,
          Not=np.logical_not)
EXACT = set("Add Sub Mul Div FloorDiv Mod Fmod Copysign Neg Pos Abs Sign Square Reciprocal Floor Ceil Trunc Rint Sqrt Radians Degrees".split())


def half(f, *a):
    """f(*a), with small integer inputs widened when numpy would answer in float16"""
    r = f(*a)
    if any(np.asarray(x).dtype == np.float16 for x in (r if isinstance(r, tuple) else (r,))):
        r = f(*[x.astype(float) if isinstance(x, np.ndarray) and x.dtype.kind in "bu" else x for x in a])
    return r


def c_bin():
    n = pick(list(BIN))
    sh = shape()
    a, b = view(sh, pick(DT)), view(mates(sh), pick(DT))
    # not negative: numpy 2.1.3 can crash on np.less(u8, -1)
    if chance(0.25): b = pyval() if n not in ("Lt", "Le", "Gt", "Ge", "Eq", "Ne") else ri(0, 6)
    elif chance(0.1): b = view(shape(), pick(DT))
    if chance(0.5): a, b = b, a
    if chance(0.25) and isinstance(a, V):
        if n in ("Lt", "Le", "Gt", "Ge", "Eq", "Ne"): b = V(np.ones(1))  # numpy 2.1.3 crashes on np.less(u8, -1, out=u8)
        c = a.a.copy()
        def f(x, y):
            BIN[n](c, y, out=c)
            return c
        return "bin_out", [a, b], dict(n=n), 0 if n in EXACT else 4 if n == "LogAddExp" else 1, f
    return "bin", [a, b], dict(n=n), 0 if n in EXACT else 4 if n == "LogAddExp" else 1, lambda x, y: half(BIN[n], x, y)


def c_un():
    n = pick(list(UN))
    return "un", [view(shape(), pick(DT + FL * 3))], dict(n=n), 0 if n in EXACT else 1, lambda x: half(UN[n], x)


def c_reduce():
    n = pick("sum prod min max any all mean var std ptp argmax argmin cumsum cumprod median percentile quantile norm count min_initial max_initial".split())
    sh = shape()
    x = view(sh, pick(DT + FL * 3))
    ax, kd = axes(len(sh)), chance(0.4)
    p, e = dict(n=n, axes=ax, kd=kd), 0
    if n in ("var", "std"): p["dd"] = ri(0, 2)
    if n in ("argmax", "argmin", "cumsum", "cumprod", "median", "percentile", "quantile"): ax = p["axes"] = axis(len(sh))
    k = dict(axis=ax, keepdims=kd)
    if n in ("sum", "prod", "min", "max", "any", "all", "ptp", "argmax", "argmin"): f = lambda x: getattr(np, n)(x, **k)
    if n in ("mean", "var", "std"): f = lambda x: half(lambda y: getattr(np, n)(y, **k, **({"ddof": p["dd"]} if "dd" in p else {})), x)
    if n in ("cumsum", "cumprod"): f = lambda x: getattr(np, n)(x, axis=ax)
    if n == "median": e = 1; f = lambda x: half(lambda y: np.median(y, **k), x)
    if n in ("percentile", "quantile"):
        if 0 in sh and len(sh) > 1: sh = shape(len(sh), lo=1); x = view(sh, x.a.dtype)  # numpy raises for some of these only
        if x.a.dtype.kind in "iu": x = view(sh, x.a.dtype, small=True)  # numpy overflows in b - a
        q = p["q"] = V(R.random(pick([(), (3,), (2, 2)])) * (100 if n == "percentile" else 1))
        f = lambda x: half(lambda y: getattr(np, n)(y, q.a if q.a.ndim else float(q.a), **k), x)
        e = 1
    if n == "norm":
        p["ord"] = pick([None, 1, "inf", "-inf", 0, 3, 2])
        o = {"inf": np.inf, "-inf": -np.inf}.get(p["ord"], p["ord"])
        ax = p["axes"] = None if chance(0.3) and len(sh) != 2 and o is None else (ri(-len(sh), len(sh)),) if sh else None
        if ax is None: p["ord"] = o = None
        f = lambda x: half(lambda y: np.linalg.norm(y, o, axis=ax and ax[0], keepdims=kd), x)
        e = 1
    if n == "count": f = lambda x: np.int64(np.count_nonzero(x))
    if n.endswith("initial"): p["init"] = i = ri(-2, 3) if x.a.dtype.kind not in "bu" else ri(0, 3); f = lambda x: getattr(np, n[:3])(x, initial=i, **k)
    if n == "mean" and x.a.dtype.kind == "i": e = 1  # beyond 2^53 the order of adding shows
    # numpy adds in memory order, nd in index order, so on views the last bits differ
    if n in ("min", "max", "ptp", "min_initial", "max_initial"): e = 1  # of -0.0 and 0.0 either may win
    if n in ("percentile", "quantile") and x.a.dtype == np.float32: e = 3  # nd interpolates in float64
    if n in ("var", "std") and (x.steps or isinstance(p["axes"], tuple)): e = 2
    return "reduce", [x], p, e, f


def c_get():
    x = view(shape(lo=1 if chance(0.8) else 0), pick(DT))
    key = rkey(x.a.shape, chance(0.7))
    return "get", [x], dict(key=key), 0, lambda x: x[pykey(key)]


def c_set():
    x = view(shape(lo=1 if chance(0.8) else 0), pick(DT))
    key = rkey(x.a.shape, chance(0.7))
    if not key and not x.a.ndim: key = [["e"]]  # numpy sends a[()] = [inf] through Python's int(), which raises
    c = x.base.copy()
    d = c
    for s in x.steps: d = d[pykey(s[1])] if s[0] == "k" else d.transpose(s[1])
    try: sh = d[pykey(key)].shape
    except Exception: sh = ()
    v = pyval() if chance(0.3) else view(mates(sh) if chance(0.9) else shape(lo=1), pick(DT))
    add = chance(0.25)
    if add: v = view(mates(sh), x.a.dtype)
    if isinstance(v, float) and x.a.dtype.kind == "u": v = abs(v)  # one element: OverflowError, several: wraps
    val = v.a if isinstance(v, V) else v

    def f(x, y):
        if add: np.add.at(d, pykey(key), np.array(np.broadcast_to(val, d[pykey(key)].shape)))  # numpy 2.1.3 reads past a stretched val
        else: d[pykey(key)] = val
        return c
    return "add_at" if add else "set", [x, v], dict(key=key), 0, f


def c_shape():
    n = pick("reshape squeeze moveaxis swapaxes expand_dims broadcast_to transpose ravel astype flip roll tile repeat diag diff gradient unwrap pad nonzero str bytes repr".split())
    sh = shape()
    x = view(sh, pick(DT))
    nd, p, e = len(sh), dict(n=n), 0
    if n == "reshape":
        d, s = x.a.size, []
        while d > 1 and not chance(0.1): f = pick([k for k in range(2, d + 1) if d % k == 0]); s.append(f); d //= f
        if d != 1 or chance(0.3): s.insert(ri(0, len(s) + 1), d)
        if s and chance(0.4): s[ri(0, len(s))] = -1
        p["s"] = s; f = lambda x: x.reshape(s)
    if n in ("squeeze", "flip"): p["ax"] = a = axis(nd); f = lambda x: getattr(np, n)(x, axis=a)
    if n in ("moveaxis", "swapaxes"): p["s"] = s = [ri(-nd - 1, nd + 1), ri(-nd, max(nd, 1))]; f = lambda x: getattr(np, n)(x, *s)
    if n == "expand_dims": p["ax"] = a = ri(-nd - 1, nd + 1); f = lambda x: np.expand_dims(x, a)
    if n == "broadcast_to": p["s"] = s = [ri(0, 4) for _ in range(ri(0, 2))] + [ri(0, 5) if d == 1 else d for d in sh]; f = lambda x: np.broadcast_to(x, s)
    if n == "transpose": p["s"] = s = [int(i) for i in R.permutation(nd)]; f = lambda x: x.transpose(s)
    if n == "ravel": f = np.ravel
    if n == "astype":
        if x.a.dtype.kind == "f": x = view(sh, x.a.dtype, small=True)
        p["dt"] = pick(DT); f = lambda x: (x if p["dt"][0] != "u" or x.dtype.kind != "f" else np.abs(x)).astype(p["dt"])
        if p["dt"][0] == "u" and x.a.dtype.kind == "f": x = V(np.abs(x.a))
    if n == "roll": p["ax"], p["k"] = a, k = axis(nd), ri(-20, 21); f = lambda x: np.roll(x, k, a)
    if n == "tile": p["s"] = s = [ri(0, 4) for _ in range(ri(0, 4))]; f = lambda x: np.tile(x, s)
    if n == "repeat":
        p["ax"] = a = axis(nd)
        m = x.a.size if a is None else sh[a]
        p["s"] = s = [ri(0, 4) for _ in range(m)] if chance(0.5) else [ri(0, 4)]
        f = lambda x: np.repeat(x, s, a)
    if n == "diag": x = view(shape(ri(1, 3)), pick(DT)); f = np.diag
    if n == "diff":
        p["k"], p["ax"] = k, a = ri(0, 4), axis(nd, 0) or 0
        kw = {}
        for s in ("prepend", "append"):
            if chance(0.25): p[s] = kw[s] = pick([0, 2])
        f = lambda x: np.diff(x, k, a, **kw)
    if n == "gradient":
        x = view(shape(ri(1, 4), lo=1), pick(FL + ["int64", "int32"]))
        p["ax"] = a = axis(x.a.ndim, 0.4)
        if a is not None and x.a.shape[a] == 1: a = p["ax"] = None
        sp = p["sp"] = [] if chance(0.5) else [0.5] if a is None or chance(0.5) else [V(np.cumsum(R.integers(1, 5, x.a.shape[a])) / 2.0)]
        f = lambda x: np.gradient(x, *[s.a if isinstance(s, V) else s for s in sp], axis=a)
        e = 1
    if n == "unwrap": x = view(sh or (5,), pick(FL), small=True); p["ax"] = a = axis(x.a.ndim, 0); e = 2; f = lambda x: np.unwrap(x, axis=a)
    if n == "pad":
        p["w"], p["m"] = w, m = [[ri(0, 6), ri(0, 6)] for _ in sh], pick(["constant", "edge", "wrap", "reflect", "symmetric"])
        f = lambda x: np.pad(x, w, m) if sh else x
    if n == "nonzero": f = np.nonzero
    if n in ("str", "repr"): f = lambda x: np.frombuffer((str if n == "str" else repr)(x if sh else x[()]).encode(), np.uint8)
    if n == "bytes": f = lambda x: np.frombuffer(x.tobytes(), np.uint8)
    return "shape", [x], p, e, f


def c_join():
    n = pick("concatenate stack vstack hstack column_stack meshgrid append where clip round modf isclose arange linspace eye outer kron cross take taa paa unravel".split())
    sh, p, e = shape(ri(0, 4)), dict(n=n), 0
    k = ri(1, 4)
    ls = [view(sh, pick(DT)) for _ in range(k)]
    un = lambda f: lambda *x: f(x)
    if n == "concatenate":
        a = p["ax"] = axis(len(sh))
        if sh: ls = [view(tuple(ri(0, 4) if a is not None and i == a % len(sh) else d for i, d in enumerate(sh)), pick(DT)) for _ in range(k)]
        f = un(lambda x: np.concatenate(x, a))
    if n == "stack": a = p["ax"] = ri(-len(sh) - 1, len(sh) + 1); f = un(lambda x: np.stack(x, a))
    if n in ("vstack", "hstack", "column_stack"): f = un(getattr(np, n))
    if n == "meshgrid": ls = [view((ri(0, 5),), pick(DT)) for _ in range(k)]; ij = p["ij"] = chance(0.5); f = lambda *x: tuple(np.meshgrid(*x, indexing="ij" if ij else "xy"))
    if n == "append": ls = [view(sh, pick(DT)), view(sh, pick(DT))]; a = p["ax"] = axis(len(sh)); f = lambda x, y: np.append(x, y, a)
    if n == "where": ls = [view(mates(sh), pick(DT)), view(sh, pick(DT)), abs(pyval()) if chance(0.3) else view(mates(sh), pick(DT))]; f = np.where  # numpy wraps where(c, u8, -1), nd refuses
    if n == "clip":
        x = view(sh, pick(DT[1:]))
        lo, hi = (None if chance(0.2) else ri(0, 4) if chance(0.6) else view(mates(sh), pick(DT)) for _ in "ab")
        ls = [x, lo, hi]; e = 1; f = np.clip  # of -0.0 and 0.0 either may win
    if n == "round": ls = [view(sh, pick(DT[1:] + FL * 3))]; p["k"] = d = ri(-2, 5); f = lambda x: np.round(x, d)
    if n == "modf": ls = [view(sh, pick(FL + DT[2:]))]; f = np.modf
    if n == "isclose": y = view(sh, pick(FL)); ls = [y, V(y.a + pick([0, 1e-9, 1e-7]))]; f = np.isclose
    if n == "arange": ls = [pick([ri(-9, 9), ri(-9, 9) / 4]), pick([ri(-9, 30), ri(-9, 30) / 3]), pick([1, 2, -1, 0.1, 0.25, -0.3])]; f = np.arange
    if n == "linspace":
        ls = [pyval(), pyval() if chance(0.7) else view(sh, pick(DT))]
        p["k"], p["ij"] = m, ep = ri(0, 12), chance(0.7)
        f = lambda a, b: np.linspace(a, b, m, endpoint=ep)
    if n == "eye": ls = []; p["s"] = s = [ri(0, 5), ri(0, 5), ri(-6, 7)]; f = lambda: np.eye(*s)
    if n in ("outer", "kron"): ls = [view(sh[:2], pick(DT)), view(shape(ri(0, 3)), pick(DT))]; f = getattr(np, n)
    if n == "cross": a = view(sh[:2] + (3,), pick(DT[1:])); ls = [a, view(mates(sh[:2]) + (3,), pick(DT[1:]))]; f = np.cross
    if n == "take":
        sh = sh or (3,)
        a = p["ax"] = axis(len(sh)); m = int(np.prod(sh)) if a is None else sh[a]
        ls = [view(sh, pick(DT)), V(R.integers(-m, m, pick([(), (3,), (2, 2)])) if m else np.zeros((0,), int))]
        f = lambda x, i: np.take(x, i, a)
    if n in ("taa", "paa"):
        sh = shape(ri(1, 4), lo=1); a = p["ax"] = ri(-len(sh), len(sh)); m = sh[a]
        s = list(sh); s[a] = ri(0, 5)
        ls = [view(sh, pick(DT)), V(R.integers(-m, m, s))]
        f = lambda x, i: np.take_along_axis(x, i, a)
        if n == "paa":
            def f(x, i): c = x.copy(); np.put_along_axis(c, i, 7, a); return c
    if n == "unravel": s = p["s"] = [ri(1, 5) for _ in range(ri(1, 4))]; m = int(np.prod(s)); ls = [V(R.integers(0, m + chance(0.05), pick([(), (4,), (2, 3)])))]; f = lambda i: np.unravel_index(i, s)
    return "join", ls, p, e, f


def c_sort():
    n = pick("sort argsort argpartition unique unique_rows searchsorted interp bincount".split())
    sh = shape()
    x, p, e = view(sh, pick(DT + FL)), dict(n=n), 0
    a = p["ax"] = axis(len(sh))
    ls = [x]
    if n == "sort": e = 1; f = lambda x: np.sort(x, a)
    if n == "argsort": f = lambda x: np.argsort(x, a, kind="stable")
    if n == "argpartition":
        m = x.a.size if a is None else sh[a]
        k = p["k"] = ri(-m, m) if m else 0
        # the order inside each part is free, so compare the partitioned position's value only
        def f(x):
            if not m: raise ValueError
            i = np.argpartition(x, k, a)
            return np.take(np.sort(x, a), [k], -1 if a is None else a)
    if n == "unique": f = lambda x: np.unique(x, return_index=True, return_inverse=True, return_counts=True)
    if n == "unique_rows": x = view(shape(ri(1, 3), lo=1), pick(DT), small=True); ls = [x]; f = lambda x: np.unique(x, axis=0, return_index=True, return_inverse=True, return_counts=True)
    if n == "searchsorted": r = p["ij"] = chance(0.5); ls = [V(np.sort(values(shape(1), pick(DT)))), pyval() if chance(0.2) else view(sh, pick(DT))]; f = lambda a, v: np.searchsorted(a, v, "right" if r else "left")
    if n == "interp":
        m = ri(1, 20)
        xp = np.cumsum(R.integers(0 if chance(0.2) else 1, 4, m)).astype(pick(["float64", "int64", "float32"]))
        ls = [view(sh, pick(DT)), V(xp), view((m,), pick(DT))]
        p["l"], p["r"] = l, r = [None if chance(0.7) else -5.0 for _ in "ab"]
        f = lambda x, a, b: np.interp(x, a, b, l, r); e = 1
    if n == "bincount":
        x = V(R.integers(0, 9, ri(0, 20)).astype(pick(["int64", "uint8", "int32"])))
        k = p["k"] = pick([0, 0, 12])
        ls = [x] + ([view(x.a.shape, pick(DT), small=True)] if x.a.size and chance(0.5) else [])
        f = lambda x, w=None: np.bincount(x, w, k)
    return "sort", ls, p, e, f


def c_linalg():
    n = pick("matmul matmul dot einsum det solve inv svd eigh lstsq polyfit polyval".split())
    p, D = dict(n=n), pick([DT, FL])
    m = ri(1, 7)
    lead = pick([(), (), (3,), (2, 2), (0,)])
    sq = V(values(lead + (m, m), "float64", small=True) + 9 * np.eye(m))
    e, ls = 2, [sq]
    if n in ("matmul", "dot"):
        i, j, k = (pick([0, 1, 2, 3, 4, 7, 9, 17]) for _ in "abc")
        la = () if n == "dot" else lead
        s, t = pick([((i, j), (j, k)), (la + (i, j), (j, k)), ((j,), (j, k)), (la + (i, j), (j,)), ((j,), (j,)), (la + (i, j), mates(la) + (j, k)), ((i, j), (i, k))])
        ls = [view(s, pick(D), small=True), view(t, pick(D), small=True)]
        f = getattr(np, n)
    if n == "einsum":
        i, j, k = ri(1, 5), ri(1, 5), ri(1, 5)
        dim = dict(i=i, j=j, k=k)
        sp = p["spec"] = pick(["ij,jk->ik", "ij,ij->i", "ij,ij", "ij->ji", "ijk->i", "ij,j", "i,j->ij", "ijk,k->ij", "kij,kj->ki", "i,i,i->", "ii->i", "ii", "ij,jk,k->i", "kji,kj", "ij->", "i,ij->ji", "iij->j"])
        if "ii" in sp: dim["i"] = i
        ls = [view(tuple(dim[c] for c in q), pick(D), small=True) for q in sp.split("->")[0].split(",")]
        f = lambda *x: np.einsum(sp, *x)
    if n in ("det", "inv"): f = getattr(np.linalg, n)
    if n == "solve": ls = [sq, view(pick([(m,), lead + (m, 2)]), "float64", small=True)]; f = np.linalg.solve
    if n == "svd": ls = [view((ri(1, 6), ri(1, 6)), pick(D), small=True)]; f = lambda x: np.linalg.svd(x, full_matrices=False)[1]
    if n == "eigh": q = sq.a.reshape(-1, m, m)[:1].sum(0); ls = [V(q + q.T)]; f = lambda x: np.linalg.eigh(x)[0]
    if n == "lstsq": ls = [V(R.normal(size=(m + 3, m))), view(pick([(m + 3,), (m + 3, 2)]), "float64", small=True)]; f = lambda a, b: np.linalg.lstsq(a, b, rcond=None)[0]
    if n == "polyfit": d = p["k"] = ri(0, 4); ls = [V(np.sort(R.normal(size=9))), V(R.normal(size=pick([(9,), (9, 2)])))]; f = lambda x, y: np.polyfit(x, y, d)
    if n == "polyval": ls = [view((ri(0, 5),), pick(D), small=True), pyval() if chance(0.3) else view(shape(), pick(D), small=True)]; f = np.polyval; e = 0
    return "linalg", ls, p, e, f


def c_rng():
    n = pick("random random32 uniform normal integers integers choice choice_p permutation shuffle mix".split())
    seed = pick([ri(0, 100), ri(0, 2**32), ri(0, 2**63)])
    p = dict(n=n, seed=str(seed))
    sz = p["size"] = None if chance(0.1) else [ri(0, 9) for _ in range(ri(0, 4))] if chance(0.5) else [ri(0, 3000)]
    ls = []
    g = lambda: np.random.default_rng(seed)
    if n == "random": f = lambda: g().random(sz)
    if n == "random32": sz = p["size"] = sz or [2]; f = lambda: g().random(sz, np.float32)
    if n in ("uniform", "normal"):
        ls = [pick([ri(-3, 1), -0.7]), pick([ri(1, 5), 2.25])]
        if chance(0.3): ls[1] = view(shape(ri(0, 3)), pick(DT), small=True); ls[1].base[...] = np.abs(ls[1].base); p["size"] = None
        f = lambda a, b: getattr(g(), n)(a, b, p["size"])
    if n == "integers":
        dt = p["dt"] = pick(DT[:5] + ["int64"] * 3)
        ii = np.iinfo(dt) if dt != "bool" else None
        lo, hi = (0, 2) if ii is None else (ri(max(ii.min, -50), 50), ri(51, 250)) if chance(0.6) else (int(ii.min), int(ii.max))
        ep = p["ep"] = chance(0.3) and dt != "bool"
        if chance(0.1): lo, hi, p["size"] = hi, lo, [3]
        ls = [lo, hi]
        if dt == "int64" and chance(0.2): ls = [ri(-9, 1), V(R.integers(1, pick([9, 2**33, 2**60]), shape(ri(1, 3))))]; p["size"] = None
        f = lambda a, b: np.asarray(g().integers(a, b, p["size"], dtype=dt, endpoint=ep))
    if n in ("choice", "choice_p"):
        m = p["k"] = pick([ri(0, 30), ri(1, 400), ri(9000, 13000)]) if n == "choice" else ri(1, 60)
        rep, sh = p["rep"], p["sh"] = chance(0.5), chance(0.7)
        if not rep and sz and chance(0.95): sz = p["size"] = [min(int(np.prod(sz)), m // pick([1, 2, 60]))]
        if n == "choice_p": w = R.random(m) + 0.01; ls = [V(w / w.sum())]
        f = lambda q=None: np.asarray(g().choice(m, sz, rep, q, shuffle=sh))
    if n in ("permutation", "shuffle"):
        x = view(shape(ri(1, 4)), pick(DT)); a = p["ax"] = axis(x.a.ndim, 0); ls = [x]
        def f(x):
            if n == "permutation": return g().permutation(x, axis=a)
            c = x.copy(); g().shuffle(c, axis=a); return c
    if n == "mix":
        def f():
            r = g()
            return r.integers(0, 9, 3, np.uint8), r.random(2), r.integers(0, 70000, 3, np.int32), r.normal(size=3), r.permutation(5), r.random(3, np.float32), r.integers(0, 2, 5, bool), r.integers(0, 1000, 3)
    return "rng", ls, p, 0, f


def digest(a):
    a = np.asarray(a)
    w = np.frombuffer(a.astype(np.float64 if a.dtype.kind == "f" else np.int64).tobytes(), np.uint64)
    return np.array([(w * (2 * np.arange(len(w), dtype=np.uint64) + 1)).sum()]).view(np.int64)


def c_big():
    """sizes that take the parallel paths; both sides draw the input from the seed and only a digest is compared"""
    n = pick("sum mean sum1 sum0 cumsum sort argsort mask fancy add scale mod sqrt max1 min0 argmax any1 f32 isum rows clip where cols fsum fsum1 max".split())
    seed, m, step = ri(0, 1000), ri(300, 60000), pick([1, 1, 2, -1, -3])

    def f():
        r = np.random.default_rng(seed)
        a, b, ix = r.normal(size=3 * m), r.random(3 * m), r.integers(0, m, 2 * m)
        x, y = a[::step], b[::step]
        v = a.reshape(-1, 3)[::step]
        g = dict(sum=lambda: x.sum(), mean=lambda: x.mean(), sum1=lambda: v.sum(1), sum0=lambda: v.sum(0), cumsum=lambda: x.cumsum(), sort=lambda: np.sort(x),
                 argsort=lambda: np.argsort((y * 99).astype(int), kind="stable"), mask=lambda: x[y > 0.5], fancy=lambda: a[ix[::step]], add=lambda: x + y, scale=lambda: 2.5 * v.T, mod=lambda: x % 1.0,
                 sqrt=lambda: np.sqrt(y), max1=lambda: v.max(1), min0=lambda: v.min(0), argmax=lambda: v.argmax(1), any1=lambda: (v > 1).any(1), f32=lambda: x.astype("f4") * y.astype("f4"),
                 isum=lambda: ix[::step].sum(), rows=lambda: a.reshape(-1, 3)[ix[::step]], clip=lambda: np.clip(x, -0.5, 0.5), where=lambda: np.where(y > 0.5, x, 0), cols=lambda: v[:, [2, 0]],
                 fsum=lambda: x.astype("f4").sum(), fsum1=lambda: v.astype("f4").sum(1), max=lambda: x.max())
        return digest(g[n]())
    return "big", [], dict(n=n, seed=seed, m=m, step=step), 0, f


def enc(x):
    if isinstance(x, V):
        b = np.ascontiguousarray(x.base).reshape(x.base.shape)
        return dict(d=b.dtype.name, s=b.shape, x=b.tobytes().hex(), v=x.steps)
    if x is None: return None
    if isinstance(x, bool): return dict(b=x)
    if isinstance(x, int): return dict(i=str(x))
    if isinstance(x, float): return dict(f=np.float64(x).tobytes().hex())
    raise TypeError(type(x))


def out(x):
    x = np.asarray(x)
    if x.dtype == np.uint64: x = x.astype(np.int64)
    if x.dtype in (np.int8, np.int16, np.uint16): return None  # only bool ** bool and friends
    return enc(V(x))


MAKE = [c_bin] * 4 + [c_un] * 2 + [c_reduce] * 3 + [c_get] * 3 + [c_set] * 3 + [c_shape] * 3 + [c_join] * 3 + [c_sort] * 2 + [c_linalg] * 2 + [c_rng] * 2 + [c_big]
for _ in range(int(sys.argv[2])):
    o, a, p, t, f = pick(MAKE)()
    try:
        r = f(*[x.a if isinstance(x, V) else x for x in a])
        w = [out(x) for x in (r if isinstance(r, (tuple, list)) else (r,))]
        if None in w: continue
    except Exception as e: w = type(e).__name__
    print(json.dumps(dict(o=o, a=[enc(x) for x in a], p=p, t=t, w=w), separators=(",", ":"), default=lambda v: enc(v) if isinstance(v, V) else v.item()))
