"""Geometry half of the crocodile (tideborn tools/forge/crocodile.py): weld the source, straighten and lengthen the curled
tail, lengthen the snout, flatten the belly, find the landmarks, paint the vertex colour, lay out the 23 bones, weight them.
Authoring space: metres, z up, snout to -y, left is +x."""
import heapq

import numpy as np
import kiln as k

SRC = 'source/crocodile-source.glb'
LENGTH = 3.4          # snout to tail tip, metres
TAIL_K = 1.32         # the source tail is about a third of the body, a real one about half
SNOUT_K, SNOUT_TAPER = 1.32, 0.2
BELLY_K = 0.78        # belly bulge below the body midline kept at this fraction
LEGS = ('FrontL', 'FrontR', 'HindL', 'HindR')
HEAT = 4.0            # pull of a vertex to its nearest bone, over distance squared (fitted to the shipped skin)


def smooth(x, a, b):
    t = np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def normals(P, F):
    """Angle-weighted vertex normals."""
    a, b, c = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]
    fn = unit(np.cross(b - a, c - a))
    N = np.zeros_like(P)
    for i, (u, v) in enumerate(((b - a, c - a), (c - b, a - b), (a - c, b - c))):
        ang = np.arccos(np.clip((unit(u) * unit(v)).sum(1), -1, 1))
        np.add.at(N, F[:, i], fn * ang[:, None])
    return unit(N)


# ---------- reshape ----------

def centerline(P, start, d, step=0.035, r=0.24):
    pts, c = [start], start
    for _ in range(90):
        p = c + d * step
        rel = P - p
        along = rel @ d
        lat = np.linalg.norm(rel - np.outer(along, d), axis=1)
        sel = (np.abs(along) < step * 0.6) & (lat < r)
        if sel.sum() < 12:
            break
        cn = P[sel].mean(0)
        nd = cn - c
        d = 0.5 * d + 0.5 * nd / np.linalg.norm(nd)
        d = d / np.linalg.norm(d)
        c = cn
        pts.append(c)
    pts = np.array(pts)
    k.check(len(pts) >= 8, f'tail centreline has {len(pts)} points; the source changed')
    sm = pts.copy()
    sm[1:-1] = (pts[:-2] + 2 * pts[1:-1] + pts[2:]) / 4
    return sm


def unbend_tail(P, y0):
    """Straighten the curled tail along +y from y0 and lengthen it by TAIL_K (ramped in over the first 0.12 units)."""
    tor = P[(np.abs(P[:, 0]) < 0.12) & (np.abs(P[:, 1] - y0) < 0.03)]
    c0 = np.array([0.0, y0, (tor[:, 2].min() + tor[:, 2].max()) / 2])
    C = centerline(P, c0, np.array([0.0, 1.0, 0.0]))
    A, B = C[:-1], C[1:]
    seg = B - A
    L = np.linalg.norm(seg, axis=1)
    T = seg / L[:, None]
    cum = np.concatenate([[0], np.cumsum(L)])[:-1]
    rel = P[:, None, :] - A[None]
    t = np.einsum('nmk,mk->nm', rel, seg) / (L * L)
    t[:, :-1] = np.clip(t[:, :-1], 0, 1)
    t[:, -1] = np.maximum(t[:, -1], 0)
    t[:, 0] = np.clip(t[:, 0], -1, 1)
    near = A[None] + t[..., None] * seg[None]
    dist = np.linalg.norm(P[:, None, :] - near, axis=2)
    m = dist.argmin(1)
    idx = np.arange(len(P))
    tt, dd = t[idx, m], dist[idx, m]
    s = cum[m] + tt * L[m]
    tail = (s > 0) & (dd < 0.25)
    prv, nxt = T[np.maximum(m - 1, 0)], T[np.minimum(m + 1, len(T) - 1)]
    lo = tt < 0.5
    w = np.where(lo, 0.5 + tt, tt - 0.5)[:, None]
    tan = unit(np.where(lo[:, None], (1 - w) * prv + w * T[m], (1 - w) * T[m] + w * nxt))
    nrm = unit(np.cross(np.array([0.0, 0.0, 1.0]), tan))
    bin_ = np.cross(tan, nrm)
    r = P - (A[m] + tt[:, None] * seg[m])
    a, h, e = (r * nrm).sum(1), (r * bin_).sum(1), (r * tan).sum(1)
    ramp = 0.12
    s2 = np.where(s < ramp, s + (TAIL_K - 1) * s * s / (2 * ramp), s * TAIL_K - (TAIL_K - 1) * ramp / 2)
    out = P.copy()
    q = np.stack([-a, s2 + e, h], 1) + c0  # straight frame: tangent +y, lateral -x, up +z
    out[tail] = q[tail]
    return out


def reshape(P):
    """Source units in and out: centred on x, tail straight, snout longer and narrower, belly flatter."""
    torso = P[np.abs(P[:, 1]) < 0.1]
    P = P - np.array([(torso[:, 0].min() + torso[:, 0].max()) / 2, 0.0, 0.0])
    P = unbend_tail(P, 0.42)
    ytip, ys = P[:, 1].min(), -0.74
    sn = P[:, 1] < ys
    t = np.clip((ys - P[:, 1]) / (ys - ytip), 0, 1)
    P[sn, 0] *= 1 - SNOUT_TAPER * t[sn]
    P[sn, 1] = ys + (P[sn, 1] - ys) * SNOUT_K
    mid = (P[:, 1] > -0.62) & (P[:, 1] < 0.45)
    zc = np.median(P[mid & (np.abs(P[:, 0]) < 0.1), 2])
    w = (1 - smooth(np.abs(P[:, 0]), 0.2, 0.34)) * smooth(P[:, 1], -0.68, -0.55) * (1 - smooth(P[:, 1], 0.35, 0.5))
    below = P[:, 2] < zc
    P[below, 2] -= w[below] * (P[below, 2] - zc) * (1 - BELLY_K)
    return P


# ---------- landmarks (metres; U = metres per source unit scales the thresholds) ----------

def mouth_gap(P, N, head, U):
    """The mouth's gap line z(y) from centre slices of the head: the widest z interval with an up-facing surface (tongue)
    below and a down-facing one (palate) above. Returns (a, b, y_hinge, gap at the tip)."""
    ytip = P[:, 1].min()
    ys, zs, gs = [], [], []
    for y in np.linspace(ytip + 0.03 * U, ytip + 0.5 * U, 40):
        sel = head & (np.abs(P[:, 1] - y) < 0.012 * U) & (np.abs(P[:, 0]) < 0.06 * U)
        if sel.sum() < 6:
            continue
        o = np.argsort(P[sel, 2])
        z, nz = P[sel, 2][o], N[sel, 2][o]
        best, mid = 0.0, np.nan
        for i in range(len(z) - 1):
            if nz[i] > 0.2 and nz[i + 1] < -0.2 and z[i + 1] - z[i] > best:
                best, mid = z[i + 1] - z[i], (z[i] + z[i + 1]) / 2
        ys.append(y)
        gs.append(best if best > 0.02 * U else 0.0)
        zs.append(mid)
    ys, zs, gs = np.array(ys), np.array(zs), np.array(gs)
    ok = gs > 0
    k.check(ok.sum() >= 6, f'mouth gap found in {ok.sum()} slices; want an open mouth in the source')
    b, a = np.polyfit(ys[ok], zs[ok], 1)
    closed = ys[(~ok) & (ys > ys[ok].min())]
    yh = closed.min() if len(closed) else ys[ok].max()
    return float(a), float(b), float(yh), float(np.median(gs[ok][:4]))


def legs_of(P, ysh, yhip, U):
    out = {}
    for name, side, lo, hi in (('FrontL', 1, ysh - 0.28 * U, ysh + 0.3 * U), ('FrontR', -1, ysh - 0.28 * U, ysh + 0.3 * U),
                               ('HindL', 1, yhip - 0.3 * U, yhip + 0.3 * U), ('HindR', -1, yhip - 0.3 * U, yhip + 0.3 * U)):
        leg = P[(P[:, 1] > lo) & (P[:, 1] < hi) & (side * P[:, 0] > 0.34 * U)]
        ll = side * leg[:, 0]
        zmin = leg[:, 2].min()
        foot = leg[leg[:, 2] < zmin + 0.09 * U]
        fl = side * foot[:, 0]
        wl = np.percentile(fl, 8)
        wrist = foot[np.abs(fl - wl) < 0.04 * U]
        W = np.array([side * wl, wrist[:, 1].mean(), zmin + 0.07 * U])
        dist = np.linalg.norm(foot - W, axis=1)
        toe = foot[dist > np.percentile(dist, 70)].mean(0)
        toe[2] = zmin + 0.035 * U
        band = P[(P[:, 1] > lo) & (P[:, 1] < hi) & (np.abs(side * P[:, 0] - 0.4 * U) < 0.03 * U)]
        S = np.array([side * 0.24 * U, band[:, 1].mean(), band[:, 2].mean()])
        eb = leg[np.abs(ll - (0.42 * U + 0.6 * (wl - 0.42 * U))) < 0.035 * U]
        E = eb.mean(0)
        E[2] = 0.5 * (E[2] + eb[:, 2].max() - 0.06 * U)
        out[name] = (S, E, W, toe)
    return out


def landmarks(P, N, yhip, U):
    """Joint positions from the reshaped mesh; shoulders are at y = 0."""
    ysh = 0.0
    mid = np.abs(P[:, 0]) < 0.1 * U

    def zc(y, w=0.04):
        s = P[mid & (np.abs(P[:, 1] - y) < w * U)][:, 2]
        return float((s.min() + s.max()) / 2)
    ytip, ytail = float(P[:, 1].min()), float(P[:, 1].max())
    head = (P[:, 1] < ysh - 0.15 * U) & (np.abs(P[:, 0]) < 0.2 * U)
    a, b, yh, gtip = mouth_gap(P, N, head, U)
    torso = P[mid & (P[:, 1] > ysh) & (P[:, 1] < yhip)]
    yg = np.linspace(ytip, ytail, 160)
    zg = np.array([zc(y, 0.03) if (mid & (np.abs(P[:, 1] - y) < 0.03 * U)).sum() > 3 else np.nan for y in yg])
    ok = ~np.isnan(zg)
    return {'ytip': ytip, 'ytail': ytail, 'ysh': ysh, 'yhip': yhip, 'gap': (a, b), 'yhinge': yh, 'gtip': gtip, 'U': U,
            'legs': legs_of(P, ysh, yhip, U), 'belly': float(torso[:, 2].min()), 'back': float(torso[:, 2].max()),
            'zc': zc, 'zline': (yg, np.interp(yg, yg[ok], zg[ok])), 'head': head}


# ---------- colour ----------

def halfgap(P, J):
    """Half the mouth opening at each vertex's y: the tip gap closing linearly to nothing at the hinge."""
    return 0.5 * J['gtip'] * np.clip((J['yhinge'] - P[:, 1]) / (J['yhinge'] - J['ytip']), 0, 1)


def paint(P, N, J):
    """Olive-grey back to pale belly (C. acutus), dark tail bands, mouth and teeth white: a vertex colour over the texture."""
    U = J['U']
    zc = np.interp(P[:, 1], *J['zline'])
    up = np.clip(0.55 * N[:, 2] + 0.45 * np.tanh((P[:, 2] - zc) / (0.08 * U)), -1, 1)
    dorsal = np.array([0.23, 0.235, 0.165])
    flank = np.array([0.50, 0.49, 0.36])
    belly = np.array([0.98, 0.95, 0.80])
    t1 = smooth(up, -0.45, 0.05)[:, None]
    t2 = smooth(up, 0.05, 0.55)[:, None]
    col = belly * (1 - t1) + flank * t1
    col = col * (1 - t2) + dorsal * t2
    tail = P[:, 1] > J['yhip'] + 0.25 * U
    band = 0.5 + 0.5 * np.sin((P[:, 1] - J['yhip']) / 0.3 * 2 * np.pi)
    dark = np.where(tail, 1 - 0.45 * smooth(band, 0.55, 0.8) * t2[:, 0], 1.0)
    mott = 1 - 0.12 * (0.5 + 0.5 * np.sin(P[:, 0] * 28 + np.sin(P[:, 1] * 16) * 2.3) * np.sin(P[:, 1] * 25)) * t2[:, 0]
    col *= (dark * mott)[:, None]
    # mouth interior (palate faces down above the gap line, tongue faces up below it) and every tooth stay white
    a, b = J['gap']
    zg = a + b * P[:, 1]
    inside = J['head'] & (P[:, 1] < J['yhinge'] + 0.02 * U) & (np.abs(P[:, 2] - zg) < 0.11 * U)
    mouth = inside & (((N[:, 2] < -0.25) & (P[:, 2] > zg - 0.01 * U)) | ((N[:, 2] > 0.25) & (P[:, 2] < zg + 0.01 * U)))
    mouth &= np.abs(P[:, 0]) < 0.17 * U
    lips = J['head'] & (P[:, 1] < J['yhinge']) & (np.abs(P[:, 2] - zg) < 0.92 * halfgap(P, J))
    col[mouth | lips] = 1.0
    return col


# ---------- rig ----------

def bones_of(J):
    """{name: (head, tail, parent)} of the 23 bones."""
    zc, U = J['zc'], J['U']
    ysh, yhip, ytip, ytail = J['ysh'], J['yhip'], J['ytip'], J['ytail']
    a, b = J['gap']
    V = lambda x, y, z: np.array([x, y, z], dtype=np.float64)  # noqa: E731
    y1, y2 = yhip + (ysh - yhip) / 3, yhip + 2 * (ysh - yhip) / 3
    yskull = J['yhinge'] + 0.1 * U
    zh = zc(yskull + 0.02 * U) + 0.02 * U
    out = {
        'Hips': (V(0, yhip, zc(yhip)), V(0, y1, zc(y1)), None),
        'Spine': (V(0, y1, zc(y1)), V(0, y2, zc(y2)), 'Hips'),
        'Chest': (V(0, y2, zc(y2)), V(0, ysh, zc(ysh)), 'Spine'),
        'Neck': (V(0, ysh, zc(ysh)), V(0, yskull, zh), 'Chest'),
        'Head': (V(0, yskull, zh), V(0, ytip + 0.02 * U, a + b * (ytip + 0.02 * U) + J['gtip'] * 0.5), 'Neck'),
        'Jaw': (V(0, J['yhinge'] + 0.02 * U, a + b * J['yhinge'] - 0.01 * U),
                V(0, ytip + 0.03 * U, a + b * (ytip + 0.03 * U) - J['gtip'] * 0.5 - 0.02 * U), 'Head'),
    }
    ts = np.linspace(yhip, ytail - 0.03 * U, 6)
    prev = 'Hips'
    for i in range(5):
        out[f'Tail{i + 1}'] = (V(0, ts[i], zc(ts[i], 0.05)), V(0, ts[i + 1], zc(ts[i + 1], 0.05)), prev)
        prev = f'Tail{i + 1}'
    for leg, (S, E, W, toe) in J['legs'].items():
        out[leg + 'Upper'] = (S, E, 'Chest' if leg.startswith('Front') else 'Hips')
        out[leg + 'Lower'] = (E, W, leg + 'Upper')
        out[leg + 'Foot'] = (W, toe, leg + 'Lower')
    return out


def jaw_side(P, F, J):
    """True for the lower jaw. The mesh is one closed surface with the teeth fused to the gums, so a plane cut would split a
    tooth that crosses the gap line: each vertex between the lips joins whichever jaw is nearer along the surface."""
    U = J['U']
    a, b = J['gap']
    zg = a + b * P[:, 1]
    hg = halfgap(P, J)
    front = J['head'] & (P[:, 1] < J['yhinge'])
    up = front & (P[:, 2] > zg + hg + 0.02 * U)
    lo = front & (P[:, 2] < zg - hg - 0.02 * U)
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    e = e[J['head'][e[:, 0]] & J['head'][e[:, 1]] & (e[:, 0] < e[:, 1])]  # closed surface: each edge once
    length = np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1)
    nb = {}
    for (i, j), w in zip(e.tolist(), length.tolist()):
        nb.setdefault(i, []).append((j, w))
        nb.setdefault(j, []).append((i, w))
    lower = P[:, 2] < zg
    heap = [(0.0, i, bool(lo[i])) for i in np.nonzero(up | lo)[0].tolist()]
    heapq.heapify(heap)
    seen = set()
    while heap:
        d, i, side = heapq.heappop(heap)
        if i in seen:
            continue
        seen.add(i)
        if front[i]:
            lower[i] = side
        for j, w in nb.get(i, ()):
            if j not in seen:
                heapq.heappush(heap, (d + w, j, side))
    return lower


def heat_weights(P, F, N, segs):
    """Bone heat (Baran and Popovic 2007): each vertex is pulled to its nearest bone and the pull diffuses over the surface.
    A bone lying to the side of the vertex normal, or outside it, counts as farther than one straight beneath the skin: with
    plain distance the hind toes follow the shin. Returns n x bones."""
    n, nb = len(P), len(segs)
    dist = np.empty((n, nb))
    for c, (h, t) in enumerate(segs):
        d = t - h
        away = P - (h + np.clip((P - h) @ d / (d @ d), 0, 1)[:, None] * d)
        far = np.linalg.norm(away, axis=1)
        dist[:, c] = far * 2 / (1.001 + (away * N).sum(1) / np.maximum(far, 1e-9))
    near = dist.min(1)
    pull = dist <= near[:, None] * 1.0001
    count = pull.sum(1)
    pull = pull / count[:, None]
    # cotangent Laplacian and vertex areas
    I, Jx, W = [], [], []
    area = np.zeros(n)
    for c in range(3):
        o, i, j = F[:, c], F[:, (c + 1) % 3], F[:, (c + 2) % 3]
        u, v = P[i] - P[o], P[j] - P[o]
        cr = np.linalg.norm(np.cross(u, v), axis=1)
        cot = np.clip((u * v).sum(1) / np.maximum(cr, 1e-12), -1e4, 1e4) * 0.5  # signed: that keeps the matrix definite
        np.add.at(area, o, cr / 6)
        I += [i, j]
        Jx += [j, i]
        W += [cot, cot]
    I, Jx, W = np.concatenate(I), np.concatenate(Jx), np.concatenate(W)
    H = HEAT * count / np.maximum(near, 0.01) ** 2 * area
    diag = np.bincount(I, weights=W, minlength=n) + H

    def mul(x):
        return diag[:, None] * x - np.stack([np.bincount(I, weights=W * x[Jx, c], minlength=n) for c in range(nb)], 1)
    rhs = H[:, None] * pull
    x = pull.copy()
    r = rhs - mul(x)
    z = r / diag[:, None]
    p = z.copy()
    rz = (r * z).sum(0)
    for _ in range(300):
        Ap = mul(p)
        al = rz / np.maximum((p * Ap).sum(0), 1e-30)
        x += al * p
        r -= al * Ap
        z = r / diag[:, None]
        new = (r * z).sum(0)
        if np.sqrt((r * r).sum(0)).max() < 1e-6:
            break
        p = z + (new / np.maximum(rz, 1e-30)) * p
        rz = new
    x = np.clip(x, 0.0, 1.0)
    return np.where(x < 0.05, np.maximum(x - 0.025, 0) * 2, x)  # fade out faint influences


def skin(P, F, N, J, bones):
    """n x 23 weights: heat, then the lower jaw masked to Jaw, four influences."""
    U = J['U']
    names = list(bones)
    col = {b: i for i, b in enumerate(names)}
    Wt = heat_weights(P, F, N, [(bones[b][0], bones[b][1]) for b in names])
    a, b = J['gap']
    yh = J['yhinge']
    lower = jaw_side(P, F, J)
    head = J['head']
    m = np.where(head & lower, 1 - smooth(P[:, 1], yh - 0.01 * U, yh + 0.07 * U), 0.0)
    m[head & lower & (P[:, 1] < yh - 0.01 * U)] = 1.0
    front = (P[:, 1] < yh - 0.03 * U) & head
    Wt[front, :] = 0.0
    Wt[front, col['Head']] = 1.0
    Wt[:, col['Jaw']] = 0.0
    Wt *= (1 - m)[:, None] / np.maximum(Wt.sum(1), 1e-9)[:, None]
    Wt[:, col['Jaw']] = m
    order = np.argsort(-Wt, axis=1, kind='stable')[:, :4]
    keep = np.zeros(Wt.shape, bool)
    np.put_along_axis(keep, order, True, axis=1)
    Wt = np.where(keep & (Wt > 1e-4), Wt, 0.0)
    return Wt / Wt.sum(1)[:, None]


# ---------- the whole model ----------

def load():
    """The source scene and its mesh reshaped, scaled and welded: (scene, P, F, uv per corner, J)."""
    s = k.load(SRC)
    w = s.nodes[0].mesh.weld(1e-5)  # exact UV-seam splits only
    P, F = w.v.astype(np.float64), w.f.astype(np.int64)
    k.check(len(P) == 9719, f'{len(P)} welded verts; the port was tuned on 9719 (one closed surface)')
    P = reshape(P)
    ysh0 = np.median(P[(P[:, 0] > 0.4) & (P[:, 1] < 0)][:, 1])
    yhip0 = np.median(P[(P[:, 0] > 0.4) & (P[:, 1] > 0) & (P[:, 1] < 0.7)][:, 1])
    U = float(LENGTH / np.ptp(P[:, 1]))
    P = (P - np.array([0.0, ysh0, 0.0])) * U  # shoulders at the origin
    P[:, 2] -= P[:, 2].min()
    return s, P, F, w['uv'], landmarks(P, normals(P, F), float((yhip0 - ysh0) * U), U)
