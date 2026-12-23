"""The mesh primitives of tideborn/tools/forge-items.py: each call adds triangles to the list of one material, in glTF axes (y up)."""
import math
import kiln as k

TAU = math.tau


def v_add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def v_sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def v_mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def v_dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def v_cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def v_len(a): return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
def v_norm(a):
    l = v_len(a)
    return (a[0] / l, a[1] / l, a[2] / l) if l > 1e-8 else (0.0, 1.0, 0.0)


def rot_xyz(p, rx=0.0, ry=0.0, rz=0.0):
    x, y, z = p
    if rx:
        cx, sx = math.cos(rx), math.sin(rx)
        y, z = y * cx - z * sx, y * sx + z * cx
    if ry:
        cy, sy = math.cos(ry), math.sin(ry)
        x, z = x * cy + z * sy, -x * sy + z * cy
    if rz:
        cz, sz = math.cos(rz), math.sin(rz)
        x, y = x * cz - y * sz, x * sz + y * cz
    return (x, y, z)


class MeshPart:
    """Triangles of one material. A flat mesh gets its own corners, so kiln's smooth shading keeps its faces hard."""

    def __init__(self):
        self.v, self.f = [], []

    def add_mesh(self, verts, tris, smooth=True, pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
        tx = []
        for x, y, z in verts:
            p = rot_xyz((x * scale[0], y * scale[1], z * scale[2]), *rot)
            tx.append((p[0] + pos[0], p[1] + pos[1], p[2] + pos[2]))
        # every solid here is closed; the original winds many of them inward, which only its double sided materials hide
        o = tx[0]
        if sum(v_dot(v_sub(tx[a], o), v_cross(v_sub(tx[b], o), v_sub(tx[c], o))) for a, b, c in tris) < 0:
            tris = [(a, c, b) for a, b, c in tris]
        n = len(self.v)
        if smooth:
            self.v += tx
            self.f += [(n + a, n + b, n + c) for a, b, c in tris]
        else:
            self.v += [tx[i] for t in tris for i in t]
            self.f += [(i, i + 1, i + 2) for i in range(n, n + 3 * len(tris), 3)]


class Sculptor:
    def __init__(self):
        self.parts = {}

    def part(self, mat):
        if mat not in self.parts:
            self.parts[mat] = MeshPart()
        return self.parts[mat]

    def lathe(
        self,
        mat: str,
        profile: list[tuple[float, float]],
        segs: int = 20,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        scale=(1, 1, 1),
        smooth=True,
        twist=0.0,
        flutes=0,
        flute_amp=0.0,
        cap_bottom=True,
        cap_top=True,
    ):
        """Revolve a 2D (radius, y) profile around Y with optional twist & architectural fluting."""
        s = segs
        verts: list[tuple[float, float, float]] = []
        tris: list[tuple[int, int, int]] = []
        rings = len(profile)
        for ri, (rad, y) in enumerate(profile):
            v_coord = ri / max(1, rings - 1)
            for si in range(s):
                u = si / s
                ang = u * TAU + twist * v_coord
                r = rad * (1.0 + flute_amp * math.cos(flutes * ang)) if flutes else rad
                verts.append((math.cos(ang) * r, y, math.sin(ang) * r))
        for ri in range(rings - 1):
            for si in range(s):
                sn = (si + 1) % s
                a = ri * s + si
                b = ri * s + sn
                c = (ri + 1) * s + sn
                d = (ri + 1) * s + si
                tris.append((a, c, b))
                tris.append((a, d, c))
        if cap_bottom and profile[0][0] > 1e-4:
            ci = len(verts)
            verts.append((0.0, profile[0][1], 0.0))
            for si in range(s):
                sn = (si + 1) % s
                tris.append((ci, si, sn))
        if cap_top and profile[-1][0] > 1e-4:
            ci = len(verts)
            verts.append((0.0, profile[-1][1], 0.0))
            top = (rings - 1) * s
            for si in range(s):
                sn = (si + 1) % s
                tris.append((ci, top + sn, top + si))
        self.part(mat).add_mesh(verts, tris, smooth=smooth, pos=pos, rot=rot, scale=scale)

    def box(
        self,
        mat: str,
        size=(0.2, 0.2, 0.2),
        bevel=0.0,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        smooth=False,
    ):
        """Beveled box / blade blank."""
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        if bevel > 0.001:
            # 3-slice beveled prism along Y for crisp catch-light edges
            b = min(bevel, hx * 0.45, hy * 0.45, hz * 0.45)
            layers = [
                (-hy, hx - b, hz - b),
                (-hy + b, hx, hz),
                (hy - b, hx, hz),
                (hy, hx - b, hz - b),
            ]
            verts = []
            tris = []
            for y, rx, rz in layers:
                # 8-point chamfered rectangle in XZ
                pts = [
                    (-rx + b * 0.45, y, -rz),
                    (rx - b * 0.45, y, -rz),
                    (rx, y, -rz + b * 0.45),
                    (rx, y, rz - b * 0.45),
                    (rx - b * 0.45, y, rz),
                    (-rx + b * 0.45, y, rz),
                    (-rx, y, rz - b * 0.45),
                    (-rx, y, -rz + b * 0.45),
                ]
                verts.extend(pts)
            ring = 8
            for li in range(len(layers) - 1):
                for si in range(ring):
                    sn = (si + 1) % ring
                    a, b0 = li * ring + si, li * ring + sn
                    c, d = (li + 1) * ring + sn, (li + 1) * ring + si
                    tris.append((a, b0, c))
                    tris.append((a, c, d))
            # bottom cap
            bc = len(verts)
            verts.append((0.0, -hy, 0.0))
            for si in range(ring):
                tris.append((bc, (si + 1) % ring, si))
            # top cap
            tc = len(verts)
            verts.append((0.0, hy, 0.0))
            top = (len(layers) - 1) * ring
            for si in range(ring):
                tris.append((tc, top + si, top + (si + 1) % ring))
            self.part(mat).add_mesh(verts, tris, smooth=smooth, pos=pos, rot=rot)
            return

        verts = [
            (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
            (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
        ]
        tris = [
            (0, 2, 1), (0, 3, 2),
            (4, 5, 6), (4, 6, 7),
            (0, 1, 5), (0, 5, 4),
            (2, 3, 7), (2, 7, 6),
            (0, 4, 7), (0, 7, 3),
            (1, 2, 6), (1, 6, 5),
        ]
        self.part(mat).add_mesh(verts, tris, smooth=smooth, pos=pos, rot=rot)

    def sphere(
        self,
        mat: str,
        radius=0.1,
        segs=20,
        rings=14,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        scale=(1, 1, 1),
        smooth=True,
    ):
        s = segs
        rg = max(5, rings)
        verts = []
        tris = []
        for ri in range(rg + 1):
            phi = ri / rg * math.pi
            y = math.cos(phi) * radius
            r = math.sin(phi) * radius
            for si in range(s):
                u = si / s
                th = u * TAU
                verts.append((math.cos(th) * r, y, math.sin(th) * r))
        for ri in range(rg):
            for si in range(s):
                sn = (si + 1) % s
                a = ri * s + si
                b = ri * s + sn
                c = (ri + 1) * s + sn
                d = (ri + 1) * s + si
                if ri > 0:
                    tris.append((a, b, c))
                if ri < rg - 1:
                    tris.append((a, c, d))
        self.part(mat).add_mesh(verts, tris, smooth=smooth, pos=pos, rot=rot, scale=scale)

    def torus(
        self,
        mat: str,
        major=0.12,
        minor=0.022,
        maj_segs=28,
        min_segs=12,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        scale=(1, 1, 1),
        arc=TAU,
        smooth=True,
    ):
        ms = maj_segs
        ns = min_segs
        closed = abs(arc - TAU) < 1e-3
        steps = ms if closed else ms + 1
        verts = []
        tris = []
        for i in range(steps):
            u = i / ms
            th = u * arc
            ct, st = math.cos(th), math.sin(th)
            for j in range(ns):
                v = j / ns
                ph = v * TAU
                cp, sp = math.cos(ph), math.sin(ph)
                r = major + minor * cp
                verts.append((r * ct, minor * sp, r * st))
        seg_count = ms if closed else ms
        for i in range(seg_count):
            inext = (i + 1) % ms if closed else i + 1
            for j in range(ns):
                jn = (j + 1) % ns
                a = i * ns + j
                b = inext * ns + j
                c = inext * ns + jn
                d = i * ns + jn
                tris.append((a, c, b))
                tris.append((a, d, c))
        self.part(mat).add_mesh(verts, tris, smooth=smooth, pos=pos, rot=rot, scale=scale)

    def tube(
        self,
        mat: str,
        points: list[tuple[float, float, float]],
        radii: list[float] | float,
        segs=14,
        smooth=True,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
    ):
        """Sweep a variable-radius circular cross-section along an arbitrary 3D curve."""
        s = segs
        npts = len(points)
        if isinstance(radii, (int, float)):
            rad_list = [float(radii)] * npts
        else:
            rad_list = radii
        verts = []
        tris = []
        for idx, pt in enumerate(points):
            if idx == 0:
                tang = v_norm(v_sub(points[1], points[0]))
            elif idx == npts - 1:
                tang = v_norm(v_sub(points[-1], points[-2]))
            else:
                tang = v_norm(v_sub(points[idx + 1], points[idx - 1]))
            up = (0.0, 1.0, 0.0) if abs(tang[1]) < 0.92 else (1.0, 0.0, 0.0)
            side = v_norm(v_cross(tang, up))
            ortho = v_norm(v_cross(side, tang))
            r = rad_list[idx]
            for si in range(s):
                u = si / s
                ang = u * TAU
                ca, sa = math.cos(ang) * r, math.sin(ang) * r
                p = (
                    pt[0] + side[0] * ca + ortho[0] * sa,
                    pt[1] + side[1] * ca + ortho[1] * sa,
                    pt[2] + side[2] * ca + ortho[2] * sa,
                )
                verts.append(p)
        for idx in range(npts - 1):
            for si in range(s):
                sn = (si + 1) % s
                a = idx * s + si
                b = idx * s + sn
                c = (idx + 1) * s + sn
                d = (idx + 1) * s + si
                tris.append((a, b, c))
                tris.append((a, c, d))
        # end caps
        c0 = len(verts)
        verts.append(points[0])
        for si in range(s):
            tris.append((c0, (si + 1) % s, si))
        c1 = len(verts)
        verts.append(points[-1])
        top = (npts - 1) * s
        for si in range(s):
            tris.append((c1, top + si, top + (si + 1) % s))
        self.part(mat).add_mesh(verts, tris, smooth=smooth, pos=pos, rot=rot)

    def blade_sweep(
        self,
        mat: str,
        stations: list[tuple[float, float, float, float, float]],
        pos=(0, 0, 0),
        rot=(0, 0, 0),
        smooth=False,
    ):
        """Sculpt a true diamond/lenticular cross-section blade along curved stations.
        Each station: (x_center, y_height, z_curve, half_width_x, half_thickness_z)
        """
        verts = []
        tris = []
        ring = 6  # fuller-grooved hex-diamond blade profile
        for xc, y, zc, hw, ht in stations:
            pts = [
                (xc - hw, y, zc),                 # left cutting edge
                (xc - hw * 0.35, y, zc + ht),     # front left ridge
                (xc + hw * 0.35, y, zc + ht),     # front right ridge
                (xc + hw, y, zc),                 # right cutting edge
                (xc + hw * 0.35, y, zc - ht),     # back right ridge
                (xc - hw * 0.35, y, zc - ht),     # back left ridge
            ]
            verts.extend(pts)
        for i in range(len(stations) - 1):
            for s in range(ring):
                sn = (s + 1) % ring
                a, b = i * ring + s, i * ring + sn
                c, d = (i + 1) * ring + sn, (i + 1) * ring + s
                tris.append((a, c, b))
                tris.append((a, d, c))
        # bottom cap
        bc = len(verts)
        st0 = stations[0]
        verts.append((st0[0], st0[1], st0[2]))
        for s in range(ring):
            tris.append((bc, s, (s + 1) % ring))
        # sharp tip
        tc = len(verts)
        stn = stations[-1]
        verts.append((stn[0], stn[1] + 0.025, stn[2]))
        top = (len(stations) - 1) * ring
        for s in range(ring):
            tris.append((tc, top + (s + 1) % ring, top + s))
        self.part(mat).add_mesh(verts, tris, smooth=smooth, pos=pos, rot=rot)

    def gem(
        self,
        mat: str,
        radius=0.05,
        height=0.08,
        facets=8,
        pos=(0, 0, 0),
        rot=(0, 0, 0),
    ):
        """Brilliant-cut multi-faceted gemstone (flat-shaded for razor specular flashes)."""
        s = max(6, facets)
        verts = [(0.0, height * 0.5, 0.0)]  # top table center
        # crown ring
        for i in range(s):
            a = (i / s) * TAU
            verts.append((math.cos(a) * radius * 0.62, height * 0.36, math.sin(a) * radius * 0.62))
        # girdle ring
        for i in range(s):
            a = ((i + 0.5) / s) * TAU
            verts.append((math.cos(a) * radius, height * 0.06, math.sin(a) * radius))
        # pavilion ring
        for i in range(s):
            a = (i / s) * TAU
            verts.append((math.cos(a) * radius * 0.48, -height * 0.3, math.sin(a) * radius * 0.48))
        bot = len(verts)
        verts.append((0.0, -height * 0.55, 0.0))

        tris = []
        r1, r2, r3 = 1, 1 + s, 1 + 2 * s
        for i in range(s):
            ni = (i + 1) % s
            # table
            tris.append((0, r1 + ni, r1 + i))
            # crown -> girdle
            tris.append((r1 + i, r1 + ni, r2 + i))
            tris.append((r1 + ni, r2 + ni, r2 + i))
            # girdle -> pavilion
            tris.append((r2 + i, r2 + ni, r3 + ni))
            tris.append((r2 + i, r3 + ni, r3 + i))
            # pavilion -> culet
            tris.append((r3 + i, r3 + ni, bot))
        self.part(mat).add_mesh(verts, tris, smooth=False, pos=pos, rot=rot)

    def socket_ring(self, pos, rot=(0, 0, 0), r=0.022, glow="glow_tide"):
        """Detail pass: recessed metallic socket bezel with glowing rune core."""
        self.torus("guanin_gold", major=r, minor=r * 0.24, maj_segs=16, min_segs=8, pos=pos, rot=rot)
        self.gem(glow, radius=r * 0.65, height=r * 0.75, facets=6, pos=pos, rot=rot)

    def grip_wraps(self, y_start, y_end, r=0.026, count=7, mat="leather", band_mat="cord"):
        """Detail pass: helical wrapped leather & cord bindings along a handle."""
        for i in range(count):
            t = i / max(1, count - 1)
            y = y_start + (y_end - y_start) * t
            self.torus(
                mat if i % 2 == 0 else band_mat,
                major=r * 1.05,
                minor=r * 0.16,
                maj_segs=16,
                min_segs=8,
                pos=(0, y, 0),
                rot=(0.12 if i % 2 == 0 else -0.12, 0, 0),
            )
