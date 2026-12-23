"""Every line prints the same here and in CPython with numpy 2.1.3: `python all.py > all.out` makes the reference."""
import numpy as np
import math
from numpy.linalg import norm

def t(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__ + ': ' + str(e)
    print(name, r)

def err(name, f):
    """the message says more here than in numpy, so only the type is compared"""
    try:
        print(name, f())
    except Exception as e:
        print(name, type(e).__name__)

a = np.arange(12).reshape(3, 4)
f = np.array([[0.5, -1.25, 3], [2, 0.125, -7.5]])
g32 = np.array([1.5, 2.5, -3.5], dtype=np.float32)

# making arrays
t('list', lambda: np.array([1, 2.5, True]))
t('nested', lambda: np.array([[1, 2], (3, 4)]))
t('bools', lambda: np.array([True, False]))
t('mixed', lambda: np.array([[np.arange(2), np.arange(2) + 0.5], [[7, 8], (9, 10)]]))
t('deep', lambda: np.array([[(1, 2), (3, 4)], [np.array([5, 6]), np.array([7, 8])]]))
t('range', lambda: np.array(range(4)))
t('scalars', lambda: np.array([np.float32(1), np.float32(2)]))
t('scalars2', lambda: np.array([np.float32(1), 2.0]))
t('empty', lambda: np.array([]))
t('empty2', lambda: np.array([[], []]))
t('zero-d', lambda: np.array(5.0))
t('zero-d int', lambda: np.asarray(3))
t('u8', lambda: np.array([1, 255], dtype=np.uint8))
t('dt str', lambda: np.array([1, 2], 'f4'))
t('dt float', lambda: np.array([1, 2], float))
t('ndmin', lambda: np.array([1, 2], ndmin=2))
t('zeros', lambda: np.zeros((2, 3)))
t('zeros int', lambda: np.zeros(3, int))
t('ones', lambda: np.ones((2, 1), dtype=np.int32))
t('full', lambda: np.full((2, 2), 7))
t('full row', lambda: np.full((2, 2), [1.0, 2.0]))
t('full f32', lambda: np.full(3, 0.1, dtype=np.float32))
t('empty()', lambda: np.empty((2, 0, 3)).shape)
t('likes', lambda: (np.zeros_like(a), np.ones_like(f), np.full_like(a, 9), np.empty_like(f, dtype=bool).dtype))
t('arange', lambda: (np.arange(3), np.arange(1, 2, 0.25), np.arange(5, 0, -2), np.arange(3.0), np.arange(0, 3, dtype=float)))
t('linspace', lambda: (np.linspace(0, 1, 5), np.linspace(0, 1, 4, endpoint=False), np.linspace([0, 1], [1, 3], 3), np.linspace(1, 5, 1)))
t('eye', lambda: (np.eye(3), np.eye(2, 3, 1), np.identity(2)))
t('ctor', lambda: (np.float32(0.1), np.float64(3), np.int32(3.9), np.float32([1, 2]), np.uint8(7), np.int64('12') , np.bool_(1)))

# scalars
s = f[0, 1]
t('scalar', lambda: (s, s * 2, 2 * s, s + np.float32(1), s ** 2, -s, abs(s), s // 1, s % 1, s > 0, s == -1.25, 1 / s, 3 - s))
t('int scalar', lambda: (a[1, 2], a[1, 2] + 1, a[1, 2] / 4, a[1, 2] // 4, a[1, 2] ** 2, 2 ** a[0, 3], a[1, 2] * 0.5, a[1, 2] % 4, a[1, 2] & 3, a[1, 2] << 1, ~a[1, 2]))
t('f32 scalar', lambda: (g32[0] * 2.0, g32[0] * np.float64(2), g32[0] + 1, g32[0] * g32[1]))
t('str', lambda: (str(s), str(g32[0]), str(a[0]), str(np.True_), f'{s}', f'{s:.3f}', f'{a[1, 1]:04d}', '%.2f' % s, f'{a[0]}', format(np.float32(0.1))))
t('float()', lambda: (float(s), int(a[1, 2]), bool(a[0, 0]), float(np.array(2.5)), float(round(s, 1)), round(s), int(np.float32(3.7))))
t('math', lambda: (math.sqrt(a[2, 1]), math.floor(s), math.hypot(s, 1.0), max(s, 0), min([s, f[0, 0]]), sum(np.array([1.5, 2.5]))))
t('index by', lambda: ([10, 20, 30][a[0, 2]], list(range(a[0, 3])), 'abc'[a[0, 1]], [0] * a[0, 3], (1, 2) * np.int64(2)))
t('key', lambda: ({np.int64(3): 'x'}[3], {3: 'x'}[np.int64(3)], {np.float64(1.5): 'y'}[1.5], len({np.int64(1), 1, np.int64(1), 1.0}), np.int64(2) in {1: 0, 2: 0}, {(np.int64(1), 2): 5}[(1, 2)]))
t('zero', lambda: (np.float64(1) / 0 , np.float64(0) / 0))
t('attrs', lambda: (s.dtype, s.shape, s.ndim, s.size, s.item(), s.astype(int), s.round(1), s.tolist(), np.isnan(s)))
t('is', lambda: (isinstance(s, float), isinstance(s, (int, float)), isinstance(a[0, 0], np.integer), isinstance(s, np.floating), isinstance(a, np.ndarray), isinstance(s, np.ndarray), isinstance(a[0, 0], int), isinstance(g32[0], np.float32), isinstance(g32[0], np.number)))
t('has', lambda: (hasattr(s, '__len__'), hasattr(a, '__len__'), hasattr(a, 'shape'), hasattr(a, 'foo'), hasattr(s, 'dtype')))
t('s[None]', lambda: (s[None], s[()], np.float64(2)[...]))
t('none', lambda: (s == None, s != None, a is None, s == 'x'))

# operators
t('ops', lambda: (a + 1, 1 - a, a * 2.0, a / 4, a // 5, a % 5, a ** 2, -a, abs(f), a & 1, a > 5, 5 > a, a == a.T.T, a != 3))
t('list ops', lambda: (a[0] + [1, 2, 3, 4], [1, 2, 3, 4] * a[0], (1, 1, 1, 1) - a[0], a[0] @ [1, 2, 3, 4]))
t('short', lambda: (f[0] + f[1], 1 - f[0], f[0] / 0, f[:, 0] * 2.0, f[:, 0] - f[0, :2], f[0] * True, f[0] * np.float64(2), f[0][::-1] / f[1]))
t('matmul', lambda: (a @ a.T, f @ np.eye(3), a[0] @ a[1], [1, 2] @ f))
t('weak', lambda: ((g32 * 2.0).dtype, (g32 * np.float64(2)).dtype, (np.arange(3, dtype=np.uint8) + 1).dtype, (a * 1.0).dtype, (np.array([True]) + 1).dtype, (g32 + np.arange(3)).dtype))
def inplace():
    x = np.arange(6.0).reshape(2, 3); y = x
    x += 1; x[0] *= 2; x[:, 1] -= [10, 20]; x[1, 2] += 0.5; x[x > 5] = 0; x /= 2; x **= 2
    return y, x is y
t('inplace', inplace)
def views():
    x = np.zeros((3, 3)); r = x[1]; r[:] = 5; x.T[0] = 1; x[::2, 1:] = [[1, 2], [3, 4]]; x[[0, 1], [0, 1]] = 9; x[-1] = 0; c = x.copy(); x[:] = 0
    x[..., 0] = np.arange(3); x.flat[4] = 8
    return c, x
t('views', views)
def is_type_error(f):
    try: f()
    except TypeError: return True
def exec_int():
    x = np.arange(3)
    x += 1.5
    return x
t('int inplace', lambda: is_type_error(exec_int))
t('truth', lambda: (bool(np.array([1])), not np.array([0.0])))
err('truth2', lambda: bool(np.array([1, 2])))
t('in', lambda: (3 in a, 99 in a, 0.5 in f))
t('chain', lambda: [i for i in range(3) if 0 < a[0, i] <= 2])
err('eq shapes', lambda: a[0] == a[:, 0])

# indexing
t('basic', lambda: (a[1], a[-1, -1], a[:, 1], a[1:, ::2], a[::-1, 0], a[..., 1], a[None, 0].shape, a[0, :, None].shape, a[1, ...], a[()].shape))
t('fancy', lambda: (a[[0, 2]], a[[0, 1], [1, 2]], a[a > 8], a[:, [3, 0]], a[np.array([True, False, True])], a[np.array([[0, 1], [2, 0]])].shape, a[[]].shape, a[[2, 0], 1:3]))
t('s_', lambda: (a[np.s_[1:, ::2]], np.s_[1:3], np.s_[1, 2:]))
t('unpack', lambda: [x + y + z for x, y, z in f])
def unpack():
    (p, q, r), rest = f
    m, *n = a[0]
    return p, q, r, rest, m, n
t('unpack2', unpack)
t('iter', lambda: ([row.sum() for row in a], list(a[0]), [int(x) for x in a[1]], sorted(f[1]), list(zip(a[0], a[1]))[1], dict(enumerate(a[:, 0]))))
t('len', lambda: (len(a), len(a[0]), a.size, a.shape, a.ndim, a.T.shape, a.nbytes, a.itemsize, a.dtype))
t('oob', lambda: a[5])
t('oob2', lambda: a[0, 9])
t('too many', lambda: a[0, 0, 0])
err('mask shape', lambda: a[np.array([True, False])])
def exec_set():
    x = np.zeros(3)
    x[:2] = [1, 2, 3]
err('set shape', exec_set)

# methods and functions
t('reduce', lambda: (a.sum(), a.sum(0), a.sum(axis=1), a.sum(axis=(0, 1)), a.sum(-1, keepdims=True), f.mean(), f.mean(0), f.min(), f.max(1), a.prod(), f.std(), f.var(0, ddof=1), np.ptp(f, axis=0)))
t('sum', lambda: (np.sum([1, 2, 3]), np.sum(a, axis=0), np.sum([[1.5], [2]]), g32.sum(), (a > 3).sum(), np.mean([True, False]), np.sum(a, dtype=np.float32)))
t('minmax', lambda: (np.min(f), np.max(f, axis=0), a.max(initial=100), np.array([]).max(initial=0), np.amin(a), a.min(axis=1, keepdims=True)))
t('any', lambda: (a.any(), a.all(), np.any(a > 10, axis=1), np.all(a >= 0), (a > 3).any(axis=0)))
t('arg', lambda: (a.argmax(), f.argmin(1), np.argmax(f, axis=0), np.argsort([3, 1, 2]), f.argsort(axis=0), np.argpartition([3, 1, 2], 0)[0]))
t('cum', lambda: (a.cumsum(), np.cumsum(f, axis=1), np.cumprod([1, 2, 3])))
def sorting():
    x = np.array([3, 1, 2]); r = x.sort(); return x, r, np.sort(f), np.sort(f, axis=0), np.sort(f, axis=None)
t('sort', sorting)
t('shape fns', lambda: (a.reshape(2, -1), a.reshape((6, 2)).shape, a.reshape(-1).shape, np.reshape(a, (4, 3)).shape, a.ravel(), a.flatten().shape, a.transpose(1, 0).shape, a.T, np.transpose(a).shape, a.swapaxes(0, 1).shape, a[None].squeeze().shape, a[:, :1].squeeze(1), np.expand_dims(a, 1).shape, np.moveaxis(a[None], 0, -1).shape))
err('bad reshape', lambda: a.reshape(5, -1))
t('bad reshape2', lambda: a.reshape(5))
t('astype', lambda: (f.astype(int), a.astype(np.float32), f.astype('uint8' if False else np.int32), a.astype(bool), (f > 0).astype(float)))
t('item', lambda: (a.item(3), a.item(1, 2), f[0].tolist(), a.tolist(), g32.tolist(), np.array(3).tolist()))
t('clip', lambda: (np.clip(f, 0, 1), np.clip(a, 2, None), f.clip(-1), a.clip(min=3, max=5), np.clip(5, 0, 3), np.clip(f, [0, 0, 0], 1), np.clip(0.5, 0.0, 1.0)))
t('where', lambda: (np.where(a > 5, a, 0), np.where(f > 0, 1.0, f), np.where(a[0] > 1), np.where(True, 1, 2)))
t('joins', lambda: (np.stack([a[0], a[1]]), np.stack([a[0], a[1]], axis=1), np.stack([a[0], a[1]], -1).shape, np.concatenate([a, a[:1]]), np.concatenate([a, a], axis=1).shape, np.concatenate([[1, 2], [3.5]]), np.vstack([a[0], a]).shape, np.hstack([a[0], [9]]), np.column_stack([a[0], a[1]]), np.append(a[0], 5), np.append(a, [[1, 2, 3, 4]], axis=0).shape))
t('stack array', lambda: (np.stack(a), np.concatenate(a), np.stack([1, 2])))
t('r_ c_', lambda: (np.r_[0, a[0], 5.5], np.r_[1:4, 9], np.r_[0:1:3j], np.c_[a[0], a[1]], np.c_[f, [1, 2]], np.c_[1:3, 3:5]))
t('grids', lambda: (np.meshgrid([1, 2], [3, 4, 5]), np.meshgrid([1, 2], [3, 4, 5], indexing='ij'), np.mgrid[0:2, 0:3], np.mgrid[0:1:3j], np.mgrid[-1:1:3j, 0:2:2j]))
t('repeat', lambda: (np.repeat([1, 2], 2), np.repeat(a[:2], [1, 2], axis=0), a[0].repeat(2), np.tile([1, 2], 2), np.tile([1, 2], (2, 1)), np.tile(a[:1], 2)))
t('roll', lambda: (np.roll(a[0], 1), np.roll(a, -1, 0), np.roll(a, 1, axis=1), np.roll(a, (1, 1), axis=(0, 1)), np.flip(a[0]), a[::-1][0], np.fliplr(a)[0]))
t('pad', lambda: (np.pad([1, 2], 1), np.pad(a[:1], ((0, 1), (1, 0))), np.pad([1, 2, 3], (1, 2), mode='edge'), np.pad([1, 2, 3], 2, 'wrap'), np.pad([1, 2, 3], 2, 'reflect'), np.pad(a[:2, :2], 1, constant_values=9)))
t('unique', lambda: (np.unique([3, 1, 3]), np.unique([3, 1, 3], return_inverse=True), np.unique([3, 1, 3], return_index=True, return_counts=True), np.unique([[1, 2], [1, 2], [0, 1]], axis=0)))
t('search', lambda: (np.searchsorted([1, 2, 3], 2), np.searchsorted([1, 2, 3], [0, 2, 9], side='right'), a[0].searchsorted(2)))
t('interp', lambda: (np.interp(0.5, [0, 1], [10, 20]), np.interp([-1, 0.25, 3], (0, 1), (0, 4)), np.interp([-1, 3], [0, 1], [0, 4], left=-9, right=9)))
t('diff', lambda: (np.diff([1, 4, 9]), np.diff(a, axis=0), np.diff([1, 4, 9], n=2), np.diff([1, 2], append=5), np.diff([1, 2], prepend=[0, 0])))
t('gradient', lambda: (np.gradient([1.0, 4, 9]), np.gradient(f, axis=1), np.gradient([1, 4, 9], 2), np.gradient(f), np.gradient([1.0, 4, 9], [0, 1, 3])))
t('cross', lambda: (np.cross([1, 0, 0], [0, 1, 0]), np.cross(f, [0, 0, 1])))
t('products', lambda: (np.outer([1, 2], [3, 4]), np.dot(a[0], a[1]), a.dot(a.T).shape, np.kron([1, 2], [1, 1]), np.einsum('ij,ij->i', a, a), np.einsum('nmk,mk->nm', np.ones((2, 3, 4)), a), np.einsum('ii', np.eye(3))))
t('nonzero', lambda: (np.nonzero(a[0] > 1), np.flatnonzero(a > 8), (a > 9).nonzero(), np.argwhere(a > 9), np.count_nonzero(a)))
t('stats', lambda: (np.median(f), np.median(a, axis=1), np.percentile(a, 30), np.percentile(a, [25, 75]), np.quantile(f, 0.5, axis=0)))
def put():
    x = np.zeros((2, 3)); np.put_along_axis(x, np.array([[1], [2]]), 5, axis=1); return x
t('along', lambda: (np.take_along_axis(f, np.argsort(f, axis=1), axis=1), np.take([5, 6, 7], [2, 0]), a.take([0, 1], axis=1), put()))
t('counts', lambda: (np.bincount([0, 2, 2]), np.bincount([0, 1, 1], weights=[0.5, 1, 1.5], minlength=4), np.unravel_index(5, (3, 4)), np.unravel_index([5, 6], (3, 4))))
t('close', lambda: (np.isclose([1, 2], [1, 2.1]), np.allclose(1, 1 + 1e-9), np.array_equal([1, 2], [1, 2])))
t('floats', lambda: (np.isfinite([1, np.inf, np.nan]), np.isnan(np.nan), np.nan_to_num([np.nan, 1.0]), np.modf([1.5, -2.25]), np.sign([-2.0, 0, 3]), np.floor(-0.5), np.round(f), np.round(2.567, 1), np.round(1234, -2), a.round(), np.mod(-1, 3), np.trunc(-1.5)))
t('poly', lambda: (np.round(np.polyfit([0, 1, 2], [1, 3, 7], 2), 6) + 0.0, np.polyval([1, 2, 3], 2)))
t('broadcast', lambda: (np.broadcast_to([1, 2], (2, 2)), np.broadcast_arrays([1, 2], [[1], [2]]), np.atleast_1d(3), np.atleast_2d([1, 2]), np.atleast_1d(a) is not None))
t('isscalar', lambda: (np.isscalar(3), np.isscalar(s), np.isscalar(a), np.isscalar('x'), np.isscalar([1])))
t('diag', lambda: (np.diag([1, 2]), np.diag(a), np.trace(a), np.shape([[1, 2]]), np.ndim(3), np.size(a)))
t('bytes', lambda: (np.array([1, 2], dtype=np.uint8).tobytes(), np.frombuffer(b'\x01\x02\x03', dtype=np.uint8)))
def filled():
    x = np.empty(2); x.fill(3); return x
t('fill', filled)
def outs():
    x = np.zeros(3); r = np.add([1, 2, 3], 1, out=x); np.sin(x, x); return r is x, np.round(x, 6), np.sum(a, axis=1, out=np.zeros(3, int))
t('out', outs)

# ufuncs
q = np.linspace(0.1, 0.9, 4)
for name in 'sin cos tan exp log sqrt tanh arccos arcsin arctan radians degrees log2 log10 square cosh floor ceil sign'.split():
    fn = getattr(np, name)
    t(name, lambda: (np.round(fn(q), 9), np.round(float(fn(0.5)), 9), fn(np.float32([0.25, 0.5])).dtype))
t('two', lambda: (np.hypot(3, 4), np.arctan2([1.0], [2]), np.maximum(a, 5), np.minimum([1, 2], 1.5), np.power(2, [1, 2]), np.logaddexp(0.0, 0.0), np.fmod(-5, 3), np.maximum(1, np.nan), np.logical_and([1, 0], 1), np.multiply(2, 3)))
t('ufunc methods', lambda: (np.maximum.reduce([a[0], a[1], [9, 0, 0, 0]]), np.minimum.reduce([1, 2]), np.add.reduce(a), np.multiply.accumulate([1, 2, 3]), np.maximum.accumulate([1, 3, 2]), np.maximum.accumulate(f, axis=1), np.add.outer([1, 2], [3, 4]), np.hypot.reduce([3.0, 4.0]), np.logical_or.reduce([[1, 0], [0, 0]])))
def at():
    x = np.zeros(3); np.add.at(x, [0, 0, 2], 1); np.maximum.at(x, [1, 1, 0], [5, 3, 1]); np.subtract.at(x, ([2, 2],), 1); return x
t('at', at)
t('repr', lambda: (np.sin, np.maximum, np.dtype('f4'), np.dtype(int)))
t('map', lambda: list(map(np.sqrt, [4.0, 9.0])))
t('angle', lambda: (np.round(np.angle(np.exp(1j * np.array([0.5, 4.0, -3.5]))), 9), np.angle([-1.0, 1.0]), np.angle(1j), np.round(np.abs(np.exp(2j * q)), 9), np.unwrap([0, 3, 6.5, 0.2]), (1j * a[0]).real, ((1 + 1j) * a[0]).imag))
def errs():
    with np.errstate(divide='ignore', invalid='ignore'):
        return np.array([1.0, 0]) / 0
t('errstate', errs)

# linalg
m = np.array([[2.0, 1, 0], [1, 3, 1], [0, 1, 4]])
t('norm', lambda: (norm([3, 4]), np.linalg.norm(f, axis=1), np.linalg.norm(f, axis=-1, keepdims=True), np.linalg.norm(m), np.linalg.norm([1, -2], 1), np.linalg.norm([1, -2], np.inf), np.round(np.linalg.norm(m, 2), 9), np.linalg.norm([[3.0, 4.0]], axis=(0, 1))))
t('solve', lambda: (np.round(np.linalg.det(m), 9), np.round(np.linalg.inv(m), 9), np.round(np.linalg.solve(m, [1, 2, 3]), 9), np.round(np.linalg.eigh(m)[0], 9), np.round(np.linalg.svd(m)[1], 9), np.round(np.linalg.svd(f, full_matrices=False)[1], 9)))
t('lstsq', lambda: [np.round(x, 9) for x in np.linalg.lstsq(np.array([[0.0, 1], [1, 1], [2, 1]]), np.array([1.0, 3, 6]), rcond=None)])
t('singular', lambda: np.linalg.inv(np.zeros((2, 2))))
try:
    np.linalg.inv(np.zeros((2, 2)))
except np.linalg.LinAlgError as e:
    print('caught', e)
try:
    a.sum(axis=7)
except ValueError as e:
    print('axis', type(e).__name__, e)

# random
rng = np.random.default_rng(7)
t('random', lambda: (rng.random(), rng.uniform(-1, 1), rng.normal(), rng.integers(10), rng.integers(1, 7, 5), rng.random(3), rng.random((2, 2)), rng.uniform(0, [1, 2, 3]), rng.uniform(-1, 1, (2, 2)), rng.normal(0, 2, 3), rng.normal(size=2), rng.standard_normal(2)))
t('choice', lambda: (rng.choice(5), rng.choice([1.5, 2.5]), rng.choice(5, 3), rng.choice(5, 3, replace=False), rng.choice([-1, 1]), rng.choice(3, 4, p=[0.1, 0.2, 0.7]), rng.choice(a, 2).shape, rng.integers(0, 256, 4, dtype=np.uint8), rng.integers(1, 3, endpoint=True), rng.random(2, dtype=np.float32)))
def shuffled():
    l = [1, 2, 3, 4, 5]; x = np.arange(5); rng.shuffle(l); rng.shuffle(x); return l, x, rng.permutation(5), rng.permutation([4, 5, 6])
t('shuffle', shuffled)
t('seeds', lambda: (np.random.default_rng([1, 2]).random(), np.random.default_rng(np.int64(7)).random(), np.random.default_rng(2 ** 40).integers(1000)))

# errors, numpy's words
t('ragged', lambda: np.array([[1, 2], [3]]))
t('ragged2', lambda: np.array([[1, 2], 3]))
t('ragged3', lambda: np.array([a[0], a[0][:2]]))
err('broadcast err', lambda: np.zeros(3) + np.zeros(4))
err('mm err', lambda: np.zeros(3) @ np.zeros(4))
t('concat err', lambda: np.concatenate([np.zeros((2, 2)), np.zeros((3, 3))]))
t('no arrays', lambda: np.stack([]))
t('no arrays2', lambda: np.concatenate([]))
err('item()', lambda: np.zeros(3).item())
t('neg', lambda: np.zeros((2, -1)))
t('u8 err', lambda: np.array([300], dtype=np.uint8))
t('u8 add', lambda: np.array([1], dtype=np.uint8) + 300)
t('axis', lambda: np.zeros((2, 2)).sum(axis=3))
err('max0', lambda: np.zeros(0).max())
t('0-d len', lambda: len(np.array(1)))
t('0-d iter', lambda: list(np.array(1)))
err('format', lambda: f'{np.zeros(2):.2f}')
t('where err', lambda: np.where([1], 2))
t('seed', lambda: np.random.default_rng(-1))
err('unhashable', lambda: {np.zeros(2): 1} and 0)
err('intpow', lambda: np.arange(3) ** -1)
print(np.array([1.0, 2.5]), np.float64(2), a[0, 0], np.zeros((2, 2)), np.pi, np.newaxis, np.inf)
print(np.arange(2000), np.linspace(0, 1, 7))

# keyword arguments and corners found by comparing every expression an asset script may write
q = np.array([3.0, 1.0, 2.0])
nq = np.array([1.0, np.nan, 3.0, -np.inf])
t('diag k', lambda: (np.diag(q, 1), np.diag(q, -2), np.diag(np.arange(12).reshape(3, 4), 1), np.diag(np.arange(12).reshape(3, 4), -1)))
t('count axis', lambda: (np.count_nonzero(np.eye(3)[:2], axis=0), np.count_nonzero(np.eye(3), axis=1, keepdims=True)))
t('expand', lambda: [np.expand_dims(q, x).shape for x in (0, -1, (0, 2), (-1, 0), (1, 2))])
t('isclose nan', lambda: (np.isclose(nq, nq, equal_nan=True), np.isclose(nq, nq)))
t('size axis', lambda: (np.size(np.zeros((3, 4)), 0), np.size(np.zeros((3, 4)), -1), np.size([1, 2])))
t('fabs', lambda: (np.fabs(-3), np.fabs(np.arange(-2, 2)), np.abs(-3)))
t('eq none', lambda: (q == None, q != None, np.arange(2) == 'x'))
t('callable', lambda: (callable(np.sin), callable(q)))
def put(v):
    x = np.arange(3); x[1] = v; return x
t('nan to int', lambda: put(np.nan))
t('inf to int', lambda: put(np.inf))
t('list nan', lambda: np.array([1.0, np.nan], int))
t('floats to int', lambda: (put(1.7), np.array([1.7, -1.7], int), np.full(2, 2.9, int), np.array([np.nan, 0], bool)))
w = np.array([[1.5, np.nan, -np.inf], [-2.0, 0.0, 7.25]])
t('short', lambda: (w ** 2, 2 / w[1:], w - w, w[:, ::2] * w[:, :2], w.T + 1, w[:0] * 2, 3 - w[0], w * w[0], w ** 2.0))
t('clip', lambda: (np.clip(w, -1, 2), np.clip(w, 2, -1), np.clip(w.T, 0, 1.5), np.clip(w, np.nan, 1), w[0].clip(0, 1, out=np.zeros(3)), np.clip(w[:0], 0, 1), np.clip(np.arange(5), 1, 2.5)))
t('isin', lambda: np.isin([[1, 2], [3, 4]], [4, 2, 9]))
t('isin float', lambda: np.isin(np.array([1.0, 2.5, np.nan]), [np.nan, 2.5], invert=True))
t('lexsort', lambda: np.lexsort((np.array([3, 1, 2, 1, 0]), np.array([1, 0, 1, 0, 1]))))
t('lexsort 2d', lambda: np.lexsort(np.array([[2.0, 1.0, 0.0], [0.0, 0.0, -1.0]])))
