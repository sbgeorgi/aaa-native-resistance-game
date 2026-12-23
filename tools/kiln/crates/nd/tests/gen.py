"""Writes golden.txt: numpy's answer for every Python expression in the ck!("...") lines of oracle.rs:
dtype, shape, about 24 evenly spaced elements and a digest of all.
Run only after adding checks: python -X utf8 crates/nd/tests/gen.py   (numpy 2.1.3)"""
import os
import re
import warnings

import numpy as np

warnings.simplefilter("ignore")
here = os.path.dirname(os.path.abspath(__file__))
rng = np.random.default_rng


def h(a):
    """order-sensitive digest of many 8-byte (or f32) values"""
    w = np.frombuffer(a.tobytes(), np.uint64 if a.itemsize == 8 else np.uint32).astype(np.uint64)
    k = 2 * np.arange(len(w), dtype=np.uint64) + 1
    return np.array([np.bitwise_xor.reduce(w * k), (w * k).sum()], np.uint64).view(np.int64)


def shuffled(a, seed, axis=0):
    rng(seed).shuffle(a, axis=axis)
    return a


def after(a, f):
    f(a)
    return a


def setup():
    V = rng(1).normal(size=(50, 3))
    W = rng(2).normal(size=(50, 3))
    F = V.astype(np.float32)
    I = rng(3).integers(-20, 20, (6, 7))
    J = rng(4).integers(1, 9, (6, 7))
    U = rng(5).integers(0, 256, (4, 5), dtype=np.uint8)
    T = rng(6).random((4, 5, 6))
    L = rng(7).normal(size=1201) * 10.0
    M = rng(8).normal(size=(5, 5))
    N = np.array([1.5, np.nan, -2.0, np.inf, -0.0, -np.inf, 0.0, 7.0])
    X = np.sort(rng(9).random(40))
    return {k: v for k, v in locals().items()}


out = []
for m in re.finditer(r'ck!\("((?:[^"\\]|\\.)*)"', open(os.path.join(here, "oracle.rs"), encoding="utf8").read()):
    e = m[1].replace('\\"', '"')
    r = eval(e, {**globals(), **setup()})
    if isinstance(r, str):
        out.append(f"{e}\tstr\t\t{r.encode().hex()}")
        continue
    r = np.asarray(r)
    some = r.reshape(-1)[:: max(1, -(-r.size // 24))]
    pad = np.frombuffer(r.tobytes() + bytes(-r.nbytes % 8), np.uint64)
    out.append(f"{e}\t{r.dtype.name}\t{','.join(map(str, r.shape))}\t{some.tobytes().hex()}\t{h(pad).tobytes().hex()}")
open(os.path.join(here, "golden.txt"), "w", newline="\n", encoding="utf8").write("\n".join(out) + "\n")
print(len(out), "cases")
