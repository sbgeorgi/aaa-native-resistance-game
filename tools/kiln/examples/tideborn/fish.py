"""The twelve fish of the angler's log, built from AI-generated studio plates: the trunk is lofted between the picture's own top and
bottom line, the fins are the picture's silhouette on a thin two-sided card, and the plate is baked over both with its scales as relief.
Every fish is 1 m long (the game scales it to its weight), snout toward -y here = +z in the game, origin in the middle of the trunk.

  python -I source/fish/prepare.py      after changing a plate (also writes public/water/log/NAME.webp)
  kiln run fish.py --sheet              out/tideborn/fish-NAME.glb and -lod: copy both to public/water/
"""
import json
import math

import kiln as k
import numpy as np

SRC = 'source/fish/cut/'
# half width of the trunk against its half height, how much the skin mirrors, how wet it looks (roughness)
FISH = {
    'yellowtail': (0.50, 0.14, 0.30), 'bonefish': (0.60, 0.28, 0.27), 'mutton': (0.44, 0.10, 0.32), 'trigger': (0.34, 0.05, 0.38),
    'snook': (0.54, 0.24, 0.28), 'grouper': (0.62, 0.03, 0.42), 'permit': (0.32, 0.30, 0.26), 'barracuda': (0.74, 0.28, 0.26),
    'mahi': (0.32, 0.20, 0.28), 'wahoo': (0.72, 0.26, 0.26), 'tarpon': (0.40, 0.34, 0.24), 'marlin': (0.62, 0.22, 0.27),
}


def data(name):
    with open(SRC + name + '.json') as f:
        return json.load(f)


def eye_at(d):
    """The eye's middle on the side view (y, z) and its radius, in metres."""
    u, v, r = d['eye']
    return u - 0.5, d['aspect'] / 2 - v, r


@k.material
def skin(name, metal, rough):
    col, cut = k.image(SRC + name + '.png', k.UV, tiled=False), k.image(SRC + name + '.png', k.UV, tiled=False, alpha=True)
    relief = k.image(SRC + name + '-h.png', k.UV, tiled=False, linear=True)
    slick = k.fbm(k.P * (60, 60, 60), detail=2)
    d = data(name)
    ey, ez, er = eye_at(d)
    far = ((k.UV.x - 0.5 - ey) ** 2 + (d['aspect'] * (k.UV.y - 0.5) - ez) ** 2) / (er * er)  # on the plate, not in space
    ball = k.smoothstep(1.15, 0.8, far)
    body = k.clip(rough + 0.16 * (slick - 0.5) - 0.25 * (relief - 0.5), 0.14, 0.9)
    # the eye: a glossy dome in a smooth socket, never metal
    return k.Mat(base=col, rough=k.mix(body, 0.07, ball), metal=metal * (1 - ball),
                 height=0.0030 * (relief - 0.5) * (1 - ball) + 0.45 * er * k.clip(1 - far, 0, 1) ** 0.5,
                 alpha=cut, mask=0.45, sided=True, name='fish')


def rings(d, ratio, n, m):
    """The trunk: n stations from snout to tail root, m points round each. u, v are the plate's own."""
    a = d['aspect']
    x0, top, bot = (np.array(d[q]) for q in ('x', 'top', 'bot'))
    s = np.linspace(0, 1, n) ** 1.15
    x = x0[0] + 0.006 + s * (x0[-1] - x0[0] - 0.006)
    t, b = np.interp(x, x0, top), np.interp(x, x0, bot)
    mid, half = (t + b) / 2, np.maximum((b - t) / 2, 0.0025)
    # thins to a blade at the tail root, so the tail card grows out of it without a step
    wide = half * ratio * np.minimum(1, (s / 0.2 + 0.08) ** 0.5) * (1 - 0.82 * np.clip((s - 0.55) / 0.45, 0, 1) ** 1.3)
    th = np.arange(m + 1) * 2 * math.pi / m
    c, q = np.cos(th), np.sin(th)
    V = np.zeros((n, m + 1, 3))
    V[..., 0] = wide[:, None] * np.sign(q) * np.abs(q) ** 0.86
    V[..., 1] = (x - 0.5)[:, None]
    # a hair over the silhouette, so the fin card's rim never shows as a line along back or belly
    V[..., 2] = (a / 2 - mid)[:, None] + (half + 0.0015)[:, None] * c
    # partly by angle, not all by height: a side picture alone smears a few rows of the plate across the whole back.
    # The plate is read a little inside the silhouette, past the soft edge of the cut
    height = 0.65 * c + 0.35 * (1 - 2 * np.arccos(np.clip(c, -1, 1)) / math.pi)
    UV = np.stack([np.repeat(x[:, None], m + 1, 1), (mid[:, None] - np.maximum(half - 0.0025, 0)[:, None] * height) / a], 2)
    ey, ez, er = eye_at(d)
    far = ((V[..., 1] - ey) ** 2 + (a / 2 - a * UV[..., 1] - ez) ** 2) / (er * 1.5) ** 2
    V[..., 0] += np.sign(np.round(V[..., 0], 6)) * 0.3 * er * np.clip(1 - far, 0, 1)
    return V.reshape(-1, 3), UV.reshape(-1, 2)


def fish(name):
    ratio, metal, rough = FISH[name]
    ratio *= 1.18  # a flank seen head on should read as a body, not a board
    d = data(name)
    a, n, m = d['aspect'], 50, 24
    v, uv = rings(d, ratio, n, m)
    i, j = (g.ravel() for g in np.meshgrid(np.arange(n - 1), np.arange(m), indexing='ij'))
    p = i * (m + 1) + j
    f = np.stack([p, p + 1, p + m + 2, p + m + 1], 1)
    # close snout and tail root on their own middles
    v = np.concatenate([v, [v[:m].mean(0) - (0, 0.004, 0), v[(n - 1) * (m + 1):(n - 1) * (m + 1) + m].mean(0)]])
    uv = np.concatenate([uv, [uv[:m].mean(0), uv[(n - 1) * (m + 1):(n - 1) * (m + 1) + m].mean(0)]])
    q, e = np.arange(m), (n - 1) * (m + 1)
    f = np.concatenate([f, np.stack([q + 1, q, 0 * q + len(v) - 2, 0 * q - 1], 1), np.stack([e + q, e + q + 1, 0 * q + len(v) - 1, 0 * q - 1], 1)])
    # the fins: one card down the middle, fine enough lengthways to swim
    nu, nv = 40, 3
    U, W = (g.ravel() for g in np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1), indexing='ij'))
    base = len(v)
    v = np.concatenate([v, np.stack([0 * U, U - 0.5, a / 2 - W * a], 1)])
    uv = np.concatenate([uv, np.stack([U, W], 1)])
    i, j = (g.ravel() for g in np.meshgrid(np.arange(nu), np.arange(nv), indexing='ij'))
    c = base + i * (nv + 1) + j
    f = np.concatenate([f, np.stack([c, c + 1, c + nv + 2, c + nv + 1], 1)])
    mesh = k.mesh(v, f, uv=np.stack([uv[:, 0], 1 - uv[:, 1]], 1))  # kiln's v runs up
    return {'base': k.Part(mesh, mat=skin(name, metal, rough), low='same', uv='fixed', cull=False, shade=180)}


def make(name):
    def build():
        return fish(name)
    build.__name__ = 'fish_' + name
    return build


for _n in FISH:
    k.asset('fish-' + _n, cls='prop', tris=3000, lod=[800], size=1024, maps={'normal': 512, 'orm': 256}, cap_kb=250, lod_cap_kb=80,
            ground=None, cage=0.004, depth=0.01, quality=[88, 82, 74, 66, 60])(make(_n))
