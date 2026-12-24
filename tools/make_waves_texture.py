"""The wind-sea tile of sea.ts: python tools/make_waves_texture.py public/textures/waves.jpg
R, G: slope along and across the wind; B: height. 150 sine crests, sharpened and summed, each a whole number of turns so the tile repeats."""
import math
import sys

import numpy as np
from PIL import Image

N = 1024
rng = np.random.default_rng(42)
u = np.arange(N, dtype=np.float32) * (2 * math.pi / N)
X, Y = np.meshgrid(u, u)
h = np.zeros((N, N), np.float32)
for i in range(150):
    turns = 2.6 * 46 ** (i / 149)
    a = float(rng.normal(0, 0.62)) + (math.pi if rng.uniform() < 0.08 else 0)
    kx, ky = round(turns * math.cos(a)), round(turns * math.sin(a))
    if not (kx or ky):
        continue
    s = np.sin(X * kx + Y * ky + float(rng.uniform(0, 2 * math.pi)))
    h += (0.62 * s + 0.38 * (np.exp(s * 1.3 - 1.3) * 2 - 0.75)) * math.hypot(kx, ky) ** -1.42
h -= h.mean()
gx, gy = ((np.roll(h, -1, ax) - np.roll(h, 1, ax)) * (N / (4 * math.pi)) for ax in (1, 0))
k = 0.155 / math.sqrt(float((gx * gx + gy * gy).mean()) / 2)
rgb = np.clip(np.stack([0.5 + gx * k, 0.5 + gy * k, 0.5 + h / (6 * h.std())], 2), 0, 1)
Image.fromarray((rgb * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS).save(sys.argv[1], quality=90)
