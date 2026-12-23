"""Brute force stand-in for mathutils.bvhtree."""
import numpy as np
from mathutils import Vector


class BVHTree:
    @classmethod
    def FromPolygons(cls, v, f):
        t = cls()
        v = np.array([list(p) for p in v], float)
        tri = np.array([(q[0], q[k], q[k + 1]) for q in f for k in range(1, len(q) - 1)])
        t.poly = np.array([i for i, q in enumerate(f) for k in range(1, len(q) - 1)])
        t.a, t.e, t.g = v[tri[:, 0]], v[tri[:, 1]] - v[tri[:, 0]], v[tri[:, 2]] - v[tri[:, 0]]
        n = np.cross(t.e, t.g)
        t.n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20)
        return t

    def ray_cast(self, o, d, far=1e30):
        o, d = np.array(o), np.array(d.normalized())
        p = np.cross(d, self.g)
        det = (self.e * p).sum(1)
        with np.errstate(all='ignore'):
            inv = 1 / det
            s = o - self.a
            u = (s * p).sum(1) * inv
            q = np.cross(s, self.e)
            v = (d * q).sum(1) * inv
            t = (self.g * q).sum(1) * inv
            ok = (np.abs(det) > 1e-18) & (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9) & (t > 1e-9) & (t < far)
        if not ok.any():
            return None, None, None, None
        i = int(np.argmin(np.where(ok, t, np.inf)))
        return Vector(o + d * t[i]), Vector(self.n[i]), int(self.poly[i]), float(t[i])

    def find_nearest(self, p):
        p = np.array(p)
        c = self.a + (self.e + self.g) / 3
        i = int(np.argmin(((c - p) ** 2).sum(1)))
        return Vector(c[i]), Vector(self.n[i]), int(self.poly[i]), float(np.linalg.norm(c[i] - p))
