"""The plant explorer's lab picture: the original's orthographic camera and two square area lights (forge-flora.py
render), which kiln's sprite looks do not have. A small path tracer on k.query, AgX like the original's view transform."""
import math

import numpy as np
import kiln as k

Z = np.array((0.0, 0.0, 1.0))
# GRID: side of the grid of visibility rays in a pixel, which makes the edges; FILTER: its width in pixels, as soft as
# the original's. PATHS: light paths shared by the surfaces of one pixel by their cover.
PX, GRID, FILTER, PATHS, BOUNCES = 720, 4, 1.35, 7, 2
# paths traced at once
CHUNK = 60000
# the tone curve here is a formula, Blender's a table: this much light brings the picture to the original's brightness
EXPOSURE = 1.035
# key and rim: place in plant heights, watts per height squared, colour
LIGHTS = (((-1, -1.5, 2), 220, (1, .87, .70)), ((1, 1, 1.5), 350, (.55, .85, 1)))
# AgX as Blender 4 has it: in Rec.2020, linear light into the outset
WIDE = np.array(((.6274, .3293, .0433), (.0691, .9195, .0113), (.0164, .088, .8956)))
NARROW = np.array(((1.6605, -.5876, -.0728), (-.1246, 1.1329, -.0083), (-.0182, -.1006, 1.1187)))
INSET = np.array(((.856627153315983, .0951212405381588, .0482516061458583), (.137318972929847, .761241990602591, .101439036467562), (.11189821299995, .0767994186031903, .811302368396859)))
OUTSET = np.array(((1.1271005818144368, -.11060664309660323, -.016493938717834573), (-.1413297634984383, 1.157823702216272, -.016493938717834257), (-.14132976349843826, -.11060664309660294, 1.2519364065950405)))


def unit(v):
    return v / np.maximum(np.sqrt((v * v).sum(-1)), 1e-12)[..., None]


def basis(forward):
    right = unit(np.cross(forward, Z))
    return right, np.cross(right, forward)


def masking(c, alpha2):
    """Smith: the share of GGX facets not hidden by others, at cosine c."""
    return 2 * c / (c + np.sqrt(alpha2 + (1 - alpha2) * c * c))


def direct(q, x, n, view, colour, alpha2, h, draw):
    """Light the two lamps send to the points x and on towards view; draw: two numbers in 0..1 for each lamp."""
    out = np.zeros(x.shape)
    nv = (n * view).sum(1).clip(.05)
    for (place, watts, tint), where in zip(LIGHTS, (draw[:2], draw[2:])):
        place = np.array(place, np.float32) * h
        aim = unit(Z * h * .5 - place)
        right, up, aim = (v.astype(np.float32) for v in (*basis(aim), aim))
        a, b = (where - .5) * h * 1.8
        d = place + right * a[:, None] + up * b[:, None] - x
        # nothing to do where the lamp is behind the surface
        i = np.nonzero((n * d).sum(1) > 0)[0]
        d, m = d[i], n[i]
        r2 = (d * d).sum(1)
        l = d / np.sqrt(r2)[:, None]
        nl = (m * l).sum(1).clip(0)
        power = watts * h * h / math.pi * (-(l @ aim)).clip(0) / r2 * nl * ~q.blocked(x[i], d, 1)
        v, rough2 = view[i], alpha2[i]
        half = unit(l + v)
        nh = (m * half).sum(1).clip(0)
        fresnel = .04 + .96 * (1 - (half * v).sum(1).clip(0, 1)) ** 5
        ggx = rough2 / (math.pi * (nh * nh * (rough2 - 1) + 1) ** 2)
        spec = ggx * masking(nl, rough2) * masking(nv[i], rough2) * fresnel / np.maximum(4 * nl * nv[i], 1e-6)
        out[i] += (colour[i] * (.96 / math.pi) + spec[:, None]) * power[:, None] * np.array(tint, np.float32)
    return out


def hue(c):
    """HSV hue of colours, in sixths of a turn."""
    top, spread = c.max(1), np.maximum(c.max(1) - c.min(1), 1e-12)
    r, g, b = c[:, 0], c[:, 1], c[:, 2]
    return np.where(top == r, (g - b) / spread, np.where(top == g, 2 + (b - r) / spread, 4 + (r - g) / spread)) % 6


def sigmoid(x):
    """AgX's own curve (slope 2.4, toe and shoulder power 1.5 about 18 % grey); a polynomial fit crushes the darks."""
    px, py = 10 / 16.5, .18 ** (1 / 2.4)
    low = x < px
    wide, tall = np.where(low, px, 1 - px) * 2.4, np.where(low, py, 1 - py)
    reach = (wide ** -1.5 * ((wide / tall) ** 1.5 - 1)) ** (-1 / 1.5)
    u = np.abs(x - px) * 2.4 / reach
    return py + np.where(low, -reach, reach) * u / (1 + u ** 1.5) ** (1 / 1.5)


def agx(linear):
    inset = np.maximum(linear @ WIDE.T @ INSET.T, 1e-10)
    x = (np.log2(inset).clip(-12.47393, 4.026069) + 12.47393) / 16.5
    # the curve bends orange towards yellow: Blender takes back 60 % of the change of hue
    toned = np.maximum(sigmoid(x), 0) ** 2.4
    was = hue(inset)
    now = (was + ((hue(toned) - was + 3) % 6 - 3) * .4) % 6
    top, low = toned.max(1)[:, None], toned.min(1)[:, None]
    k6 = (now[:, None] + np.array((5, 3, 1))) % 6
    toned = top - (top - low) * np.minimum(k6, 4 - k6).clip(0, 1)
    out = (toned @ OUTSET.T @ NARROW.T).clip(0, 1)
    return np.where(out <= .0031308, out * 12.92, 1.055 * out ** (1 / 2.4) - .055)


# 3x3 taps spread wider each pass
STEPS = (1, 2, 4)
# how much a difference in brightness keeps two neighbours apart
KEEP, FLOOR = 8, 1.0


def denoise(light, pixel, main, point, normal, h):
    """Averages the light of each surface of a pixel over the main surfaces of the pixels around that continue it: a
    few paths leave it grainy. main: the surface that covers most of each pixel, -1 for none."""
    light, point, n = light.astype(np.float32), point.astype(np.float32), normal.astype(np.float32)
    for step in STEPS:
        lum = light[:, :3].sum(1) + light[:, 3:].sum(1)
        total, weight = light.copy(), np.ones(len(light), np.float32)
        loose, near = np.zeros_like(light), np.zeros(len(light), np.float32)
        for dy in range(-1, 2):
            for dx in range(-1, 2):
                if not (dx or dy):
                    continue
                j = main[(pixel + (dy * PX + dx) * step).clip(0, PX * PX - 1)]
                there = j >= 0
                # same facing, and on the plane through the pixel
                off = ((point[j] - point) * n).sum(1) / (h * .01)
                w = there * (n[j] * n).sum(1).clip(0) ** 16 * np.exp(-off * off - (dx * dx + dy * dy) / 4)
                if step > 1:
                    # a shadow's edge stays: once the grain is down, unlike brightness does not mix
                    w *= np.exp(-KEEP * ((lum[j] - lum) / (lum[j] + lum + FLOOR)) ** 2)
                loose += light[j] * there[:, None]
                near += there
                total += light[j] * w[:, None]
                weight += w
        # a sliver that no neighbour resembles (a curled edge) would stay a dot: it takes what is around it
        lone = (weight < 2) & (near > 2) & (step == STEPS[0])
        total[lone], weight[lone] = loose[lone], near[lone]
        light = total / weight[:, None]
    return light


def plate(p, tris, normal, colour, rough):
    """RGBA picture (uint8, PX a side, clear background) of a plant given in z-up metres, rough per vertex."""
    h = float(p[:, 2].max())
    target = Z * h * .5
    eye = np.array((1.28, -2.0, .93)) * h
    look = unit(target - eye)
    right, up = basis(look)
    q = k.query(k.mesh(p, tris))
    # rays are cast in double precision, but shading in single is twice as fast and looks no different
    eye, look, right, up, p, normal, colour, rough = (v.astype(np.float32) for v in (eye, look, right, up, p, normal, colour, rough))
    a, ab, ac = p[tris[:, 0]], p[tris[:, 1]] - p[tris[:, 0]], p[tris[:, 2]] - p[tris[:, 0]]
    flat = unit(np.cross(ab, ac))
    tilt = np.array((1e-3, 0, 1), np.float32)
    step = np.array((.7548776662466927, .5698402909980532))[:, None]

    def surface(face, x, d):
        """Smooth and face normal (turned to where the ray came from: both sides are lit), colour, squared alpha, a point off the face."""
        e, f, g = ab[face], ac[face], x - a[face]
        ee, ef, ff = (e * e).sum(1), (e * f).sum(1), (f * f).sum(1)
        det = np.maximum(ee * ff - ef * ef, 1e-30)
        wb = (ff * (g * e).sum(1) - ef * (g * f).sum(1)) / det
        wc = (ee * (g * f).sum(1) - ef * (g * e).sum(1)) / det
        w = np.stack((1 - wb - wc, wb, wc), 1)[:, :, None]
        corners = tris[face]
        side = (1 - 2 * ((flat[face] * d).sum(1) > 0).astype(np.float32))[:, None]
        ng = flat[face] * side
        return (unit((normal[corners] * w).sum(1)) * side, ng, (colour[corners] * w).sum(1), rough[corners[:, 0]] ** 4,
                x + ng * (h * 1e-4))

    # pixels that the screen box of some triangle reaches: no ray for the others
    screen = np.stack(((p - eye) @ right, -((p - eye) @ up)), 1) / (1.23 * h) * PX + PX / 2
    lo = np.floor(screen[tris].min(1) - FILTER).astype(int).clip(0, PX - 1)
    hi = np.floor(screen[tris].max(1) + FILTER).astype(int).clip(0, PX - 1) + 1
    boxes = np.zeros((PX + 1, PX + 1))
    for y, x, sign in ((lo[:, 1], lo[:, 0], 1), (lo[:, 1], hi[:, 0], -1), (hi[:, 1], lo[:, 0], -1), (hi[:, 1], hi[:, 0], 1)):
        np.add.at(boxes, (y, x), sign)
    at = np.nonzero((boxes.cumsum(0).cumsum(1)[:PX, :PX] > .5).reshape(-1))[0]
    # the visibility rays; kept: the pixel and face of each hit, and where it is
    keys, depths = [], []
    for s in range(GRID * GRID):
        u = (at % PX + .5 + ((s % GRID + .5) / GRID - .5) * FILTER) / PX - .5
        v = (at // PX + .5 + ((s // GRID + .5) / GRID - .5) * FILTER) / PX - .5
        origin = eye + (right * u[:, None] - up * v[:, None]) * (1.23 * h)
        dist, face, x = q.hit(origin, np.broadcast_to(look, origin.shape))
        keep = np.nonzero(np.isfinite(dist))[0]
        keys.append(at[keep] * len(tris) + face[keep])
        depths.append(dist[keep].astype(np.float32))
    parts, keys = keys, np.concatenate(keys)
    depths = np.concatenate(depths)
    # which of the GRID * GRID rays each hit came from
    ray = np.repeat(np.arange(GRID * GRID), np.array([len(k_) for k_ in parts]))
    # a surface is one face in one pixel; its paths start on hits spread over it
    order = np.argsort(keys, kind='stable')
    keys = keys[order]
    start = np.nonzero(np.concatenate((np.array((True,)), keys[1:] != keys[:-1])))[0]
    surfaces, cover = keys[start], np.diff(np.append(start, len(keys)))
    pixel, face = surfaces // len(tris), surfaces % len(tris)
    paths = np.maximum((PATHS * cover + GRID * GRID // 2) // (GRID * GRID), 2)  # a sliver of one path stays a dot
    first = np.cumsum(paths) - paths
    cell = np.searchsorted(at, pixel)
    # how many paths the pixel's earlier surfaces took: their numbers go on
    before = first - first[np.searchsorted(pixel, pixel)]
    table = np.random.default_rng(1).random((6 * (BOUNCES + 2), len(at))).astype(np.float32)
    turns = np.tile(step, (3, 1)).astype(np.float32)

    def trace(lo, hi):
        """Light, albedo, mean point, mean facing and mirrored light of the surfaces lo..hi, summed over their paths."""
        of = np.repeat(np.arange(hi - lo), paths[lo:hi])
        nth = np.arange(len(of)) - (first[lo:hi] - first[lo])[of]
        here = of + lo
        pick = order[start[here] + ((nth + .5) * cover[here] / paths[here]).astype(int)]
        s = ray[pick]
        u = (pixel[here] % PX + .5 + ((s % GRID + .5) / GRID - .5) * FILTER) / PX - .5
        v = (pixel[here] // PX + .5 + ((s // GRID + .5) / GRID - .5) * FILTER) / PX - .5
        x = eye + (right * u[:, None] - up * v[:, None]) * (1.23 * h) + look * depths[pick][:, None]
        x, d = x.astype(np.float32), np.broadcast_to(look, x.shape)
        # a low-discrepancy sequence per pixel, shifted at random: far less grain
        number, column = before[here] + nth, cell[here]

        def draws(row, path):
            """Six numbers in 0..1 for each of the paths."""
            return (table[row:row + 6][:, column[path]] + number[path] * turns) % 1

        def total(values, path):
            """values of the paths, summed per surface."""
            return np.stack([np.bincount(of[path], values[:, c], hi - lo) for c in range(values.shape[1])], 1)

        path, hit_face = np.arange(len(of)), face[here]
        through = np.ones((len(of), 3), np.float32)
        light = np.zeros((hi - lo, 3))
        for depth in range(BOUNCES + 1):
            n, ng, col, alpha2, x = surface(hit_face, x, d)
            draw = draws(6 * depth, path)
            light += total(through * direct(q, x, n, -d, col, alpha2, h, draw[:4]), path)
            if not depth:
                albedo, point, facing = total(col * .96, path), total(x, path), total(n, path)
                # what the leaves around mirror into this one, not tinted by its dark colour: one bounce off a GGX facet
                more = draws(6 * (BOUNCES + 1), path)
                cos2 = (1 - more[4]) / (1 + (alpha2 - 1) * more[4])
                t = unit(np.cross(n, tilt))
                across = t * np.cos(more[5] * math.tau)[:, None] + np.cross(n, t) * np.sin(more[5] * math.tau)[:, None]
                half = n * np.sqrt(cos2)[:, None] + across * np.sqrt(1 - cos2)[:, None]
                vh = -(d * half).sum(1)
                l = d + half * (2 * vh)[:, None]
                nl, nv = (n * l).sum(1), (-(n * d).sum(1)).clip(.05)
                dist, other, hit = q.hit(x, l)
                k2 = np.nonzero(np.isfinite(dist) & (nl > 0) & (vh > 0) & ((l * ng).sum(1) > 0))[0]
                fresnel = .04 + .96 * (1 - vh[k2].clip(0, 1)) ** 5
                carried = fresnel * masking(nl[k2], alpha2[k2]) * masking(nv[k2], alpha2[k2]) * vh[k2] / (nv[k2] * np.sqrt(cos2[k2]))
                m, _, tone, soft, y = surface(other[k2], hit[k2].astype(np.float32), l[k2])
                gloss = total(carried.clip(0, 1)[:, None] * direct(q, y, m, -l[k2], tone, soft, h, more[:4, k2]), k2)
            if depth == BOUNCES:
                break
            # cosine-weighted bounce off the diffuse colour
            z, turn = draw[4] * 2 - 1, draw[5] * math.tau
            flat_r = np.sqrt(1 - z * z)
            d = unit(n + np.stack((flat_r * np.cos(turn), flat_r * np.sin(turn), z), 1))
            dist, hit_face, hit = q.hit(x, d)
            keep = np.nonzero(np.isfinite(dist) & ((d * ng).sum(1) > 0))[0]
            through = (through * col * .96)[keep]
            path, hit_face, x, d = path[keep], hit_face[keep], hit[keep].astype(np.float32), d[keep]
        return light, albedo, point, facing, gloss

    # surfaces in runs of about CHUNK paths, which bounds the memory
    cuts = np.unique(np.append(np.searchsorted(first, np.arange(0, first[-1] + 1, CHUNK)), len(surfaces)))
    light, albedo, point, facing, gloss = (np.concatenate(part) for part in zip(*[trace(lo, hi) for lo, hi in zip(cuts[:-1], cuts[1:])]))
    share = 1 / paths[:, None]
    albedo = np.maximum(albedo * share, 1e-4)
    main = np.full(PX * PX, -1)
    by_cover = np.argsort(cover, kind='stable')
    main[pixel[by_cover]] = by_cover
    # smoothed without the surface colour, which stays sharp
    smooth = denoise(np.concatenate((light * share / albedo, gloss * share), 1), pixel, main, point * share, unit(facing), h)
    rgb = smooth[:, :3] * albedo + smooth[:, 3:]
    count = np.bincount(pixel, cover, PX * PX)
    seen = np.stack([np.bincount(pixel, rgb[:, c] * cover, PX * PX) for c in range(3)], 1)
    used = np.nonzero(count)[0]
    out = np.zeros((PX * PX, 4))
    out[used, :3] = agx(EXPOSURE * seen[used] / count[used, None])
    out[:, 3] = count / (GRID * GRID)
    out = out.reshape(PX, PX, 4)
    return (out * 255 + .5).astype(np.uint8)
