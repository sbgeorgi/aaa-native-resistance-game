"""Generate high-quality PBR companion maps (normal, roughness, metalness) and procedural
seamless ocean/sky textures (foam, caustics, cloud-noise) from Tideborn's source textures."""
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

TEX = Path("public/textures")

def load_rgb(name):
    im = Image.open(TEX / name).convert("RGB")
    return np.asarray(im, dtype=np.float32) / 255.0

def save_jpg(arr, name, quality=90):
    arr = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(arr).save(TEX / name, "JPEG", quality=quality, optimize=True)
    print(f"  wrote {name} {arr.shape}")

def luma(rgb):
    return 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]

def height_to_normal(h, strength=2.2, wrap=True):
    """Sobel-based tangent-space normal map from scalar heightfield."""
    if wrap:
        pad = np.pad(h, 1, mode="wrap")
    else:
        pad = np.pad(h, 1, mode="edge")
    tl = pad[:-2, :-2]; t = pad[:-2, 1:-1]; tr = pad[:-2, 2:]
    l  = pad[1:-1, :-2];                     r  = pad[1:-1, 2:]
    bl = pad[2:, :-2];  b = pad[2:, 1:-1];  br = pad[2:, 2:]
    dx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl)
    dy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr)
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    n = np.stack([nx * inv, ny * inv, nz * inv], axis=-1)
    return n * 0.5 + 0.5

def multi_scale_height(gray, fine=0.65, med=0.45, coarse=0.25):
    im = Image.fromarray(np.clip(gray * 255, 0, 255).astype(np.uint8))
    g1 = np.asarray(im.filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255.0
    g2 = np.asarray(im.filter(ImageFilter.GaussianBlur(3.8)), np.float32) / 255.0
    g3 = np.asarray(im.filter(ImageFilter.GaussianBlur(9.5)), np.float32) / 255.0
    return (gray - g1) * fine + (g1 - g2) * med + (g2 - g3) * coarse + g2 * 0.35

def build_woven_atlas_pbr():
    print("Building woven.jpg 4x4 atlas PBR maps...")
    rgb = load_rgb("woven.jpg")
    H, W, _ = rgb.shape
    # Downsample slightly if huge to keep bundle nimble, else preserve up to 1024
    target = 1024 if W >= 1024 else W
    if W != target:
        im = Image.fromarray((rgb * 255).astype(np.uint8)).resize((target, target), Image.Resampling.LANCZOS)
        rgb = np.asarray(im, np.float32) / 255.0
        H = W = target
    th, tw = H // 4, W // 4
    norm = np.zeros((H, W, 3), np.float32)
    rough = np.zeros((H, W), np.float32)
    metal = np.zeros((H, W), np.float32)

    # (row, col): (normal_strength, rough_base, rough_var, metal_base, invert_h)
    specs = {
        (0, 0): (0.9,  0.80, 0.10, 0.00, False),  # white linen / tintable
        (0, 1): (2.1,  0.84, 0.10, 0.02, False),  # red-gold woven textile
        (0, 2): (1.2,  0.82, 0.10, 0.00, False),  # cream sail canvas
        (0, 3): (1.2,  0.82, 0.10, 0.00, False),  # cross sail
        (1, 0): (3.4,  0.70, 0.22, 0.00, False),  # horiz wood planks
        (1, 1): (4.2,  0.89, 0.10, 0.00, False),  # layered palm thatch
        (1, 2): (4.5,  0.86, 0.14, 0.00, False),  # mossy stone ashlar
        (1, 3): (4.0,  0.88, 0.12, 0.00, False),  # weathered limestone rock
        (2, 0): (2.8,  0.29, 0.18, 0.90, False),  # hammered gold
        (2, 1): (1.9,  0.50, 0.16, 0.02, False),  # brown leather
        (2, 2): (5.2,  0.82, 0.15, 0.03, False),  # carved sun-stone relief
        (2, 3): (3.8,  0.60, 0.18, 0.06, False),  # painted carved trim
        (3, 0): (3.8,  0.88, 0.10, 0.00, False),  # vertical reed wall
        (3, 1): (3.4,  0.70, 0.22, 0.00, False),  # vertical wood planks
        (3, 2): (3.0,  0.34, 0.20, 0.88, False),  # hammered steel/iron
        (3, 3): (1.0,  0.46, 0.12, 0.12, False),  # turquoise/gold stripe
    }
    for (r, c), (ns, rb, rv, mb, inv) in specs.items():
        y0, y1 = r * th, (r + 1) * th
        x0, x1 = c * tw, (c + 1) * tw
        tile = rgb[y0:y1, x0:x1]
        g = luma(tile)
        if inv:
            g = 1.0 - g
        h = multi_scale_height(g)
        # Edge-safe normal per tile (no bleed across atlas borders!)
        norm[y0:y1, x0:x1] = height_to_normal(h, strength=ns, wrap=False)
        # Crevices (darker luma) are rougher; raised areas slightly burnished
        g_norm = (g - g.mean()) / (g.std() + 1e-5)
        rt = np.clip(rb - g_norm * (rv * 0.5), 0.12, 0.98)
        mt = np.full_like(rt, mb)
        # Subtle gold thread gleam on red-gold woven textile
        if (r, c) == (0, 1):
            gold_mask = np.clip((tile[..., 0] - 0.55) * 2.5 * (tile[..., 1] - 0.35) * 3.0, 0, 1)
            mt = np.maximum(mt, gold_mask * 0.32)
            rt = rt * (1.0 - gold_mask * 0.35)
        # Gold stripe in turquoise tile
        if (r, c) == (3, 3):
            stripe = np.clip((tile[..., 0] - 0.55) * 4.0, 0, 1)
            mt = np.maximum(mt, stripe * 0.85)
            rt = rt * (1.0 - stripe * 0.5)
        # Iron nails in wood planks
        if (r, c) in ((1, 0), (3, 1)):
            dark = np.clip((0.18 - g) * 6.0, 0, 1)
            rt = np.clip(rt + dark * 0.18, 0.25, 0.97)
        rough[y0:y1, x0:x1] = rt
        metal[y0:y1, x0:x1] = mt

    # Pack roughness + metalness cleanly (also separate JPGs for clarity)
    save_jpg(norm, "woven-normal.jpg", quality=92)
    save_jpg(np.stack([rough, rough, rough], -1), "woven-rough.jpg", quality=88)
    save_jpg(np.stack([metal, metal, metal], -1), "woven-metal.jpg", quality=88)

def build_surface_companions():
    print("Building terrain & bark companion maps...")
    grass = load_rgb("grass.jpg")
    gh = multi_scale_height(luma(grass), 0.8, 0.5, 0.2)
    gn = height_to_normal(gh, strength=2.6, wrap=True)
    # Resize to 512 if bigger to keep download fast
    for name, src, base, var, sz in [
        ("sand-rough.jpg", "sand.jpg", 0.84, 0.16, 512),
        ("rock-rough.jpg", "rock.jpg", 0.82, 0.22, 512),
        ("limestone-rough.jpg", "limestone.jpg", 0.80, 0.20, 512),
        ("palm-bark-rough.jpg", "palm-bark.jpg", 0.88, 0.14, 512),
    ]:
        im = Image.open(TEX / src).convert("RGB").resize((sz, sz), Image.Resampling.LANCZOS)
        g = luma(np.asarray(im, np.float32) / 255.0)
        gnorm = (g - g.mean()) / (g.std() + 1e-5)
        r = np.clip(base - gnorm * (var * 0.45), 0.25, 0.98)
        save_jpg(np.stack([r, r, r], -1), name, quality=85)
    gn_im = Image.fromarray((np.clip(gn, 0, 1) * 255).astype(np.uint8)).resize((512, 512), Image.Resampling.LANCZOS)
    gn_im.save(TEX / "grass-normal.jpg", "JPEG", quality=88, optimize=True)
    print("  wrote grass-normal.jpg (512, 512, 3)")

def tileable_worley(size, cells, seed, metric="f2-f1"):
    rng = np.random.default_rng(seed)
    pts = rng.random((cells, cells, 2), dtype=np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size * cells
    ix = np.floor(xx).astype(np.int32)
    iy = np.floor(yy).astype(np.int32)
    fx = xx - ix
    fy = yy - iy
    d1 = np.full((size, size), 1e9, np.float32)
    d2 = np.full((size, size), 1e9, np.float32)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            cx = (ix + ox) % cells
            cy = (iy + oy) % cells
            px = pts[cy, cx, 0] + ox - fx
            py = pts[cy, cx, 1] + oy - fy
            d = np.sqrt(px * px + py * py)
            swap = d < d1
            d2 = np.where(swap, d1, np.minimum(d2, d))
            d1 = np.where(swap, d, d1)
    if metric == "f1":
        return d1
    return np.clip(d2 - d1, 0, 1)

def tileable_value_noise(size, freq, seed):
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size * freq
    ix = np.floor(xx).astype(np.int32) % freq
    iy = np.floor(yy).astype(np.int32) % freq
    ix1 = (ix + 1) % freq
    iy1 = (iy + 1) % freq
    fx = xx - np.floor(xx)
    fy = yy - np.floor(yy)
    ux = fx * fx * (3 - 2 * fx)
    uy = fy * fy * (3 - 2 * fy)
    a = grid[iy, ix]; b = grid[iy, ix1]
    c = grid[iy1, ix]; d = grid[iy1, ix1]
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy

def tileable_fbm(size, base_freq, octaves, seed):
    out = np.zeros((size, size), np.float32)
    amp = 0.5
    norm = 0.0
    for i in range(octaves):
        out += amp * tileable_value_noise(size, base_freq * (2 ** i), seed + i * 31)
        norm += amp
        amp *= 0.5
    return out / norm

def build_procedural_fx():
    print("Building seamless foam, caustics, and cloud-noise maps...")
    sz = 512
    # Lacy cellular ocean foam
    w1 = 1.0 - np.clip(tileable_worley(sz, 10, 101, "f2-f1") * 2.4, 0, 1)
    w2 = 1.0 - np.clip(tileable_worley(sz, 22, 202, "f2-f1") * 2.8, 0, 1)
    w3 = 1.0 - np.clip(tileable_worley(sz, 44, 303, "f2-f1") * 3.1, 0, 1)
    fb = tileable_fbm(sz, 6, 5, 404)
    foam = np.clip((w1 ** 1.7) * 0.55 + (w2 ** 1.9) * 0.35 + (w3 ** 2.1) * 0.22 + (fb - 0.42) * 0.55, 0, 1)
    save_jpg(np.stack([foam, w1, fb], -1), "foam.jpg", quality=88)

    # Optical Voronoi caustics (RGB = 3 slightly shifted chromatic/octave networks)
    c1 = np.power(1.0 - np.clip(tileable_worley(sz, 9, 505, "f2-f1") * 2.1, 0, 1), 2.6)
    c2 = np.power(1.0 - np.clip(tileable_worley(sz, 14, 606, "f2-f1") * 2.3, 0, 1), 2.8)
    c3 = np.power(1.0 - np.clip(tileable_worley(sz, 20, 707, "f2-f1") * 2.5, 0, 1), 3.0)
    save_jpg(np.stack([c1, c2, c3], -1), "caustics.jpg", quality=88)

    # Multi-channel volumetric cloud noise: R=billowy cumulus FBM, G=Worley puff erosion, B=fine cirrus wisps
    cum = tileable_fbm(sz, 4, 6, 808)
    puff = 1.0 - np.clip(tileable_worley(sz, 8, 909, "f1") * 1.15, 0, 1)
    puff2 = 1.0 - np.clip(tileable_worley(sz, 18, 1010, "f1") * 1.2, 0, 1)
    wor = puff * 0.65 + puff2 * 0.35
    cir = tileable_fbm(sz, 8, 5, 1111)
    save_jpg(np.stack([cum, wor, cir], -1), "cloud-noise.jpg", quality=88)

    # Micro skin / weave detail normal (256px)
    dsz = 256
    pores = tileable_fbm(dsz, 24, 3, 1212) * 0.55 + (1.0 - tileable_worley(dsz, 32, 1313, "f1")) * 0.45
    dn = height_to_normal(pores, strength=1.1, wrap=True)
    save_jpg(dn, "detail-normal.jpg", quality=88)

if __name__ == "__main__":
    build_woven_atlas_pbr()
    build_surface_companions()
    build_procedural_fx()
    print("All PBR & procedural maps generated.")
