"""The little of Blender's mathutils that the asset scripts use, in plain Python."""
import math


class Vector:
    def __init__(self, v=(0.0, 0.0, 0.0)): self.v = [float(x) for x in v]
    def __len__(self): return len(self.v)
    def __getitem__(self, i): return self.v[i]
    def __iter__(self): return iter(self.v)
    x = property(lambda s: s.v[0])
    y = property(lambda s: s.v[1])
    z = property(lambda s: s.v[2])
    length = property(lambda s: math.sqrt(sum(x * x for x in s.v)))
    def __add__(self, o): return Vector([a + b for a, b in zip(self, o)])
    def __sub__(self, o): return Vector([a - b for a, b in zip(self, o)])
    def __mul__(self, k): return Vector([a * k for a in self])
    __rmul__ = __mul__
    def __truediv__(self, k): return Vector([a / k for a in self])
    def __neg__(self): return self * -1
    def dot(self, o): return sum(a * b for a, b in zip(self, o))
    def cross(self, o): return Vector((self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x))
    def normalized(self): return self / (self.length or 1.0)
    def lerp(self, o, t): return self * (1 - t) + o * t
    def copy(self): return Vector(self)

    def to_track_quat(self, track, up):
        z = self.normalized()
        x = Vector((0, 1, 0)).cross(z)
        x = x.normalized() if x.length > 1e-6 else Vector((1, 0, 0))
        return Matrix(zip(x, z.cross(x), z))


class Matrix:
    def __init__(self, rows): self.r = [Vector(r) for r in rows]
    def __len__(self): return len(self.r)
    def __getitem__(self, i): return self.r[i]
    def to_matrix(self): return self
    def to_3x3(self): return self
    def transposed(self): return Matrix(zip(*self.r))
    inverted = transposed  # only rotations here

    def __matmul__(self, o):
        if isinstance(o, Vector):
            return Vector([r.dot(o) for r in self.r])
        c = o.transposed()
        return Matrix([[r.dot(k) for k in c.r] for r in self.r])

    def to_euler(self, order='XYZ'):
        r = self.r
        return Vector((math.atan2(r[2][1], r[2][2]), math.asin(max(-1.0, min(1.0, -r[2][0]))), math.atan2(r[1][0], r[0][0])))

    @staticmethod
    def Identity(n): return Matrix([[float(i == k) for k in range(n)] for i in range(n)])

    @staticmethod
    def Rotation(a, size, axis):
        c, s = math.cos(a), math.sin(a)
        return Matrix({'X': [(1, 0, 0), (0, c, -s), (0, s, c)], 'Y': [(c, 0, s), (0, 1, 0), (-s, 0, c)], 'Z': [(c, -s, 0), (s, c, 0), (0, 0, 1)]}[axis])


class Euler:
    def __init__(self, a, order='XYZ'): self.a = a
    def to_matrix(self): return Matrix.Rotation(self.a[2], 3, 'Z') @ Matrix.Rotation(self.a[1], 3, 'Y') @ Matrix.Rotation(self.a[0], 3, 'X')
