"""The second bake of the full sovereign model (tideborn tools/beautify_assets.py, build_sovereign): occlusion, warm tops and
moss in the vertex colours, then area-weighted normals. It ran on the first export read back, where every flat face was an
island and a smooth piece was split along its colour borders: curvature and normals stop there. That is what keeps the
stones' chamfers crisp."""
import numpy as np

import kiln as k

STONE = .38, .34, .65, .12, 42  # ground_ao, cavity, moss, warm_top, sharp angle
LOOK = {'WatchStone': STONE, 'Lintel': STONE, 'SunRelief': (.15, .38, .12, .18, 44), 'Shawl': (.18, .30, 0, .10, 68),
        'Mantle': (.18, .30, 0, .10, 68), 'Hairfall': (.22, .25, 0, .14, 68), 'Crest': (.22, .25, 0, .14, 68)}
SPIRIT = .14, .24, 0, .12, 58
MOSS = (np.array([0x4A, 0x66, 0x38]) / 255) ** 2.2  # a linear colour, but the tool mixed it into sRGB bytes: very dark


def bytes_of(c):
    """Blender hands scripts a byte colour layer as raw sRGB, so the whole bake is arithmetic on encoded values."""
    c = np.round(c * 65535) % 65536 / 65535  # the first export wraps linear colours above 1: the herald's pupils are that
    return np.round(np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 0) ** (1 / 2.4) - .055) * 255) / 255


def linear(c):
    c = np.round(np.clip(c, 0, 1) * 255) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def unit(a):
    return a / np.maximum(np.linalg.norm(a, axis=1), 1e-20)[:, None]


def split(*columns):
    """Index of each distinct row, and the first row that has it."""
    _, first, index = np.unique(np.column_stack(columns), axis=0, return_index=True, return_inverse=True)
    return first, index.ravel()


def weather(mesh, island, label):
    """mesh with a 'col' per face; island: the flat polygon of each face, None for a smooth piece."""
    ground_ao, cavity, moss, warm, sharp = LOOK.get(label, SPIRIT)
    v, f = mesh.v.round(7), mesh.f  # an orb's pole ring is 1e-17 wide: collapse it, or its slivers get random normals
    corner = f.ravel()
    colour = bytes_of(mesh['col'].repeat(3, 0))
    cross = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    face = unit(cross)
    first, at = split(corner, colour if island is None else island.repeat(3))
    points, tri = v[corner[first]], at.reshape(-1, 3)

    # the point normal (corner-angle weighted) and curvature: how far the neighbours lie below it
    vn = np.zeros_like(points)
    for c in range(3):
        a, b = (unit(points[tri[:, (c + s) % 3]] - points[tri[:, c]]) for s in (1, 2))
        np.add.at(vn, tri[:, c], face * np.arccos(np.clip((a * b).sum(1), -1, 1))[:, None])
    vn = unit(vn)
    ends = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    edges = np.unique(np.sort(ends, axis=1), axis=0)
    acc, count = np.zeros(len(points)), np.zeros(len(points))
    for a, b in (edges.T, edges.T[::-1]):
        d = points[b] - points[a]
        long = np.linalg.norm(d, axis=1) > 1e-5
        np.add.at(acc, a[long], -(vn[a[long]] * unit(d[long])).sum(1))
        np.add.at(count, a[long], 1)
    curve = np.clip(acc / np.maximum(count, 1), -.8, .8)

    x, y, z = points[at].T
    low = points[:, 2].min()
    h = (z - low) / max(.05, points[:, 2].max() - low)
    cv, up = curve[at], np.clip(face[:, 2].repeat(3) * .6 + vn[at, 2] * .4, -1, 1)
    mult = ((1 - ground_ao * (1 - np.minimum(1, h * 3.2)) ** 2) * (1 + cv * cavity) * (.86 + .16 * (up * .5 + .5))
            * (.96 + .06 * np.sin(x * 4.3 + y * 3.7) * np.cos(z * 3.1)))
    out = colour * np.clip(mult, .32, 1.18)[:, None]
    tint = np.where(up > .25, (up - .25) * warm * (.4 + .6 * h), 0)
    out *= 1 + tint[:, None] * (1.1, .6, -.3)
    if moss:
        noise = .5 + .5 * np.sin(x * 2.9 + 1.1) * np.cos(y * 3.3 - .7) * np.sin(z * 2.1 + .4)
        mask = np.maximum(0, (up - .15) * 1.2) * (.45 + .55 * np.maximum(0, -cv * 2.2) + .5 * np.maximum(0, 1 - h * 2.8)) * noise
        amount = np.minimum(.55, mask * moss)[:, None]
        out = out * (1 - amount) + MOSS * amount
    out = linear(out)

    # area-weighted normals over each smooth fan: corners joined across edges flatter than `sharp`
    n = len(tri)
    a, b = np.arange(3 * n), np.arange(3 * n).reshape(n, 3)[:, [1, 2, 0]].ravel()  # the two corners of each half edge
    ends = np.sort(np.column_stack([at[a], at[b]]), axis=1)
    key = ends[:, 0] * len(points) + ends[:, 1]
    order = np.argsort(key, kind='stable')
    same = key[order[1:]] == key[order[:-1]]
    pair = same & ~np.r_[False, same[:-1]] & ~np.r_[same[1:], False]  # edges with exactly two faces
    one, two = order[:-1][pair], order[1:][pair]
    soft = (face[one // 3] * face[two // 3]).sum(1) > np.cos(np.radians(sharp))
    if sharp > 60:  # Blender's angle to a collapsed face
        soft |= (np.linalg.norm(cross[one // 3], axis=1) < 1e-12) | (np.linalg.norm(cross[two // 3], axis=1) < 1e-12)
    one, two = one[soft], two[soft]
    flip = at[a[one]] != at[a[two]]
    link = np.concatenate([np.column_stack([a[one], np.where(flip, b[two], a[two])]),
                           np.column_stack([b[one], np.where(flip, a[two], b[two])])])
    fan = np.arange(3 * n)
    while True:
        joined = fan.copy()
        for i, j in (link.T, link.T[::-1]):
            np.minimum.at(joined, i, fan[j])
        joined = joined[joined]
        if (joined == fan).all():
            break
        fan = joined
    total = np.zeros((3 * n, 3))
    np.add.at(total, fan, cross.repeat(3, 0))
    normal = total[fan]
    for other in (vn[at], points[at], (0, 0, 1)):  # a point with only collapsed faces: Blender falls back to its position
        normal = np.where(np.linalg.norm(normal, axis=1)[:, None] > 1e-9, normal, other)
    normal = unit(normal)

    first, index = split(points[at].round(5), normal.round(4), out.round(6))
    result = k.mesh(points[at[first]], index.reshape(-1, 3), col=out[first])
    result['normal'] = normal[first]
    return result
