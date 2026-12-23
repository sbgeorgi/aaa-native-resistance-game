"""Independent numpy skinning (glTF spec formulas) for the test `skinning_matches_numpy`: run it and paste the output."""
import numpy as np


def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def trs(t, r, s):
    m = np.eye(4)
    m[:3, :3] = quat_mat(r) @ np.diag(s)
    m[:3, 3] = t
    return m


def slerp(a, b, f):
    a, b = np.array(a, float), np.array(b, float)
    d = a @ b
    if d < 0:
        b, d = -b, -d
    th = np.arccos(min(d, 1.0))
    return (np.sin((1 - f) * th) * a + np.sin(f * th) * b) / np.sin(th)


def hermite(v0, out0, v1, in1, dt, f):
    f2, f3 = f * f, f * f * f
    return (2 * f3 - 3 * f2 + 1) * v0 + (f3 - 2 * f2 + f) * dt * out0 + (3 * f2 - 2 * f3) * v1 + (f3 - f2) * dt * in1


ID = [0, 0, 0, 1]
rest = [([1, 0, 0], ID, [1, 1, 1]), ([0, 1, 0], ID, [1, 1, 1]), ([0, 1, 0], ID, [1, 1, 1])]
parent = [None, 0, 1]


def world(local):
    w = []
    for i, l in enumerate(local):
        m = trs(*l)
        w.append(m if parent[i] is None else w[parent[i]] @ m)
    return w


ibm = [np.linalg.inv(m) for m in world(rest)]
T = 0.7  # keys at 0.2 and 1.8, so the fraction is 0.3125
f, dt = (T - 0.2) / 1.6, 1.6
# joint 0: linear rotation; joint 1: cubic translation; joint 2: step scale
q0, q1 = ID, [0, 0, np.sin(0.6), np.cos(0.6)]
pose = [list(x) for x in rest]
pose[0][1] = slerp(q0, q1, f)
pose[1][0] = hermite(np.array([0, 1, 0.]), np.array([2, 0, 0.]), np.array([0, 1.5, 0.5]), np.array([0, 0, -1.]), dt, f)
pose[2][2] = [2, 1, 1]
jm = [w @ b for w, b in zip(world(pose), ibm)]
verts = [([0.5, 0.0, 0.0], [0, 1, 2], [1, 0, 0]), ([1.5, 1.2, 0.3], [0, 1, 2], [0.25, 0.75, 0]),
         ([0.8, 2.5, -0.4], [1, 2, 0], [0.4, 0.5, 0.1]), ([1.0, 2.0, 0.0], [2, 0, 0], [1, 0, 0])]
for p, j, w in verts:
    m = sum(wk * jm[jk] for jk, wk in zip(j, w))
    print('    [%.6f, %.6f, %.6f],' % tuple((m @ np.array(p + [1.0]))[:3]))
