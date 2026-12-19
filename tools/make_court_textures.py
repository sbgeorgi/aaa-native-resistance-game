#!/usr/bin/env python3
"""Synthesise the sparring-court flagstone PBR set for Tideborn 0.13.

Creates four seamless 1024 px maps in public/textures/:
  court-albedo.jpg   weathered limestone/andesite slabs with moss-filled joints
  court-normal.jpg   tangent-space normal map derived from the height field
  court-rough.jpg    roughness (dry stone, damp patches, moss)
  court-ao.jpg       baked ambient occlusion from joint depth

Everything is tileable (periodic value noise, toroidal Voronoi).  Run:
    python3 tools/textures/make_court_textures.py
"""
from __future__ import annotations

import os
import numpy as np
from PIL import Image

S = 1024
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "public", "textures")
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(0xC0A17)


def smoothstep(a: float, b: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def periodic_noise(cells: int, octaves: int = 5, persistence: float = 0.5, seed: int = 0) -> np.ndarray:
    """Tileable fractal value noise in [0, 1]."""
    r = np.random.default_rng(seed)
    total = np.zeros((S, S), dtype=np.float64)
    amplitude, norm = 1.0, 0.0
    for o in range(octaves):
        n = max(2, int(round(cells * 2**o)))
        grid = r.random((n, n))
        u = np.arange(S) / S * n
        i0 = np.floor(u).astype(int) % n
        i1 = (i0 + 1) % n
        f = u - np.floor(u)
        f = f * f * (3 - 2 * f)
        a = grid[i0][:, i0]
        b = grid[i0][:, i1]
        c = grid[i1][:, i0]
        d = grid[i1][:, i1]
        rows = (a * (1 - f[None, :]) + b * f[None, :]) * (1 - f[:, None]) + (c * (1 - f[None, :]) + d * f[None, :]) * f[:, None]
        total += amplitude * rows
        norm += amplitude
        amplitude *= persistence
    out = total / norm
    return (out - out.min()) / (out.max() - out.min() + 1e-9)


# ---------------------------------------------------------------- slab layout
slabs = 4  # 4 x 4 large flagstones across the tile (≈ 1.8 m each at world scale)
seeds = np.stack(np.meshgrid(np.arange(slabs), np.arange(slabs)), -1).reshape(-1, 2).astype(np.float64)
seeds = (seeds + 0.16 + rng.random(seeds.shape) * 0.68) / slabs
K = len(seeds)

yy, xx = np.mgrid[0:S, 0:S] / S
warp_x = (periodic_noise(3, 3, 0.55, 7) - 0.5) * 0.045
warp_y = (periodic_noise(3, 3, 0.55, 9) - 0.5) * 0.045
wx = (xx + warp_x + 1.0) % 1.0
wy = (yy + warp_y + 1.0) % 1.0

fields = []
for sx, sy in seeds:
    dx = np.abs(wx - sx)
    dx = np.minimum(dx, 1.0 - dx)
    dy = np.abs(wy - sy)
    dy = np.minimum(dy, 1.0 - dy)
    fields.append(dx * dx + dy * dy * 1.28)
stack = np.stack(fields, axis=0)
order = np.argpartition(stack, 1, axis=0)
nearest = order[0]
second = order[1]
f1 = np.take_along_axis(stack, nearest[None], axis=0)[0]
f2 = np.take_along_axis(stack, second[None], axis=0)[0]
gap = np.maximum(0.0, f2 - f1)  # grows away from joints
gap = np.clip(gap / np.percentile(gap, 58), 0.0, 1.0)  # normalised: 0 at joint, 1 mid-slab

# ---------------------------------------------------------------- height field
slab_h = rng.random(K) * 0.16 - 0.08
slab_tx = (rng.random(K) - 0.5) * 0.075
slab_ty = (rng.random(K) - 0.5) * 0.075
slab_tone = rng.random(K)  # per-slab colour identity

px = seeds[nearest, 0]
py = seeds[nearest, 1]
tilt = (wx - px) * slab_tx[nearest] + (wy - py) * slab_ty[nearest]
bevel = smoothstep(0.03, 0.62, gap)  # rounded, traffic-worn slab edges
joint = 1.0 - smoothstep(0.02, 0.22, gap)  # soft joint mask for grime and moss
chips = periodic_noise(28, 3, 0.55, 31)
erosion = periodic_noise(9, 5, 0.55, 37)
stone_grain = periodic_noise(96, 2, 0.5, 43)
height = (
    0.52 * bevel
    + 0.16 * erosion
    + 0.05 * stone_grain
    + slab_h[nearest]
    + tilt
    - (1.0 - bevel) * 0.22
)

# fine cracks radiating across a few slabs
cracks = np.zeros_like(height)
cg = periodic_noise(12, 4, 0.58, 61)
cracks = smoothstep(0.505, 0.52, np.abs(cg - 0.5) * 20.0) * smoothstep(0.56, 0.92, cg)
height -= cracks * 0.055

# moss collects in the joints and low corners
moss_src = joint * 0.86 + periodic_noise(5, 4, 0.6, 71) * 0.26 - 0.18
moss = smoothstep(0.44, 0.72, moss_src) * (1.0 - smoothstep(0.2, 0.47, tilt + 0.2))

# ---------------------------------------------------------------- albedo
warm = np.array([0.50, 0.465, 0.405])
cool = np.array([0.415, 0.43, 0.425])
base = cool[None, None, :] * (1.0 - slab_tone[nearest][..., None]) + warm[None, None, :] * slab_tone[nearest][..., None]
bright = 0.74 + 0.24 * (periodic_noise(14, 4, 0.55, 83) - 0.5) + 0.10 * (erosion - 0.5) + slab_h[nearest] * 0.35
albedo = base * bright[..., None]
speck = rng.random((S, S))
albedo += ((speck > 0.994)[..., None] * 0.10 - (speck < 0.006)[..., None] * 0.09)
albedo *= (0.93 + 0.14 * stone_grain[..., None])
# mineral staining / lichen
lichen = smoothstep(0.70, 0.90, periodic_noise(18, 4, 0.55, 97)) * smoothstep(0.15, 0.5, erosion)
albedo = albedo * (1 - lichen[..., None] * 0.55) + np.array([0.62, 0.58, 0.46])[None, None, :] * lichen[..., None] * 0.55
# dark damp joints
albedo *= (1.0 - 0.62 * joint[..., None])
# moss
moss_col = np.array([0.155, 0.215, 0.095])[None, None, :] * (0.72 + 0.6 * periodic_noise(30, 3, 0.6, 113))[..., None]
albedo = albedo * (1 - moss[..., None]) + moss_col * moss[..., None]
# AO-ish darkening in deep joints, then bounce lift
albedo *= (0.72 + 0.28 * bevel[..., None])

rgb = np.clip(albedo, 0.0, 1.0)
Image.fromarray((np.power(rgb, 1 / 2.2) * 255).round().astype(np.uint8)).save(
    os.path.join(OUT, "court-albedo.jpg"), quality=94, subsampling=1
)

# ---------------------------------------------------------------- normal map
height_s = np.roll(height, -1, 0) * 0  # keep shape
gy, gx = np.gradient(height)
# wrap gradients defensively
gx[:, 0], gx[:, -1] = gx[:, -1], gx[:, 0]
gy[0, :], gy[-1, :] = gy[-1, :], gy[0, :]
strength = 17.0
nx = -gx * strength
ny = gy * strength
nz = np.ones_like(nx)
ln = np.sqrt(nx * nx + ny * ny + nz * nz)
normal = np.stack([nx / ln, ny / ln, nz / ln], axis=-1)
Image.fromarray(((normal * 0.5 + 0.5) * 255).round().astype(np.uint8)).save(
    os.path.join(OUT, "court-normal.jpg"), quality=95, subsampling=0
)

# ---------------------------------------------------------------- roughness
damp = smoothstep(0.52, 0.78, periodic_noise(4, 4, 0.58, 127))
rough = 0.80 + 0.12 * stone_grain - 0.34 * damp + 0.14 * joint + 0.10 * moss + 0.06 * lichen
rough = np.clip(rough, 0.30, 0.985)
Image.fromarray((rough * 255).round().astype(np.uint8)).save(
    os.path.join(OUT, "court-rough.jpg"), quality=92, subsampling=0
)

# ---------------------------------------------------------------- AO
ao = 0.60 + 0.40 * bevel
ao *= 1.0 - 0.35 * joint
ao *= 1.0 - 0.25 * smoothstep(0.02, 0.08, -height + 0.1)
ao = np.clip(ao, 0.0, 1.0)
Image.fromarray((np.power(ao, 1 / 2.2) * 255).round().astype(np.uint8)).save(
    os.path.join(OUT, "court-ao.jpg"), quality=92, subsampling=0
)

print("court PBR maps written to", os.path.abspath(OUT))
