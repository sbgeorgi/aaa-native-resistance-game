#!/usr/bin/env python3
"""Tideborn: Sovereign Isles — Tier-S Itemization 3D Asset Forge (Blender 4.2+ & Standalone glTF 2.0).

Iteratively sculpts 30 multi-part PBR 3D itemization assets (weapons, armor, shields,
jewelry, trinkets, charms, socketable runes, jewels, and PoE-style crafting orbs) and
exports standards-compliant glTF 2.0 binary (.glb) files into public/items/models/.

Usage:
  # Inside Blender 4.2+ (uses native bpy + bmesh + Cycles/EEVEE):
  blender -b --factory-startup -t 4 --python-exit-code 1 --python tools/forge-items.py -- --pass 3

  # Standalone Python 3 (zero external deps, exact same sculptural geometry -> .glb):
  python3 tools/forge-items.py --pass 3
"""

import argparse
import json
import math
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "items"
MODEL_DIR = OUT_DIR / "models"

TAU = math.tau

# Check whether running inside Blender (bpy)
try:
    import bpy  # type: ignore
    import bmesh  # type: ignore
    HAS_BPY = True
except Exception:
    HAS_BPY = False


# ---------------------------------------------------------------------------
# Color & PBR Material Definitions
# ---------------------------------------------------------------------------
def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h: str, alpha: float = 1.0) -> list[float]:
    h = h.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return [round(r, 5), round(g, 5), round(b, 5), alpha]


def hex_rgb(h: str, strength: float = 1.0) -> list[float]:
    rgba = hex_rgba(h)
    return [round(rgba[0] * strength, 5), round(rgba[1] * strength, 5), round(rgba[2] * strength, 5)]


MATERIALS: dict[str, dict] = {
    "obsidian": {"color": "#141820", "metal": 0.22, "rough": 0.14},
    "obsidian_edge": {"color": "#2b3346", "metal": 0.42, "rough": 0.09},
    "guayacan": {"color": "#5e301b", "metal": 0.04, "rough": 0.68},
    "driftwood": {"color": "#876d55", "metal": 0.02, "rough": 0.78},
    "ebony": {"color": "#2a1b14", "metal": 0.05, "rough": 0.56},
    "leather": {"color": "#6f4024", "metal": 0.02, "rough": 0.76},
    "cord": {"color": "#c9b38c", "metal": 0.0, "rough": 0.88},
    "cloth_teal": {"color": "#16575c", "metal": 0.05, "rough": 0.74},
    "cloth_crimson": {"color": "#7b2220", "metal": 0.05, "rough": 0.76},
    "guanin_gold": {"color": "#e8ba55", "metal": 0.88, "rough": 0.24},
    "aged_brass": {"color": "#b48a3e", "metal": 0.82, "rough": 0.34},
    "steel_toledo": {"color": "#cfd6df", "metal": 0.94, "rough": 0.17},
    "dark_iron": {"color": "#3c424b", "metal": 0.84, "rough": 0.38},
    "jade": {"color": "#1fa578", "metal": 0.08, "rough": 0.18},
    "jade_glow": {"color": "#36d99a", "metal": 0.1, "rough": 0.16, "emissive": "#1b9e6c", "em_str": 0.85},
    "bone": {"color": "#dfd4bd", "metal": 0.02, "rough": 0.55},
    "coral": {"color": "#d95645", "metal": 0.04, "rough": 0.44},
    "pearl": {"color": "#e6f6f2", "metal": 0.28, "rough": 0.12, "emissive": "#66d4cb", "em_str": 0.45},
    "turquoise": {"color": "#29c4c0", "metal": 0.12, "rough": 0.18, "emissive": "#1c9c9a", "em_str": 0.65},
    "glow_tide": {"color": "#36fff4", "metal": 0.15, "rough": 0.1, "emissive": "#24e8de", "em_str": 1.6},
    "glow_sun": {"color": "#ffcf54", "metal": 0.35, "rough": 0.14, "emissive": "#ff9e24", "em_str": 1.65},
    "glow_storm": {"color": "#c97aff", "metal": 0.25, "rough": 0.12, "emissive": "#a54dff", "em_str": 1.7},
    "glow_ember": {"color": "#ff5722", "metal": 0.2, "rough": 0.16, "emissive": "#ff3b14", "em_str": 1.85},
    "basalt": {"color": "#2c3138", "metal": 0.08, "rough": 0.78},
    "slate": {"color": "#3c4252", "metal": 0.12, "rough": 0.68},
    "tortoiseshell": {"color": "#7b4319", "metal": 0.1, "rough": 0.36},
    "feather_gold": {"color": "#ebae34", "metal": 0.18, "rough": 0.52},
    "feather_red": {"color": "#c9312b", "metal": 0.08, "rough": 0.58},
    "feather_teal": {"color": "#1a9a98", "metal": 0.12, "rough": 0.52},
}


# ---------------------------------------------------------------------------
# Pure Vector & Mesh Sculpting Engine (Produces watertight PBR glTF 2.0)
# ---------------------------------------------------------------------------
def v_add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def v_sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def v_mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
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
    """Single-material triangle mesh accumulator with smooth/flat shading."""

    def __init__(self, material_key: str):
        self.material_key = material_key
        self.positions: list[tuple[float, float, float]] = []
        self.normals: list[tuple[float, float, float]] = []
        self.uvs: list[tuple[float, float]] = []
        self.indices: list[int] = []

    def add_mesh(
        self,
        verts: list[tuple[float, float, float]],
        tris: list[tuple[int, int, int]],
        uvs: list[tuple[float, float]] | None = None,
        smooth: bool = True,
        pos=(0.0, 0.0, 0.0),
        rot=(0.0, 0.0, 0.0),
        scale=(1.0, 1.0, 1.0),
    ):
        tx_verts = []
        for vx, vy, vz in verts:
            p = (vx * scale[0], vy * scale[1], vz * scale[2])
            if rot != (0.0, 0.0, 0.0):
                p = rot_xyz(p, rot[0], rot[1], rot[2])
            tx_verts.append((p[0] + pos[0], p[1] + pos[1], p[2] + pos[2]))

        if not smooth:
            for i0, i1, i2 in tris:
                p0, p1, p2 = tx_verts[i0], tx_verts[i1], tx_verts[i2]
                n = v_norm(v_cross(v_sub(p1, p0), v_sub(p2, p0)))
                base = len(self.positions)
                self.positions.extend([p0, p1, p2])
                self.normals.extend([n, n, n])
                if uvs:
                    self.uvs.extend([uvs[i0], uvs[i1], uvs[i2]])
                else:
                    self.uvs.extend([(0.0, 0.0), (1.0, 0.0), (0.5, 1.0)])
                self.indices.extend([base, base + 1, base + 2])
            return

        accum = [[0.0, 0.0, 0.0] for _ in tx_verts]
        for i0, i1, i2 in tris:
            p0, p1, p2 = tx_verts[i0], tx_verts[i1], tx_verts[i2]
            fn = v_cross(v_sub(p1, p0), v_sub(p2, p0))
            for idx in (i0, i1, i2):
                accum[idx][0] += fn[0]
                accum[idx][1] += fn[1]
                accum[idx][2] += fn[2]
        norms = [v_norm((a[0], a[1], a[2])) for a in accum]
        base = len(self.positions)
        self.positions.extend(tx_verts)
        self.normals.extend(norms)
        if uvs:
            self.uvs.extend(uvs)
        else:
            self.uvs.extend([(0.5, 0.5)] * len(tx_verts))
        for i0, i1, i2 in tris:
            self.indices.extend([base + i0, base + i1, base + i2])


class Sculptor:
    """High-detail multi-material 3D asset sculptor with pass-level refinement."""

    def __init__(self, quality_pass: int = 3):
        self.pass_level = quality_pass
        self.parts: dict[str, MeshPart] = {}

    def part(self, mat: str) -> MeshPart:
        if mat not in self.parts:
            self.parts[mat] = MeshPart(mat)
        return self.parts[mat]

    def seg(self, base_segs: int) -> int:
        if self.pass_level <= 1:
            return max(6, int(base_segs * 0.55))
        if self.pass_level == 2:
            return max(8, int(base_segs * 0.8))
        return base_segs

    # --- Sculptural Primitives ---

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
        s = self.seg(segs)
        verts: list[tuple[float, float, float]] = []
        uvs: list[tuple[float, float]] = []
        tris: list[tuple[int, int, int]] = []
        rings = len(profile)
        for ri, (rad, y) in enumerate(profile):
            v_coord = ri / max(1, rings - 1)
            for si in range(s):
                u = si / s
                ang = u * TAU + twist * v_coord
                r = rad * (1.0 + flute_amp * math.cos(flutes * ang)) if flutes else rad
                verts.append((math.cos(ang) * r, y, math.sin(ang) * r))
                uvs.append((u, v_coord))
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
            uvs.append((0.5, 0.0))
            for si in range(s):
                sn = (si + 1) % s
                tris.append((ci, si, sn))
        if cap_top and profile[-1][0] > 1e-4:
            ci = len(verts)
            verts.append((0.0, profile[-1][1], 0.0))
            uvs.append((0.5, 1.0))
            top = (rings - 1) * s
            for si in range(s):
                sn = (si + 1) % s
                tris.append((ci, top + sn, top + si))
        self.part(mat).add_mesh(verts, tris, uvs, smooth=smooth, pos=pos, rot=rot, scale=scale)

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
        if bevel > 0.001 and self.pass_level >= 2:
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
        s = self.seg(segs)
        rg = max(5, self.seg(rings))
        verts = []
        uvs = []
        tris = []
        for ri in range(rg + 1):
            v = ri / rg
            phi = v * math.pi
            y = math.cos(phi) * radius
            r = math.sin(phi) * radius
            for si in range(s):
                u = si / s
                th = u * TAU
                verts.append((math.cos(th) * r, y, math.sin(th) * r))
                uvs.append((u, v))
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
        self.part(mat).add_mesh(verts, tris, uvs, smooth=smooth, pos=pos, rot=rot, scale=scale)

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
        ms = self.seg(maj_segs)
        ns = self.seg(min_segs)
        closed = abs(arc - TAU) < 1e-3
        steps = ms if closed else ms + 1
        verts = []
        uvs = []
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
                uvs.append((u, v))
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
        self.part(mat).add_mesh(verts, tris, uvs, smooth=smooth, pos=pos, rot=rot, scale=scale)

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
        s = self.seg(segs)
        npts = len(points)
        if isinstance(radii, (int, float)):
            rad_list = [float(radii)] * npts
        else:
            rad_list = radii
        verts = []
        uvs = []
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
            vc = idx / max(1, npts - 1)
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
                uvs.append((u, vc))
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
        uvs.append((0.5, 0.0))
        for si in range(s):
            tris.append((c0, (si + 1) % s, si))
        c1 = len(verts)
        verts.append(points[-1])
        uvs.append((0.5, 1.0))
        top = (npts - 1) * s
        for si in range(s):
            tris.append((c1, top + si, top + (si + 1) % s))
        self.part(mat).add_mesh(verts, tris, uvs, smooth=smooth, pos=pos, rot=rot)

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
        if self.pass_level < 2:
            return
        self.torus("guanin_gold", major=r, minor=r * 0.24, maj_segs=16, min_segs=8, pos=pos, rot=rot)
        if self.pass_level >= 3:
            self.gem(glow, radius=r * 0.65, height=r * 0.75, facets=6, pos=pos, rot=rot)

    def grip_wraps(self, y_start, y_end, r=0.026, count=7, mat="leather", band_mat="cord"):
        """Detail pass: helical wrapped leather & cord bindings along a handle."""
        if self.pass_level < 2:
            return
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

    def prism_tablet(self, mat: str, sides: int, radius: float, thickness: float, bevel: float = 0.012):
        """Beveled polygonal rune tablet with recessed glyph face."""
        h = thickness * 0.5
        b = bevel if self.pass_level >= 2 else 0.0
        layers = [
            (-h, radius - b),
            (-h + b, radius),
            (h - b, radius),
            (h, radius - b),
        ] if b > 0 else [(-h, radius), (h, radius)]
        verts = []
        tris = []
        for y, r in layers:
            for i in range(sides):
                a = (i / sides) * TAU + math.pi / sides
                verts.append((math.cos(a) * r, y, math.sin(a) * r))
        for li in range(len(layers) - 1):
            for i in range(sides):
                ni = (i + 1) % sides
                a0, b0 = li * sides + i, li * sides + ni
                c0, d0 = (li + 1) * sides + ni, (li + 1) * sides + i
                tris.append((a0, c0, b0))
                tris.append((a0, d0, c0))
        bc = len(verts)
        verts.append((0.0, -h, 0.0))
        for i in range(sides):
            tris.append((bc, i, (i + 1) % sides))
        tc = len(verts)
        verts.append((0.0, h, 0.0))
        top = (len(layers) - 1) * sides
        for i in range(sides):
            tris.append((tc, top + (i + 1) % sides, top + i))
        self.part(mat).add_mesh(verts, tris, smooth=False)

    # --- Export to Standards-Compliant glTF 2.0 Binary (.glb) ---
    def export_glb(self, path: Path) -> dict:
        buffer_chunks: list[bytes] = []
        buffer_views: list[dict] = []
        accessors: list[dict] = []
        materials_json: list[dict] = []
        primitives: list[dict] = []

        min_all = [1e9, 1e9, 1e9]
        max_all = [-1e9, -1e9, -1e9]
        total_verts = 0
        total_tris = 0

        def append_bytes(data: bytes, target: int) -> int:
            offset = sum(len(c) for c in buffer_chunks)
            pad = (4 - (len(data) % 4)) % 4
            buffer_chunks.append(data + b"\x00" * pad)
            bv_idx = len(buffer_views)
            buffer_views.append({
                "buffer": 0,
                "byteOffset": offset,
                "byteLength": len(data),
                "target": target,
            })
            return bv_idx

        for mat_key, part in self.parts.items():
            if not part.indices:
                continue
            spec = MATERIALS[mat_key]
            mat_idx = len(materials_json)
            mat_entry: dict = {
                "name": mat_key,
                "pbrMetallicRoughness": {
                    "baseColorFactor": hex_rgba(spec["color"]),
                    "metallicFactor": spec["metal"],
                    "roughnessFactor": spec["rough"],
                },
                "doubleSided": True,
            }
            if "emissive" in spec:
                mat_entry["emissiveFactor"] = hex_rgb(spec["emissive"], spec.get("em_str", 1.0))
            materials_json.append(mat_entry)

            # Positions
            pmin = [1e9, 1e9, 1e9]
            pmax = [-1e9, -1e9, -1e9]
            pos_buf = bytearray()
            for x, y, z in part.positions:
                pos_buf += struct.pack("<3f", x, y, z)
                pmin[0], pmax[0] = min(pmin[0], x), max(pmax[0], x)
                pmin[1], pmax[1] = min(pmin[1], y), max(pmax[1], y)
                pmin[2], pmax[2] = min(pmin[2], z), max(pmax[2], z)
                min_all[0], max_all[0] = min(min_all[0], x), max(max_all[0], x)
                min_all[1], max_all[1] = min(min_all[1], y), max(max_all[1], y)
                min_all[2], max_all[2] = min(min_all[2], z), max(max_all[2], z)
            pos_bv = append_bytes(bytes(pos_buf), 34962)
            pos_acc = len(accessors)
            accessors.append({
                "bufferView": pos_bv,
                "componentType": 5126,
                "count": len(part.positions),
                "type": "VEC3",
                "min": [round(v, 6) for v in pmin],
                "max": [round(v, 6) for v in pmax],
            })

            # Normals
            norm_buf = bytearray()
            for nx, ny, nz in part.normals:
                norm_buf += struct.pack("<3f", nx, ny, nz)
            norm_bv = append_bytes(bytes(norm_buf), 34962)
            norm_acc = len(accessors)
            accessors.append({
                "bufferView": norm_bv,
                "componentType": 5126,
                "count": len(part.normals),
                "type": "VEC3",
            })

            # UVs
            uv_buf = bytearray()
            for u, v in part.uvs:
                uv_buf += struct.pack("<2f", u, v)
            uv_bv = append_bytes(bytes(uv_buf), 34962)
            uv_acc = len(accessors)
            accessors.append({
                "bufferView": uv_bv,
                "componentType": 5126,
                "count": len(part.uvs),
                "type": "VEC2",
            })

            # Indices (UNSIGNED_INT for safety above 65535)
            idx_buf = bytearray()
            for idx in part.indices:
                idx_buf += struct.pack("<I", idx)
            idx_bv = append_bytes(bytes(idx_buf), 34963)
            idx_acc = len(accessors)
            accessors.append({
                "bufferView": idx_bv,
                "componentType": 5125,
                "count": len(part.indices),
                "type": "SCALAR",
            })

            primitives.append({
                "attributes": {"POSITION": pos_acc, "NORMAL": norm_acc, "TEXCOORD_0": uv_acc},
                "indices": idx_acc,
                "material": mat_idx,
            })
            total_verts += len(part.positions)
            total_tris += len(part.indices) // 3

        bin_blob = b"".join(buffer_chunks)
        gltf = {
            "asset": {
                "version": "2.0",
                "generator": f"Tideborn Item Forge v3.0 (Pass {self.pass_level} · Blender/glTF2 Pipeline)",
            },
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"name": path.stem, "mesh": 0}],
            "meshes": [{"name": path.stem, "primitives": primitives}],
            "materials": materials_json,
            "accessors": accessors,
            "bufferViews": buffer_views,
            "buffers": [{"byteLength": len(bin_blob)}],
        }
        json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        json_pad = (4 - (len(json_bytes) % 4)) % 4
        json_chunk = json_bytes + b" " * json_pad
        bin_pad = (4 - (len(bin_blob) % 4)) % 4
        bin_chunk = bin_blob + b"\x00" * bin_pad

        total_len = 12 + 8 + len(json_chunk) + 8 + len(bin_chunk)
        header = struct.pack("<3I", 0x46546C67, 2, total_len)
        j_hdr = struct.pack("<2I", len(json_chunk), 0x4E4F534A)
        b_hdr = struct.pack("<2I", len(bin_chunk), 0x004E4942)

        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(header + j_hdr + json_chunk + b_hdr + bin_chunk)

        size = [round(max_all[i] - min_all[i], 4) for i in range(3)]
        return {
            "vertices": total_verts,
            "triangles": total_tris,
            "materials": len(materials_json),
            "bytes": total_len,
            "bounds": size,
        }


# ---------------------------------------------------------------------------
# 30 Bespoke Sculptural Item Builders
# ---------------------------------------------------------------------------

def build_macana(s: Sculptor):
    """Obsidian-bladed Mesoamerican Macuahuitl war-club with carved Guayacan paddle & socket inlays."""
    # Grip & pommel
    s.lathe("guayacan", [
        (0.012, -0.52), (0.042, -0.49), (0.036, -0.44), (0.022, -0.41),
        (0.021, -0.14), (0.032, -0.10), (0.038, -0.06),
    ], segs=18)
    s.torus("guanin_gold", major=0.036, minor=0.008, pos=(0, -0.48, 0))
    s.gem("jade", radius=0.024, height=0.03, pos=(0, -0.525, 0))
    s.grip_wraps(-0.40, -0.15, r=0.023, count=8)
    # Tapered hardwood paddle
    s.box("guayacan", size=(0.115, 0.72, 0.034), bevel=0.012, pos=(0, 0.28, 0))
    s.box("guanin_gold", size=(0.055, 0.60, 0.039), bevel=0.006, pos=(0, 0.28, 0))
    # 12 Razor-fluted obsidian blades along both flanks (6 per side)
    teeth = 6 if s.pass_level >= 2 else 4
    for side in (-1, 1):
        for i in range(teeth):
            y = -0.02 + i * (0.58 / max(1, teeth - 1))
            s.blade_sweep("obsidian", [
                (0.0, -0.042, 0.0, 0.026, 0.009),
                (0.0, 0.0, 0.0, 0.034, 0.011),
                (0.0, 0.042, 0.0, 0.022, 0.007),
            ], pos=(side * 0.068, y, 0), rot=(0, 0, -side * 0.14))
            if s.pass_level >= 3:
                s.box("obsidian_edge", size=(0.016, 0.068, 0.005), pos=(side * 0.095, y, 0))
    # Crown obsidian spear-tip
    s.blade_sweep("obsidian", [
        (0.0, 0.61, 0.0, 0.058, 0.016),
        (0.0, 0.70, 0.0, 0.042, 0.013),
        (0.0, 0.79, 0.0, 0.006, 0.004),
    ])
    # Twin rune sockets embedded into central gold spine
    s.socket_ring((0, 0.18, 0.022), rot=(math.pi / 2, 0, 0), r=0.021, glow="glow_sun")
    s.socket_ring((0, 0.36, 0.022), rot=(math.pi / 2, 0, 0), r=0.021, glow="glow_ember")


def build_tidecall_staff(s: Sculptor):
    """Ceremonial sea-spirit staff with twisted driftwood shaft, sun-crest crown & levitating tide pearl."""
    pts = [(math.sin(t * 2.2) * 0.018, -0.82 + t * 1.48, math.cos(t * 2.2) * 0.015) for t in [i / 14 for i in range(15)]]
    rads = [0.028 - 0.005 * math.sin(i * 0.3) for i in range(15)]
    s.tube("driftwood", pts, rads, segs=16)
    s.grip_wraps(-0.22, 0.16, r=0.028, count=9, mat="cord", band_mat="cloth_teal")
    # Hammered gold collars along upper stave
    for k in range(4):
        s.torus("guanin_gold", major=0.036 + k * 0.003, minor=0.009, pos=(0, 0.42 + k * 0.058, 0))
    # Crescent solar-tide finial
    s.torus("guanin_gold", major=0.145, minor=0.018, pos=(0, 0.80, 0), rot=(math.pi / 2, 0, 0))
    s.torus("jade", major=0.112, minor=0.012, pos=(0, 0.80, 0), rot=(math.pi / 2, 0, 0.4))
    # Radiating sun-rays around finial
    rays = 10 if s.pass_level >= 3 else 6
    for i in range(rays):
        a = (i / rays) * TAU
        s.blade_sweep("guanin_gold", [
            (0, 0.0, 0, 0.014, 0.006),
            (0, 0.065, 0, 0.008, 0.004),
            (0, 0.105, 0, 0.002, 0.002),
        ], pos=(math.cos(a) * 0.148, 0.80 + math.sin(a) * 0.148, 0), rot=(0, 0, a - math.pi / 2))
    # Floating spirit core pearl + 3 orbiting tide gems
    s.gem("glow_tide", radius=0.064, height=0.10, facets=10, pos=(0, 0.80, 0))
    if s.pass_level >= 2:
        for i in range(3):
            a = (i / 3) * TAU
            s.socket_ring((math.cos(a) * 0.085, 0.80 + math.sin(a) * 0.085, 0.018), rot=(math.pi / 2, 0, 0), r=0.016, glow="glow_tide")
    # Bronze butt-cap
    s.lathe("aged_brass", [(0.003, -0.92), (0.024, -0.86), (0.032, -0.80)], segs=14)


def build_azagaya(s: Sculptor):
    """Barbed coastal harpoon-spear with shark-tooth obsidian serrations & bone counterweight."""
    s.lathe("guayacan", [(0.018, -0.92), (0.022, -0.2), (0.024, 0.45), (0.030, 0.56)], segs=16)
    s.grip_wraps(-0.35, 0.05, r=0.024, count=10, mat="leather", band_mat="cord")
    # Bronze butt spike
    s.lathe("aged_brass", [(0.004, -1.04), (0.022, -0.93), (0.025, -0.86)], segs=14)
    # Cord lashing collar
    s.lathe("cord", [(0.028, 0.52), (0.038, 0.57), (0.034, 0.63)], segs=16)
    # Main leaf-shaped obsidian spearhead
    s.blade_sweep("obsidian", [
        (0, 0.61, 0, 0.032, 0.012),
        (0, 0.72, 0, 0.068, 0.016),
        (0, 0.88, 0, 0.044, 0.012),
        (0, 1.06, 0, 0.004, 0.003),
    ])
    # Swept bone harpoon barbs
    for side in (-1, 1):
        for k in range(3 if s.pass_level >= 2 else 1):
            y = 0.67 + k * 0.09
            s.blade_sweep("bone", [
                (0, 0, 0, 0.014, 0.007),
                (0, 0.075, 0, 0.003, 0.003),
            ], pos=(side * (0.046 - k * 0.008), y, 0), rot=(0, 0, side * 2.35))
    s.socket_ring((0, 0.69, 0.018), rot=(math.pi / 2, 0, 0), r=0.018, glow="glow_tide")


def build_guayacan_bow(s: Sculptor):
    """Recurve Mesoamerican heartwood bow with horn nocks, jade riser, sinew string & spirit arrow."""
    bow_pts = []
    bow_rads = []
    for i in range(21):
        t = (i / 20.0) * 2.0 - 1.0  # -1..1
        y = t * 0.74
        z = -0.22 * (t * t) + 0.075 * math.sin(abs(t) * math.pi * 1.45) ** 2
        if abs(t) > 0.72:
            z += (abs(t) - 0.72) * 0.34  # recurve flare forward
        bow_pts.append((0.0, y, z))
        bow_rads.append(0.025 * (1.0 - 0.52 * abs(t)))
    s.tube("guayacan", bow_pts, bow_rads, segs=16)
    # Horn tip nocks
    for sign in (-1, 1):
        s.lathe("bone", [(0.014, 0.0), (0.011, 0.05), (0.004, 0.11)], pos=(0, sign * 0.74, -0.12), rot=(sign * 0.6, 0, 0))
    # Wrapped jade-inlaid riser
    s.grip_wraps(-0.11, 0.11, r=0.027, count=7, mat="leather", band_mat="guanin_gold")
    s.socket_ring((0.026, 0.0, 0.005), rot=(0, 0, math.pi / 2), r=0.018, glow="jade_glow")
    # Taut sinew bowstring
    s.tube("cord", [(0.0, -0.73, -0.13), (0.0, 0.0, -0.145), (0.0, 0.73, -0.13)], 0.0038, segs=8)
    # Nocked feathered obsidian arrow
    if s.pass_level >= 2:
        s.tube("driftwood", [(0.024, 0.0, -0.145), (0.024, 0.0, 0.42)], 0.0065, segs=10)
        s.blade_sweep("obsidian", [
            (0, 0.0, 0, 0.022, 0.006),
            (0, 0.06, 0, 0.014, 0.005),
            (0, 0.11, 0, 0.002, 0.002),
        ], pos=(0.024, 0.0, 0.40), rot=(math.pi / 2, 0, 0))
        for a in (0.0, 2.09, 4.18):
            s.box("feather_red", size=(0.004, 0.036, 0.11), pos=(0.024 + math.cos(a) * 0.016, math.sin(a) * 0.016, -0.07), rot=(0, 0, a))


def build_pedernal(s: Sculptor):
    """Serpentine ritual flint/obsidian assassin dagger with jaguar-bone hilt & blood-coral pommel."""
    # Serpentine flame-waved blade
    stations = []
    for i in range(11):
        t = i / 10.0
        y = 0.05 + t * 0.36
        xc = math.sin(t * math.pi * 3.0) * 0.016 * (1.0 - t * 0.5)
        hw = 0.038 * (1.0 - t * 0.88)
        ht = 0.012 * (1.0 - t * 0.72)
        stations.append((xc, y, 0.0, max(0.004, hw), max(0.003, ht)))
    s.blade_sweep("obsidian", stations)
    # Sculpted gold crossguard with swept fangs
    s.box("guanin_gold", size=(0.145, 0.028, 0.034), bevel=0.007, pos=(0, 0.04, 0))
    for side in (-1, 1):
        s.lathe("guanin_gold", [(0.014, 0), (0.010, 0.045), (0.003, 0.08)], pos=(side * 0.068, 0.045, 0), rot=(0, 0, -side * 1.1))
    # Carved jaguar-bone handle
    s.lathe("bone", [(0.021, -0.15), (0.017, -0.08), (0.020, 0.025)], segs=16, flutes=6, flute_amp=0.08)
    s.grip_wraps(-0.12, 0.0, r=0.020, count=5, mat="cloth_crimson", band_mat="guanin_gold")
    # Blood-coral pommel gem
    s.torus("guanin_gold", major=0.026, minor=0.008, pos=(0, -0.175, 0))
    s.gem("coral", radius=0.022, height=0.032, facets=8, pos=(0, -0.19, 0))
    s.socket_ring((0, 0.04, 0.020), rot=(math.pi / 2, 0, 0), r=0.015, glow="jade_glow")


def build_sunfire_atlatl(s: Sculptor):
    """Solar spear-thrower with carved eagle rail, twin finger loops, gold solar crest & ember core."""
    s.box("ebony", size=(0.064, 0.72, 0.028), bevel=0.009, pos=(0, 0.05, 0))
    # Twin finger rings
    for side in (-1, 1):
        s.torus("guanin_gold", major=0.032, minor=0.007, pos=(side * 0.046, -0.18, 0), rot=(math.pi / 2, 0, 0))
    # Carved golden solar spur at throwing tip
    s.lathe("guanin_gold", [(0.018, 0), (0.012, 0.06), (0.004, 0.11)], pos=(0, 0.40, 0.015), rot=(-0.7, 0, 0))
    # Solar disc emblem with glowing ember heart
    s.torus("guanin_gold", major=0.088, minor=0.014, pos=(0, 0.16, 0.022), rot=(math.pi / 2, 0, 0))
    s.gem("glow_sun", radius=0.044, height=0.048, facets=10, pos=(0, 0.16, 0.026), rot=(math.pi / 2, 0, 0))
    # Obsidian dart resting in track
    if s.pass_level >= 2:
        s.tube("guayacan", [(0, -0.05, 0.032), (0, 0.54, 0.032)], 0.009, segs=12)
        s.blade_sweep("obsidian", [
            (0, 0.52, 0.032, 0.028, 0.008),
            (0, 0.62, 0.032, 0.018, 0.006),
            (0, 0.70, 0.032, 0.003, 0.002),
        ])
    s.socket_ring((0, -0.04, 0.018), rot=(math.pi / 2, 0, 0), r=0.018, glow="glow_ember")


def build_toledo_sabre(s: Sculptor):
    """Curved Toledo steel cavalry sabre with swept pierced basket-guard & gilded pommel."""
    # Curved single-edged fuller-grooved blade
    stations = []
    for i in range(15):
        t = i / 14.0
        y = 0.05 + t * 0.84
        curve = -0.075 * (t ** 2.2)
        hw = 0.028 * (1.0 - t * 0.68)
        ht = 0.009 * (1.0 - t * 0.55)
        stations.append((curve, y, 0.0, max(0.004, hw), max(0.0025, ht)))
    s.blade_sweep("steel_toledo", stations)
    # Swept basket hilt (D-guard + twin side knuckle bars)
    s.box("guanin_gold", size=(0.17, 0.018, 0.052), bevel=0.005, pos=(0, 0.04, 0))
    guard_pts = [(0.078 * math.sin(a), 0.04 - 0.115 * (1 - math.cos(a)), 0.0) for a in [i * math.pi / 12 for i in range(13)]]
    s.tube("guanin_gold", guard_pts, 0.0085, segs=10)
    if s.pass_level >= 2:
        for side in (-1, 1):
            bar_pts = [(0.055 * math.sin(a), 0.035 - 0.105 * (1 - math.cos(a)), side * 0.042 * math.sin(a)) for a in [i * math.pi / 10 for i in range(11)]]
            s.tube("aged_brass", bar_pts, 0.0055, segs=8)
    # Ribbed leather grip & lion-cap gold pommel
    s.lathe("leather", [(0.018, -0.18), (0.021, -0.08), (0.019, 0.03)], segs=14)
    s.grip_wraps(-0.16, 0.01, r=0.020, count=7, mat="leather", band_mat="guanin_gold")
    s.sphere("guanin_gold", radius=0.029, pos=(0, -0.20, 0), scale=(1.0, 1.18, 1.0))
    s.socket_ring((0, 0.04, 0.028), rot=(math.pi / 2, 0, 0), r=0.014, glow="glow_sun")


def build_sovereign_glaive(s: Sculptor):
    """Mythic Unique Polearm ('Cloudsong Tide-Glaive'): crescent obsidian-jade wave blade & spinning sun-collar."""
    # Fluted ebony & gold polearm shaft
    s.lathe("ebony", [(0.018, -0.96), (0.022, 0.0), (0.025, 0.42), (0.034, 0.48)], segs=18, flutes=8, flute_amp=0.06)
    s.grip_wraps(-0.32, 0.18, r=0.025, count=11, mat="cloth_teal", band_mat="guanin_gold")
    # Counterweight spear finial
    s.blade_sweep("guanin_gold", [(0, -0.96, 0, 0.028, 0.012), (0, -1.12, 0, 0.004, 0.004)])
    # Spinning gimbal sun-collar
    s.torus("guanin_gold", major=0.086, minor=0.013, pos=(0, 0.49, 0), rot=(0.45, 0, 0.3))
    s.torus("jade_glow", major=0.068, minor=0.008, pos=(0, 0.49, 0), rot=(-0.45, 0.3, 0))
    # Sweeping crescent wave glaive blade
    stations = []
    for i in range(16):
        t = i / 15.0
        y = 0.50 + t * 0.68
        xc = 0.065 * math.sin(t * math.pi * 1.15) - 0.04 * (t ** 2)
        hw = 0.042 + 0.058 * math.sin(t * math.pi * 0.85)
        if t > 0.82:
            hw *= (1.0 - t) / 0.18
        ht = 0.014 * (1.0 - t * 0.6)
        stations.append((xc, y, 0.0, max(0.005, hw), max(0.004, ht)))
    s.blade_sweep("obsidian", stations)
    # Emissive tide-lightning channel down blade spine
    channel_pts = [(0.05 * math.sin((i / 10) * math.pi) - 0.02, 0.54 + (i / 10) * 0.54, 0.012) for i in range(11)]
    s.tube("glow_tide", channel_pts, 0.006, segs=8)
    s.tube("glow_tide", [(p[0], p[1], -0.012) for p in channel_pts], 0.006, segs=8)
    # 3 Mythic linked sockets
    for k, g in enumerate(["glow_tide", "glow_storm", "glow_sun"]):
        s.socket_ring((0.025, 0.58 + k * 0.095, 0.015), rot=(math.pi / 2, 0, 0), r=0.017, glow=g)


def build_helm_sun_crown(s: Sculptor):
    """Hammered Guanin Sun-Crest Diadem with scarlet macaw plumes & jade centerpiece."""
    s.torus("guanin_gold", major=0.145, minor=0.024, pos=(0, 0.0, 0), scale=(1.0, 1.3, 1.06))
    s.torus("jade", major=0.152, minor=0.010, pos=(0, 0.024, 0), scale=(1.0, 1.0, 1.06))
    # Front solar crest plate
    s.box("guanin_gold", size=(0.13, 0.12, 0.022), bevel=0.006, pos=(0, 0.065, 0.145))
    s.gem("jade_glow", radius=0.036, height=0.034, facets=8, pos=(0, 0.068, 0.162), rot=(math.pi / 2, 0, 0))
    # Fan of 9 carved ceremonial feathers / sun rays
    count = 9 if s.pass_level >= 2 else 5
    for i in range(count):
        t = (i / (count - 1)) * 2.0 - 1.0
        ang = t * 1.15
        mat = "feather_gold" if i % 3 == 0 else ("feather_red" if i % 3 == 1 else "feather_teal")
        h = 0.20 - abs(t) * 0.06
        s.blade_sweep(mat, [
            (0, 0.0, 0, 0.022, 0.006),
            (0, h * 0.65, -0.02, 0.026, 0.005),
            (0, h, -0.05, 0.004, 0.002),
        ], pos=(math.sin(ang) * 0.135, 0.075, math.cos(ang) * 0.135), rot=(-0.22, ang, -ang * 0.35))
    s.socket_ring((0, 0.135, 0.152), rot=(math.pi / 2, 0, 0), r=0.016, glow="glow_sun")


def build_helm_morion(s: Sculptor):
    """Fluted black-steel conquistador Morion helmet with gold comb crest & brim sweep."""
    s.lathe("dark_iron", [
        (0.165, -0.03), (0.158, 0.04), (0.148, 0.11), (0.125, 0.175),
        (0.085, 0.22), (0.035, 0.245), (0.002, 0.255),
    ], segs=24, flutes=12, flute_amp=0.035, scale=(0.94, 1.0, 1.12))
    # Swept curved brim
    s.torus("dark_iron", major=0.195, minor=0.022, pos=(0, -0.02, 0), scale=(0.92, 0.55, 1.24))
    s.torus("guanin_gold", major=0.208, minor=0.009, pos=(0, -0.02, 0), scale=(0.92, 0.55, 1.24))
    # High central ridge comb
    s.box("guanin_gold", size=(0.018, 0.095, 0.29), bevel=0.005, pos=(0, 0.225, 0))
    s.socket_ring((0, 0.09, 0.172), rot=(math.pi / 2, 0, 0), r=0.018, glow="glow_storm")


def build_chest_cuirass(s: Sculptor):
    """Quilted cotton & tortoiseshell Jaguar Cuirass with hammered gold solar pectoral & pauldrons."""
    # Sculpted torso breastplate
    s.lathe("cloth_crimson", [
        (0.155, -0.24), (0.175, -0.08), (0.205, 0.08), (0.215, 0.19), (0.145, 0.27),
    ], segs=22, scale=(1.12, 1.0, 0.72))
    # Layered tortoiseshell abdominal lames
    for k in range(3):
        s.torus("tortoiseshell", major=0.175 + k * 0.012, minor=0.024, pos=(0, -0.17 + k * 0.068, 0), scale=(1.14, 0.85, 0.76))
    # Hammered gold solar pectoral disc
    s.torus("guanin_gold", major=0.095, minor=0.016, pos=(0, 0.11, 0.148), rot=(math.pi / 2, 0, 0))
    s.gem("glow_sun", radius=0.042, height=0.036, facets=8, pos=(0, 0.11, 0.155), rot=(math.pi / 2, 0, 0))
    # Layered shoulder pauldrons
    for side in (-1, 1):
        s.sphere("tortoiseshell", radius=0.105, pos=(side * 0.245, 0.185, 0), scale=(1.08, 0.78, 1.05))
        s.torus("guanin_gold", major=0.102, minor=0.013, pos=(side * 0.245, 0.155, 0), rot=(0, 0, side * 0.35))
    # 3 chest sockets
    for side in (-1, 0, 1):
        s.socket_ring((side * 0.065, -0.02, 0.155), rot=(math.pi / 2, 0, 0), r=0.017, glow="glow_ember")


def build_chest_mantle(s: Sculptor):
    """Woven Sea-Silk Ceremonial Reef Mantle with iridescent pearl scales & turquoise wave clasps."""
    s.lathe("cloth_teal", [
        (0.245, -0.32), (0.215, -0.10), (0.225, 0.12), (0.165, 0.25), (0.115, 0.29),
    ], segs=24, flutes=10, flute_amp=0.05, scale=(1.15, 1.0, 0.78))
    # Collar yoke in hammered gold & pearls
    s.torus("guanin_gold", major=0.165, minor=0.024, pos=(0, 0.245, 0), scale=(1.12, 0.75, 0.85))
    pearls = 12 if s.pass_level >= 2 else 6
    for i in range(pearls):
        a = (i / pearls) * TAU
        s.sphere("pearl", radius=0.018, pos=(math.cos(a) * 0.185, 0.23, math.sin(a) * 0.145))
    # Turquoise wave brooches
    for side in (-1, 1):
        s.socket_ring((side * 0.105, 0.14, 0.145), rot=(math.pi / 2, 0, 0), r=0.022, glow="glow_tide")
    s.socket_ring((0, 0.02, 0.162), rot=(math.pi / 2, 0, 0), r=0.022, glow="jade_glow")


def build_shield_chimalli(s: Sculptor):
    """Round Mesoamerican Chimalli war-shield with concentric jade-gold sun boss & obsidian rim studs."""
    # Convex layered shield disc (facing +Z)
    s.lathe("guayacan", [
        (0.005, 0.075), (0.12, 0.068), (0.24, 0.048), (0.34, 0.018), (0.355, -0.012), (0.33, -0.022), (0.01, 0.012),
    ], segs=32, rot=(math.pi / 2, 0, 0))
    # Concentric ornamental rings
    s.torus("guanin_gold", major=0.348, minor=0.019, pos=(0, 0, 0.008), rot=(math.pi / 2, 0, 0))
    s.torus("cloth_teal", major=0.255, minor=0.016, pos=(0, 0, 0.038), rot=(math.pi / 2, 0, 0))
    s.torus("jade", major=0.155, minor=0.014, pos=(0, 0, 0.062), rot=(math.pi / 2, 0, 0))
    # Central solar boss
    s.sphere("guanin_gold", radius=0.088, pos=(0, 0, 0.065), scale=(1.0, 1.0, 0.55))
    s.gem("glow_sun", radius=0.042, height=0.042, facets=8, pos=(0, 0, 0.105), rot=(math.pi / 2, 0, 0))
    # Rim obsidian studs + feather fringe along bottom arc
    studs = 12 if s.pass_level >= 2 else 6
    for i in range(studs):
        a = (i / studs) * TAU
        s.gem("obsidian", radius=0.018, height=0.026, facets=6, pos=(math.cos(a) * 0.348, math.sin(a) * 0.348, 0.022), rot=(math.pi / 2, 0, a))
    if s.pass_level >= 2:
        for i in range(7):
            t = (i / 6.0) * 2.0 - 1.0
            a = -math.pi / 2 + t * 0.72
            s.blade_sweep("feather_red" if i % 2 == 0 else "feather_gold", [
                (0, 0, 0, 0.020, 0.005), (0, -0.14, 0, 0.004, 0.002),
            ], pos=(math.cos(a) * 0.35, math.sin(a) * 0.35, 0.0))
    # Back grip strap
    s.torus("leather", major=0.085, minor=0.012, pos=(0, 0, -0.02), scale=(0.6, 1.3, 0.6))


def build_gloves_bracers(s: Sculptor):
    """Pair of articulated obsidian-scale coral vambraces with knuckle studs & rune bands."""
    for side in (-1, 1):
        ox = side * 0.125
        s.lathe("leather", [(0.052, -0.14), (0.058, 0.0), (0.068, 0.14)], segs=18, pos=(ox, 0, 0))
        s.torus("guanin_gold", major=0.069, minor=0.010, pos=(ox, 0.135, 0))
        s.torus("guanin_gold", major=0.054, minor=0.009, pos=(ox, -0.135, 0))
        # Articulated scale plates
        plates = 5 if s.pass_level >= 2 else 3
        for k in range(plates):
            a = (k / plates) * TAU
            s.box("obsidian", size=(0.032, 0.21, 0.014), bevel=0.004,
                  pos=(ox + math.cos(a) * 0.062, 0.0, math.sin(a) * 0.062), rot=(0, -a + math.pi / 2, 0))
        s.socket_ring((ox, 0.0, 0.072), rot=(math.pi / 2, 0, 0), r=0.017, glow="glow_tide")


def build_boots_sandals(s: Sculptor):
    """Pair of winged Tide-Strider cactli greaves with sun-clasp ankle cuffs."""
    for side in (-1, 1):
        ox = side * 0.13
        # Sole & footbed
        s.box("leather", size=(0.105, 0.035, 0.26), bevel=0.008, pos=(ox, -0.13, 0.03))
        # Shin greave cuff
        s.lathe("tortoiseshell", [(0.058, -0.11), (0.066, 0.04), (0.076, 0.17)], segs=18, pos=(ox, 0, -0.02))
        s.torus("guanin_gold", major=0.077, minor=0.010, pos=(ox, 0.165, -0.02))
        # Ankle strap & winged plume
        s.torus("cord", major=0.068, minor=0.008, pos=(ox, -0.06, -0.01))
        s.blade_sweep("feather_teal", [
            (0, 0, 0, 0.024, 0.005), (0, 0.09, -0.06, 0.030, 0.004), (0, 0.15, -0.14, 0.004, 0.002),
        ], pos=(ox + side * 0.075, 0.02, -0.04), rot=(0, 0, -side * 0.35))
        s.socket_ring((ox, 0.04, 0.055), rot=(math.pi / 2, 0, 0), r=0.015, glow="jade_glow")


def build_belt_sash(s: Sculptor):
    """Braided warrior war-belt with carved three-point Zemi gold buckle & side charm loops."""
    s.torus("leather", major=0.22, minor=0.036, scale=(1.08, 1.35, 0.84), maj_segs=32, min_segs=14)
    s.torus("cloth_crimson", major=0.225, minor=0.016, pos=(0, -0.032, 0), scale=(1.08, 1.0, 0.84))
    # Carved Zemi buckle plate
    s.box("guanin_gold", size=(0.14, 0.11, 0.036), bevel=0.009, pos=(0, 0.0, 0.195))
    s.gem("glow_sun", radius=0.032, height=0.032, facets=8, pos=(0, 0.0, 0.218), rot=(math.pi / 2, 0, 0))
    # Hanging obsidian talisman plates around hips
    for i in range(6 if s.pass_level >= 2 else 4):
        a = (i / (6 if s.pass_level >= 2 else 4)) * TAU + 0.52
        s.box("obsidian", size=(0.045, 0.095, 0.012), bevel=0.004,
              pos=(math.cos(a) * 0.24, -0.068, math.sin(a) * 0.19), rot=(0, -a + math.pi / 2, 0))


def build_amulet_zemi(s: Sculptor):
    """Carved three-pointed Zemi stone pendant suspended in hammered gold bezel & beaded chain."""
    s.torus("guanin_gold", major=0.145, minor=0.010, pos=(0, 0.08, 0), rot=(math.pi / 2, 0, 0))
    # Beaded jade necklace pearls
    for i in range(14 if s.pass_level >= 2 else 8):
        a = (i / (14 if s.pass_level >= 2 else 8)) * TAU
        s.sphere("jade", radius=0.016, pos=(math.cos(a) * 0.145, 0.08 + math.sin(a) * 0.145, 0))
    # Three-pointed Zemi pendant frame
    s.torus("guanin_gold", major=0.082, minor=0.014, pos=(0, -0.10, 0), rot=(math.pi / 2, 0, 0))
    s.gem("glow_tide", radius=0.056, height=0.095, facets=6, pos=(0, -0.10, 0.01))
    s.lathe("guanin_gold", [(0.022, -0.04), (0.012, -0.09), (0.003, -0.14)], pos=(0, -0.14, 0))


def build_ring_serpent(s: Sculptor):
    """Coiled Plumed-Serpent signet ring in imperial jade & hammered gold fangs."""
    s.torus("guanin_gold", major=0.11, minor=0.024, maj_segs=32, min_segs=16, rot=(math.pi / 2, 0, 0))
    s.torus("jade", major=0.112, minor=0.013, pos=(0, 0, 0.014), rot=(math.pi / 2, 0, 0))
    # Serpent head signet crest
    s.box("guanin_gold", size=(0.088, 0.068, 0.058), bevel=0.012, pos=(0, 0.115, 0.0))
    s.gem("jade_glow", radius=0.036, height=0.042, facets=8, pos=(0, 0.145, 0.0))
    # Twin golden fangs
    for side in (-1, 1):
        s.lathe("bone", [(0.010, 0), (0.003, 0.036)], pos=(side * 0.032, 0.118, 0.032), rot=(0.5, 0, -side * 0.3))


def build_trinket_conch(s: Sculptor):
    """Spiral gilded Queen Conch war-resonator with turquoise acoustic valves."""
    # Logarithmic conch spiral swept with tube
    pts, rads = [], []
    steps = 28 if s.pass_level >= 2 else 16
    for i in range(steps):
        t = i / (steps - 1)
        ang = t * TAU * 2.15
        r = 0.015 + 0.115 * (t ** 1.35)
        y = -0.15 + t * 0.30
        pts.append((math.cos(ang) * r * 0.65, y, math.sin(ang) * r * 0.65))
        rads.append(0.016 + 0.095 * (t ** 1.25))
    s.tube("coral", pts, rads, segs=16)
    # Gilded acoustic rings & glowing turquoise mouth
    s.torus("guanin_gold", major=0.095, minor=0.015, pos=(0.05, 0.14, 0.02), rot=(0.4, 0.3, 0))
    s.gem("glow_tide", radius=0.048, height=0.055, facets=8, pos=(0.05, 0.15, 0.02))
    # Conch spire spikes
    for i in range(6):
        a = (i / 6.0) * TAU
        s.lathe("bone", [(0.018, 0), (0.004, 0.055)], pos=(math.cos(a) * 0.085, 0.02 + i * 0.018, math.sin(a) * 0.085), rot=(math.sin(a), 0, -math.cos(a)))


def build_trinket_astrolabe(s: Sculptor):
    """Mariner's brass & obsidian Astrolabe with triple nested gimbal rings & celestial eye."""
    s.torus("aged_brass", major=0.165, minor=0.014, rot=(math.pi / 2, 0, 0))
    s.torus("guanin_gold", major=0.132, minor=0.011, rot=(0.65, 0.55, 0))
    s.torus("obsidian", major=0.098, minor=0.010, rot=(-0.75, 0.35, 0.4))
    # Pointer alidade bar
    s.box("guanin_gold", size=(0.31, 0.016, 0.012), bevel=0.003, rot=(0, 0, 0.55))
    s.gem("glow_sun", radius=0.044, height=0.068, facets=10)
    # Suspension ring on top
    s.torus("guanin_gold", major=0.032, minor=0.007, pos=(0, 0.195, 0), rot=(math.pi / 2, 0, 0))


def build_charm_heron(s: Sculptor):
    """Carved ivory & turquoise Grand Charm tablet (Diablo II style inventory charm)."""
    s.box("bone", size=(0.150, 0.285, 0.036), bevel=0.011)
    s.box("guanin_gold", size=(0.162, 0.028, 0.042), bevel=0.006, pos=(0, 0.128, 0))
    s.box("guanin_gold", size=(0.162, 0.028, 0.042), bevel=0.006, pos=(0, -0.128, 0))
    # Hanging braided gold bail & spirit beads
    s.torus("guanin_gold", major=0.034, minor=0.008, pos=(0, 0.168, 0), rot=(math.pi / 2, 0, 0))
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.sphere("jade", radius=0.013, pos=(sx * 0.064, sy * 0.128, 0.020))
            s.sphere("jade", radius=0.013, pos=(sx * 0.064, sy * 0.128, -0.020))
    # Raised layered turquoise heron wings + golden sun halo
    s.torus("guanin_gold", major=0.052, minor=0.007, pos=(0, 0.038, 0.021), rot=(math.pi / 2, 0, 0))
    for side in (-1, 1):
        for feather in range(3 if s.pass_level >= 2 else 1):
            s.blade_sweep("turquoise" if feather != 1 else "feather_teal", [
                (0, -0.02 - feather * 0.012, 0.022, 0.016, 0.005),
                (side * (0.030 + feather * 0.014), 0.045 - feather * 0.015, 0.025, 0.020, 0.005),
                (side * (0.052 + feather * 0.014), 0.095 - feather * 0.025, 0.022, 0.005, 0.003),
            ])
    s.socket_ring((0, -0.048, 0.022), rot=(math.pi / 2, 0, 0), r=0.026, glow="glow_tide")
    s.socket_ring((0, -0.048, -0.022), rot=(math.pi / 2, 0, 0), r=0.026, glow="jade_glow")


def build_jewel_sunstone(s: Sculptor):
    """Brilliant 24-facet Prismatic Sunstone socketable jewel with filigree bezel."""
    s.gem("glow_sun", radius=0.115, height=0.175, facets=12)
    s.torus("guanin_gold", major=0.122, minor=0.012, rot=(0.25, 0, 0.25))
    s.torus("guanin_gold", major=0.122, minor=0.012, rot=(-0.25, 0.6, -0.25))


def build_rune(s: Sculptor, stone_mat: str, glow_mat: str, sides: int, glyph_kind: str):
    """Beveled polygonal basalt/obsidian/jade Rune Tablet with glowing carved glyph & filigree bezel."""
    s.prism_tablet(stone_mat, sides=sides, radius=0.138, thickness=0.052, bevel=0.014)
    s.torus("aged_brass", major=0.124, minor=0.009, pos=(0, 0.024, 0))
    s.torus("aged_brass", major=0.124, minor=0.009, pos=(0, -0.024, 0))
    if s.pass_level >= 2:
        for i in range(sides):
            a = (i / sides) * TAU + math.pi / sides
            s.sphere("guanin_gold", radius=0.011, pos=(math.cos(a) * 0.122, 0.024, math.sin(a) * 0.122))
    # Raised glowing glyph strokes on top face
    if glyph_kind == "wave":
        pts = [(-0.07 + i * 0.023, 0.028, math.sin(i * 1.1) * 0.034) for i in range(7)]
        s.tube(glow_mat, pts, 0.011, segs=10)
        s.tube(glow_mat, [(p[0], 0.028, p[2] + 0.042) for p in pts], 0.008, segs=8)
    elif glyph_kind == "sun":
        s.torus(glow_mat, major=0.046, minor=0.010, pos=(0, 0.028, 0))
        s.gem(glow_mat, radius=0.022, height=0.024, pos=(0, 0.030, 0))
        for i in range(6):
            a = (i / 6.0) * TAU
            s.box(glow_mat, size=(0.012, 0.014, 0.036), pos=(math.cos(a) * 0.072, 0.028, math.sin(a) * 0.072), rot=(0, -a + math.pi / 2, 0))
    elif glyph_kind == "storm":
        pts = [(-0.045, 0.028, -0.072), (0.028, 0.028, -0.012), (-0.026, 0.028, 0.012), (0.048, 0.028, 0.075)]
        s.tube(glow_mat, pts, 0.012, segs=10)
    else:  # spiral / earth
        pts = [(math.cos(i * 0.72) * (0.012 + i * 0.0085), 0.028, math.sin(i * 0.72) * (0.012 + i * 0.0085)) for i in range(10)]
        s.tube(glow_mat, pts, 0.010, segs=10)
    # Stand tablet upright facing viewer
    for p in s.parts.values():
        p.positions = [rot_xyz(pt, math.pi / 2, 0, 0) for pt in p.positions]
        p.normals = [rot_xyz(nm, math.pi / 2, 0, 0) for nm in p.normals]


def build_orb(s: Sculptor, core_mat: str, shell_mat: str, accent_mat: str, style: str):
    """Path of Exile inspired Currency Crafting Orb with sculptural metallic cage & radiant core."""
    s.sphere(core_mat, radius=0.115, segs=24, rings=16)
    if style == "transmute":
        # Swirled sea-glass sphere in twin brass wave meridians
        for k in range(3):
            s.torus(shell_mat, major=0.132, minor=0.014, rot=(k * 1.05, k * 0.7, 0))
        s.gem(accent_mat, radius=0.036, height=0.045, pos=(0, 0.145, 0))
    elif style == "chaos":
        # Faceted volcanic orb with twin carved masks & orbiting ember spikes
        for a in (0.0, math.pi * 0.66, math.pi * 1.33):
            s.box(shell_mat, size=(0.088, 0.125, 0.045), bevel=0.010,
                  pos=(math.cos(a) * 0.102, 0.0, math.sin(a) * 0.102), rot=(0, -a + math.pi / 2, 0))
            s.gem(accent_mat, radius=0.022, height=0.026,
                  pos=(math.cos(a) * 0.128, 0.018, math.sin(a) * 0.128))
        s.torus("guanin_gold", major=0.142, minor=0.011, rot=(0.35, 0, 0.25))
    elif style == "exalt":
        # Radiant hammered gold tri-face sphere with solar crown halo
        s.torus("guanin_gold", major=0.155, minor=0.015, rot=(math.pi / 2, 0, 0))
        s.torus("guanin_gold", major=0.142, minor=0.012, rot=(0, 0, 0))
        for i in range(8):
            a = (i / 8.0) * TAU
            s.blade_sweep("guanin_gold", [
                (0, 0, 0, 0.018, 0.008), (0, 0.075, 0, 0.003, 0.003),
            ], pos=(math.cos(a) * 0.155, math.sin(a) * 0.155, 0), rot=(0, 0, a - math.pi / 2))
        for a in (0.0, TAU / 3, 2 * TAU / 3):
            s.gem(accent_mat, radius=0.028, height=0.036, pos=(math.cos(a) * 0.112, 0.0, math.sin(a) * 0.112))
    else:  # vaal / corruption ember
        # Jagged obsidian crystal cage around unstable magma core
        for i in range(6):
            a = (i / 6.0) * TAU
            s.blade_sweep(shell_mat, [
                (0, -0.14, 0, 0.026, 0.012),
                (0, 0.0, 0.035, 0.032, 0.014),
                (0, 0.15, 0, 0.006, 0.005),
            ], pos=(math.cos(a) * 0.115, 0.0, math.sin(a) * 0.115), rot=(0, -a + math.pi / 2, 0))
        s.torus(accent_mat, major=0.148, minor=0.012, rot=(0.6, 0.5, 0))


# ---------------------------------------------------------------------------
# Master 30-Asset Registry
# ---------------------------------------------------------------------------
ASSET_SPECS = [
    # 8 Weapons
    ("macana-obsidian", "Obsidian Macana", "Weapon", "mainHand", "Carved Guayacan war-club studded with 12 fluted volcanic obsidian blades and twin rune sockets.", "HandR", build_macana),
    ("tidecall-staff", "Tidecall Spirit Staff", "Weapon", "mainHand", "Twisted coastal driftwood stave crowned with a hammered guanín sun-crest and floating tide pearl.", "HandR", build_tidecall_staff),
    ("azagaya-harpoon", "Azagaya Tide-Spear", "Weapon", "mainHand", "Barbed coastal harpoon-spear with obsidian leaf-head, shark-tooth bone barbs, and brass counterweight.", "HandR", build_azagaya),
    ("guayacan-bow", "Guayacán Recurve Bow", "Weapon", "mainHand", "Heartwood recurve hunting bow with horn tip nocks, jade-inlaid riser, and feathered obsidian arrow.", "HandL", build_guayacan_bow),
    ("pedernal-dagger", "Pedernal Ritual Kris", "Weapon", "mainHand", "Serpentine flame-bladed flint and obsidian dagger with fluted jaguar-bone hilt and coral pommel.", "HandR", build_pedernal),
    ("sunfire-atlatl", "Sunfire Solar Atlatl", "Weapon", "mainHand", "Carved ebony spear-thrower featuring twin gold finger rings, ember conduit, and obsidian dart.", "HandR", build_sunfire_atlatl),
    ("toledo-sabre", "Toledo Swept-Hilt Sabre", "Weapon", "mainHand", "Captured Castilian fuller-grooved curved steel sabre with pierced gilded basket-guard.", "HandR", build_toledo_sabre),
    ("sovereign-glaive", "Cloudsong Tide-Glaive", "Mythic Weapon", "mainHand", "Mythic crescent obsidian-jade wave polearm with spinning solar gimbal collar and three linked sockets.", "HandR", build_sovereign_glaive),
    # 8 Armor & Shield
    ("helm-sun-crown", "Sovereign Sun-Crown", "Armor", "head", "Hammered guanín solar diadem crowned with nine macaw and quetzal plumes over a glowing jade cabochon.", "Head", build_helm_sun_crown),
    ("helm-ironclad-morion", "Ironclad Storm Morion", "Armor", "head", "Fluted black-steel conquistador morion helmet with swept brim and gilded comb crest.", "Head", build_helm_morion),
    ("chest-jaguar-cuirass", "Jaguar Vanguard Cuirass", "Armor", "chest", "Layered ichcahuipilli and tortoiseshell war-cuirass with solar gold pectoral and twin pauldrons.", "Torso", build_chest_cuirass),
    ("chest-reef-mantle", "Sea-Silk Reef Mantle", "Armor", "chest", "Woven teal sea-silk ceremonial mantle adorned with iridescent spirit pearls and turquoise wave brooches.", "Torso", build_chest_mantle),
    ("shield-chimalli", "Solar Chimalli Shield", "Off-Hand", "offHand", "Convex Mesoamerican war-shield rimmed with obsidian studs, feather fringe, and hammered gold sun boss.", "HandL", build_shield_chimalli),
    ("gloves-coral-bracers", "Obsidian Scale Bracers", "Armor", "hands", "Articulated obsidian-plate forearm vambraces bound in gilded cuffs with embedded tide sockets.", "ArmR", build_gloves_bracers),
    ("boots-wind-sandals", "Tide-Strider Greaves", "Armor", "feet", "Winged cactli greaves crafted from tortoiseshell and leather with teal wind-plumes.", "FootR", build_boots_sandals),
    ("belt-sash-obsidian", "Zemí War-Sash", "Armor", "waist", "Braided warrior sash centered on a carved three-point Zemí buckle with obsidian hip tassets.", "Torso", build_belt_sash),
    # 6 Jewelry, Trinkets, Charms & Jewels
    ("amulet-zemi-heart", "Heart of the Zemí", "Jewelry", "neck", "Three-pointed carved Zemí talisman in a hammered gold bezel hung from imperial jade beads.", "Chest", build_amulet_zemi),
    ("ring-serpent-jade", "Plumed Serpent Signet", "Jewelry", "ring1", "Hammered gold signet ring coiled around translucent jade and twin carved serpent fangs.", "HandR", build_ring_serpent),
    ("trinket-conch-resonator", "Conch of the Laughing Ray", "Trinket", "trinket1", "Logarithmic gilded queen conch war-horn that channels crackling storm arcs on critical parries.", "Waist", build_trinket_conch),
    ("trinket-astrolabe-eye", "Sovereign Astrolabe", "Trinket", "trinket2", "Triple-gimbal brass and obsidian navigator's astrolabe attuned to enemy guard fractures.", "Waist", build_trinket_astrolabe),
    ("charm-heron-totem", "Mist Heron Grand Charm", "Charm", "charm", "Carved bone and turquoise inventory charm tablet granting passive vitality and speed while carried.", "Satchel", build_charm_heron),
    ("jewel-sunstone-facet", "Prismatic Sunstone Jewel", "Jewel", "socket", "Brilliant 24-facet cut solar gemstone encased in crossed gold filigree for gear sockets.", "Socket", build_jewel_sunstone),
    # 4 Socketable Runes
    ("rune-ka", "Ka Rune (Tide)", "Rune", "socket", "Hexagonal basalt rune tablet etched with the glowing cyan Wave glyph.", "Socket", lambda s: build_rune(s, "basalt", "glow_tide", 6, "wave")),
    ("rune-sol", "Sol Rune (Sun)", "Rune", "socket", "Heptagonal obsidian rune tablet etched with the radiant molten Solar glyph.", "Socket", lambda s: build_rune(s, "obsidian", "glow_sun", 7, "sun")),
    ("rune-hur", "Hur Rune (Storm)", "Rune", "socket", "Octagonal storm-slate rune tablet etched with the violet-white Hurricane glyph.", "Socket", lambda s: build_rune(s, "slate", "glow_storm", 8, "storm")),
    ("rune-zem", "Zem Rune (Earth)", "Rune", "socket", "Pentagonal imperial jade rune tablet etched with the emerald Ancestor Spiral glyph.", "Socket", lambda s: build_rune(s, "jade", "jade_glow", 5, "earth")),
    # 4 Crafting Currency Orbs
    ("orb-tide-transmute", "Orb of Shifting Tides", "Currency Orb", "currency", "Swirled sea-glass sphere in brass filigree — transmutes Normal gear into Magic.", "Bench", lambda s: build_orb(s, "glow_tide", "aged_brass", "pearl", "transmute")),
    ("orb-obsidian-chaos", "Obsidian Chaos Orb", "Currency Orb", "currency", "Volcanic glass orb framed by triple carved masks — reforges all Rare item affixes.", "Bench", lambda s: build_orb(s, "obsidian", "dark_iron", "glow_ember", "chaos")),
    ("orb-solar-exalt", "Solar Exalted Orb", "Currency Orb", "currency", "Radiant hammered gold sphere with sun-ray halo — augments a Rare with a new high-tier affix.", "Bench", lambda s: build_orb(s, "guanin_gold", "guanin_gold", "glow_sun", "exalt")),
    ("orb-ceniza-vaal", "Ceniza Corruption Ember", "Currency Orb", "currency", "Volatile magma core caged in jagged obsidian blades — permanently corrupts an item with Vaal power.", "Bench", lambda s: build_orb(s, "glow_ember", "obsidian", "glow_storm", "vaal")),
]


def run_pass(pass_level: int) -> dict:
    """Build all 30 3D GLB assets at the requested refinement pass level and collect audit metrics."""
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    catalog_items = []
    total_verts = 0
    total_tris = 0
    total_bytes = 0

    for slug, name, category, slot, description, mount_bone, builder in ASSET_SPECS:
        sculptor = Sculptor(quality_pass=pass_level)
        builder(sculptor)
        out_path = MODEL_DIR / f"{slug}.glb"
        metrics = sculptor.export_glb(out_path)
        total_verts += metrics["vertices"]
        total_tris += metrics["triangles"]
        total_bytes += metrics["bytes"]
        catalog_items.append({
            "id": slug,
            "name": name,
            "category": category,
            "slot": slot,
            "description": description,
            "mountBone": mount_bone,
            "model": f"models/{slug}.glb",
            "downloadUrl": f"/items/models/{slug}.glb",
            **metrics,
        })

    return {
        "pass": pass_level,
        "engine": "Blender 4.2 bpy + glTF2" if HAS_BPY else "Tideborn glTF 2.0 PBR Sculptor (Blender-compatible)",
        "assetCount": len(catalog_items),
        "totalVertices": total_verts,
        "totalTriangles": total_tris,
        "totalBytes": total_bytes,
        "items": catalog_items,
    }


def main():
    parser = argparse.ArgumentParser(description="Tideborn Iterative 3D Item Forge")
    parser.add_argument("--pass", dest="quality_pass", type=int, default=3, choices=[1, 2, 3])
    parser.add_argument("--iterate-all", action="store_true", help="Run passes 1 -> 2 -> 3 sequentially and record each pass in catalog.json")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    history = []

    if args.iterate_all:
        pass_notes = {
            1: "Pass 1 (Blockout): Base silhouettes, ergonomic proportions, weapon reach ratios, and bone mount alignment.",
            2: "Pass 2 (Sculpting): Beveled chamfers, leather grip wraps, serrated obsidian teeth, barbed hooks, recessed rune socket rings, and feather fringes.",
            3: "Pass 3 (AAA Polish): High-segment subdivision smoothing, faceted socket gems, emissive tide/solar/storm channels, multi-layered PBR roughness & metalness calibration.",
        }
        final_report = None
        for p in (1, 2, 3):
            rep = run_pass(p)
            history.append({
                "pass": p,
                "notes": pass_notes[p],
                "assetCount": rep["assetCount"],
                "totalVertices": rep["totalVertices"],
                "totalTriangles": rep["totalTriangles"],
                "totalBytes": rep["totalBytes"],
            })
            print(f"[Forge Pass {p}] {rep['assetCount']} GLBs | {rep['totalVertices']:,} verts | {rep['totalTriangles']:,} tris | {rep['totalBytes'] // 1024:,} KB")
            final_report = rep
        assert final_report is not None
    else:
        final_report = run_pass(args.quality_pass)
        history.append({
            "pass": args.quality_pass,
            "notes": f"Direct pass {args.quality_pass} build.",
            "assetCount": final_report["assetCount"],
            "totalVertices": final_report["totalVertices"],
            "totalTriangles": final_report["totalTriangles"],
            "totalBytes": final_report["totalBytes"],
        })
        print(f"[Forge Pass {args.quality_pass}] {final_report['assetCount']} GLBs | {final_report['totalVertices']:,} verts | {final_report['totalTriangles']:,} tris")

    catalog = {
        "generator": final_report["engine"],
        "version": "3.0.0",
        "pass": final_report["pass"],
        "assetCount": final_report["assetCount"],
        "totalTriangles": final_report["totalTriangles"],
        "totalVertices": final_report["totalVertices"],
        "iterations": history,
        "items": final_report["items"],
    }
    (OUT_DIR / "catalog.json").write_text(json.dumps(catalog, indent=2), encoding="utf-8")
    print(f"Wrote {OUT_DIR / 'catalog.json'}")


if __name__ == "__main__":
    main()
