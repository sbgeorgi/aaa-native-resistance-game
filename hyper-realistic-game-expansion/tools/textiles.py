"""Build the material libraries and UI paint from the source photographs.
Run from the root with Python 3.11 + Pillow, numpy, scipy. No runtime dependencies.
"""

from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance
from scipy.ndimage import gaussian_filter as blur, distance_transform_edt, zoom

source = Path("art-source")
output = Path("public/art")
output.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(88)


def read(name):
    return Image.open(source / (name + ".jpg")).convert("RGB")


def clip(a):
    return np.clip(a, 0, 255).astype("uint8")


def save(im, name, q=90):
    im.save(output / (name + ".webp"), quality=q, method=5)


def noise(n, m):
    a = rng.normal(size=(m, m))
    return zoom(a, n / m, mode="grid-wrap", grid_mode=True)


def tile(im):
    # Short crossfades with a toroidal offset; preserve small-scale contrast.
    a = np.array(im.resize((576, 576), Image.Resampling.LANCZOS), float)
    for i in range(2):
        w = (1 - np.cos(np.arange(64) * np.pi / 64)) / 2
        a[:64] = a[512:] * (1 - w[:, None, None]) + a[:64] * w[:, None, None]
        a = a[:512].transpose(1, 0, 2).copy()
    return Image.fromarray(clip(a))


def cell(im, n, k):
    l = im.width / n
    x = k % n * l
    y = k // n * l
    return im.crop((round(x + 6), round(y + 6), round(x + l - 6), round(y + l - 6)))


land = read("land")
for k, name in enumerate(["meadow", "beach", "cliff", "trail"]):
    save(tile(cell(land, 2, k)), name, 89)

# Atlas cells 0-8: wood, bark, thatch, stone, cane, linen, red, teal, gold.
# 9-15: back painting, skin, hair, rope, leather, feathers, pure color.
N = 384
sheet = Image.new("RGB", (4 * N, 4 * N), "white")
loom = read("loom")
for k in range(9):
    sheet.paste(cell(loom, 3, k).resize((N, N)), (k % 4 * N, k // 4 * N))
y, x = np.mgrid[0:N, 0:N] / N


def textured(base, n):
    return Image.fromarray(clip(np.array(base)[None, None, :] * n[:, :, None]))


skin = 1 + noise(N, N) * 0.042 + noise(N, 48) * 0.024 + noise(N, 7) * 0.028
sheet.paste(textured([191, 105, 68], skin), (2 * N, 2 * N))
# Shoulder paint applied in cylindrical coordinates; ink is distressed with the skin.
paint = Image.new("RGB", (N, N), "#bf6944")
pen = ImageDraw.Draw(paint)
for sx in [-1, 1]:

    def stroke(points, size=6, col="#392322"):
        pen.line([(N // 2 + sx * a, b) for a, b in points], col, size, joint="curve")

    for j in range(3):
        stroke(
            [(20 + 15 * j, 13), (44 + 16 * j, 85), (42 + 14 * j, 128), (4, 208 + 23 * j)],
            10 if j == 1 else 6,
            "#9c211b" if j == 1 else "#382520",
        )
    stroke([(89, 40), (98, 96), (97, 169), (17, 298), (18, 266), (69, 188)], 10, "#852519")
    stroke([(0, 63), (22, 108), (0, 156)], 6)
    stroke([(0, 87), (11, 108), (0, 128)], 5)
    stroke([(153, 40), (138, 159), (151, 220)], 5, "#8f2616")
    stroke([(115, 40), (121, 78), (120, 158), (104, 212)], 7)
    stroke([(172, 7), (159, 82), (184, 153)], 9, "#90241c")
    for j in range(7):
        stroke([(39 + j * 6, 283 - j * 10), (42 + j * 6, 294 - j * 10)], 4)
pen.line([(192, 18), (192, 73)], "#3b2620", 4)
sheet.paste(Image.fromarray(clip(np.asarray(paint) * skin[:, :, None])), (N, 2 * N))
hair = (
    1
    + 0.26 * noise(N, N)
    + 0.17 * noise(N, 16)
    + 0.32 * np.sin((x + 0.01 * np.cos(y * 8 + x * 16)) * 233)
)
sheet.paste(textured([35, 24, 21], hair), (3 * N, 2 * N))
sheet.paste(
    textured(
        [205, 166, 110], 1 - 0.44 * (0.5 + 0.5 * np.sin(62 * x + 113 * y)) ** 3 + 0.08 * noise(N, N)
    ),
    (0, 3 * N),
)
sheet.paste(
    textured([105, 56, 35], 1 + noise(N, 84) * 0.11 + noise(N, N) * 0.08 + noise(N, 8) * 0.06), (N, 3 * N)
)
sheet.paste(
    textured(
        [222, 39, 23],
        1.05 - 0.38 * abs(x - 0.5) + 0.1 * np.cos(274 * y - 232 * np.abs(x - 0.5)) + 0.05 * noise(N, N),
    ),
    (2 * N, 3 * N),
)
save(sheet, "weave", 92)
v = np.asarray(sheet.convert("L"), float)
# Encoded relief for glancing light across sailcloth, weaving, bark and masonry.
yd, xd = np.gradient(blur(v, 1.05))
p = np.dstack((-xd * 0.036, yd * 0.036, np.ones_like(v)))
save(Image.fromarray(clip(127.5 * (1 + p / np.linalg.norm(p, axis=2)[:, :, None]))), "relief", 82)


# Alpha extraction with matte decontamination and nearest-leaf padding for mip levels.
def extract(im, size):
    a = np.array(im, dtype=float)
    delta = 255 - a.min(axis=2)
    alpha = np.clip((delta - 34) / 83, 0, 1)
    a = np.maximum(0, 255 - (255 - a) / np.maximum(0.19, alpha[:, :, None]))
    color = a[tuple(distance_transform_edt(alpha < 0.56, return_distances=False, return_indices=True))]
    im = Image.fromarray(clip(np.dstack((color, alpha * 255))), "RGBA")
    return im.resize(size, Image.Resampling.LANCZOS)


leaves = Image.new("RGBA", (2048, 2048), (39, 72, 16, 0))
f = read("fronds")
g = read("growth")
for k, (a, b) in enumerate([(0, 438), (439, 865), (866, 1254)]):
    leaves.paste(extract(f.crop((0, a, 1254, b)), (2036, 504)), (6, 512 * k + 4))
for k in range(4):
    u = k % 2 * 627
    v = k // 2 * 627
    leaves.paste(extract(g.crop((u, v, u + 627, v + 627)), (504, 504)), (512 * k + 4, 1540))
save(leaves, "botany", 86)

# Toroidal slope fields for multi-scale glints and foamy wake.
N = 512
a = noise(N, 8) + 0.56 * noise(N, 20) + 0.24 * noise(N, 39) + 0.11 * noise(N, 80) + 0.05 * noise(N, 156)
gx = np.roll(a, 1, 1) - np.roll(a, -1, 1)
gy = np.roll(a, 1, 0) - np.roll(a, -1, 0)
save(Image.fromarray(clip(np.dstack([gx * 315 + 128, gy * 315 + 128, a * 45 + 128]))), "swell", 94)
save(read("cloudsea"), "sky", 95)
save(tile(read("karst")), "karst", 93)
save(read("horizon"), "arrival", 96)

# Dry-brush selection stroke, including individual split bristles at both ends.
W, H = 1280, 204
Y, X = np.mgrid[0:H, 0:W]
u = X / W
v = Y / H
grain = rng.normal(size=(H, W))
scratch = blur(grain, (0.24, 16)) * 6
edge = abs(v - 0.5 + 0.017 * np.sin(u * 6) + 0.008 * scratch)
tip = blur(rng.normal(size=H), 1.3)[:, None]
left = 0.013 + 0.023 * tip + 0.018 * scratch + 0.10 * (v - 0.5) ** 2 + 0.014 * grain
right = 1 - 0.046 * v + 0.057 * tip + 0.04 * scratch - 0.053 * (v - 0.5) ** 2 + 0.016 * grain
alpha = np.minimum.reduce(
    [
        (u - left) * 33,
        (right - u) * 18,
        (0.417 - edge + 0.017 * scratch + 0.005 * grain) * 40,
        np.ones_like(u),
    ]
)
alpha = np.maximum(0, alpha) * (1 - 0.06 * np.abs(grain))
field = grain * 0.065 + scratch * 0.038 + blur(grain, (3, 28)) * 1.25 + 0.88 + 0.12 * np.sin(u * 4)
color = [field * t for t in [248, 201, 115]]
Image.fromarray(clip(np.dstack([*color, alpha * 255])), "RGBA").save(
    output / "ochre.webp", quality=90, method=5
)
# Neutral sand-grain overlay for the wordmark and the chart.
a = rng.normal(size=(512, 512))
t = blur(a, 1.25) * 0.92 + blur(a, 6) * 3 + blur(a, 24) * 9 + a * 0.27
Image.fromarray(clip(180 + t * 53), "L").save(output / "dust.jpg", quality=90)
print("Packed", len(list(output.glob("*"))), "material resources")

# Portraits are split so a conversation only downloads its own character.
faces = read("faces")
for k in range(9):
    save(cell(faces, 3, k), "keeper-" + str(k), 90)
items = read("treasures")
icons = Image.new("RGBA", (672, 672), (0, 0, 0, 0))
for k in range(9):
    y0, y1 = [(0, 398), (398, 803), (803, 1254)][k // 3]
    x = k % 3 * 418
    a = np.array(items.crop((x, y0, x + 418, y1)), float)
    alpha = np.clip((a.max(axis=2) - 10) / 49, 0, 1)
    icon = Image.fromarray(clip(np.dstack([a, alpha * 255])), "RGBA")
    icon.thumbnail((212, 212), Image.Resampling.LANCZOS)
    icons.paste(icon, (k % 3 * 224 + (224 - icon.width) // 2, k // 3 * 224 + (224 - icon.height) // 2))
save(icons, "satchel", 92)
