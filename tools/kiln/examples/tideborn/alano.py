"""Alano espanol, the 1495 Hispaniola war dog (tideborn tools/forge/alano.py): a metaball sculpt from a joint and radius
list -> remesh, smooth, painted brindle -> 14k with a cut mouth, iron collar and canines -> 24 bones, heat weights, clips
keyed from IK targets -> alano.glb, alano-lod.glb, alano.meta.json.

  cd examples/tideborn && kiln run alano.py && kiln eval - < alano.py      (the second adds the triangle counts to the meta)
"""
import json
import math

import numpy as np
import kiln as k

FPS = 30
TRIS = (14000, 3500)
SOURCE_NOTE = 'Tideborn metaball sculpt (no third-party input) from the X hound joint and radius list, ported by hand'

# ---------------------------------------------------------------- data, in X's frame: Y up, -Z forward, left side at -x
SC = 0.732  # X units -> metres; withers land at 0.62 m
TH = 0.6    # metaball threshold
J = dict(pelvis=(0, .66, .36), lumbar=(0, .655, .08), thorax=(0, .63, -.20), neckb=(0, .70, -.40), headb=(0, .83, -.60),
         nose=(0, .82, -.905), jawh=(0, .80, -.66), chin=(0, .78, -.865),
         tail=[(0, .70, .55), (0, .655, .66), (0, .575, .755), (0, .495, .83), (0, .43, .89)],
         sh=(-.125, .60, -.30), el=(-.13, .385, -.21), wr=(-.125, .115, -.245), toe=(-.125, .022, -.31),
         hip=(-.105, .62, .40), st=(-.125, .40, .31), hk=(-.118, .20, .505), pj=(-.118, .05, .468), ht=(-.118, .018, .39))
R = dict(fu=(.11, .075), fl=(.066, .049), fp=(.045, .045), hu=(.13, .074), hl=(.066, .038), hm=(.033, .031), hp=(.034, .038),
         tail=[.046, .036, .027, .019, .012])
DV = (0, -.085, .075)  # the head rides low and close on a short bull neck
MOUTH = dict(hinge_z=-.585, corner_z=-.615, y_back=.722, y_front=.708, z_front=-.83)  # shifted X frame
LIP_DROP = .013  # metres the lips part below the painted line, where the shipped dog's do


def B(p):
    """X frame -> metres, z up, front -y."""
    return np.array([-p[0], p[2], p[1]]) * SC


def to_x(P):
    return np.stack([-P[:, 0], P[:, 2], P[:, 1]], 1)


def sculpt():
    """[(centre, radii) | (a, b, r0, r1)] with blend k, in X units."""
    ells, cones = [], []

    def ell(c, r, k_=.03, m=False, head=False):
        r = r if isinstance(r, tuple) else (r, r, r)
        for sx in ((1, -1) if m else (1,)):
            ells.append(((c[0] * sx, c[1] + DV[1] * head, c[2] + DV[2] * head), r, k_))

    def cone(a, b, r0, r1, k_=.03, m=False, head=False):
        d = np.array(DV) * head
        for sx in ((1, -1) if m else (1,)):
            cones.append((np.array(a) * (sx, 1, 1) + d, np.array(b) * (sx, 1, 1) + d, r0, r1, k_))

    ell((0, .595, -.20), (.192, .228, .275), .06)
    ell((-.11, .645, -.29), (.07, .125, .10), .05, m=True)     # shoulder blades
    ell((0, .485, -.33), (.105, .10, .09), .05)                # deep brisket
    ell((-.105, .50, -.27), (.068, .11, .088), .04, m=True)    # triceps over the elbow
    cone((0, .64, -.02), (0, .665, .30), .14, .125, .07)
    ell((0, .55, -.02), (.13, .09, .16), .06)                  # rib cage tuck into the loin
    ell((0, .655, .38), (.145, .14, .17), .06)
    ell((-.105, .57, .40), (.088, .14, .13), .05, m=True)      # haunch
    ell((-.105, .48, .43), (.06, .09, .09), .04, m=True)       # second thigh
    cone((0, .69, -.38), (0, .755, -.535), .158, .132, .06)
    ell((0, .625, -.44), (.085, .075, .085), .05)              # dewlap
    ell((0, .868, -.68), (.106, .078, .102), .04, head=True)                    # broad flat skull
    ell((-.058, .86, -.66), (.045, .05, .06), .03, m=True, head=True)           # cheek muscles
    ell((0, .838, -.825), (.07, .054, .08), .03, head=True)                     # broad short muzzle
    ell((-.05, .822, -.745), (.048, .05, .06), .03, m=True, head=True)          # flews
    ell((-.042, .902, -.738), (.034, .024, .028), .02, m=True, head=True)       # brow over a marked stop
    ell((0, .848, -.905), (.028, .022, .018), .012, head=True)                  # nose
    cone((-.072, .925, -.648), (-.092, 1.0, -.632), .026, .012, .012, m=True, head=True)  # cropped ears
    cone((0, .792, -.71), (0, .785, -.86), .038, .03, .02, head=True)           # lower jaw
    cone(J['sh'], J['el'], *R['fu'], m=True)
    cone(J['el'], J['wr'], *R['fl'], m=True)
    cone(J['wr'], J['toe'], *R['fp'], k_=.02, m=True)
    cone(J['hip'], J['st'], *R['hu'], k_=.045, m=True)
    cone(J['st'], J['hk'], *R['hl'], m=True)
    cone(J['hk'], J['pj'], *R['hm'], k_=.02, m=True)
    cone(J['pj'], J['ht'], *R['hp'], k_=.02, m=True)
    for tip in (J['toe'], J['ht']):
        for i in range(4):
            u = i - 1.5
            ell((tip[0] + u * .023, tip[1] + .007, tip[2] - .012 + abs(u) * .012), (.021, .019, .03), .008, m=True)
    t = J['tail']
    for i in range(len(t) - 1):
        cone(t[i], t[i + 1], R['tail'][i], R['tail'][i + 1])
    return ells, cones


# ---------------------------------------------------------------- the metaball field: each element is s (1 - d^2 / R^2)^3
def stiff_ell(k_, r):
    """Stiffness and surface factor c (surface at c * radius) so the blend zone outside an ellipsoid is about k."""
    c = 1 / (1 + k_ / r)
    s = TH / (1 - c * c) ** 3
    if s > 10:
        s = 10.0
        c = math.sqrt(1 - (TH / s) ** (1 / 3))
    return s, c


def chain_ball(rho, k_, h):
    """Radius and stiffness of balls spaced h along a line so the summed field crosses TH at distance rho (blend ~k)."""
    R_ = rho + k_
    a = math.sqrt(R_ * R_ - rho * rho)
    s = TH * h * (35 / 32) * R_ ** 6 / a ** 7
    if s > 10:
        s, lo, hi = 10.0, rho * 1.0001, rho * 20
        for _ in range(60):
            R_ = (lo + hi) / 2
            a = math.sqrt(R_ * R_ - rho * rho)
            if s / h * (32 / 35) * a ** 7 / R_ ** 6 < TH:
                lo = R_
            else:
                hi = R_
    return s, R_


def elements():
    """Every element as (centre, semi-axes of its reach, stiffness) in metres."""
    ells, cones = sculpt()
    out = []
    for c, r, k_ in ells:
        r = np.array([r[0], r[2], r[1]]) * SC
        s, cf = stiff_ell(k_ * SC, float(r.min()))
        out.append((B(c), r / cf, s))
    for a, b, r0, r1, k_ in cones:
        a, b, r0, r1, k_ = B(a), B(b), r0 * SC, r1 * SC, k_ * SC
        length = float(np.linalg.norm(b - a))
        amin = min(math.sqrt((r + k_) ** 2 - r * r) for r in (r0, r1))
        n = max(2, math.ceil(length / (0.4 * amin)))
        for i in range(n):  # midpoints, so chains sharing an end tile without a doubled ball
            u = (i + .5) / n
            s, reach = chain_ball(r0 + (r1 - r0) * u, k_, length / n)
            out.append((a + (b - a) * u, np.full(3, reach), s))
    return out


def dense_body():
    els = elements()
    x, y, z = k.P.x, k.P.y, k.P.z
    total = 0 * x
    for c, a, s in els:
        t = k.maximum(1 - ((x - c[0]) / a[0]) ** 2 - ((y - c[1]) / a[1]) ** 2 - ((z - c[2]) / a[2]) ** 2, 0)
        total = total + s * t * t * t
    lo = np.min([c - a for c, a, s in els], 0)
    hi = np.max([c + a for c, a, s in els], 0)
    # scaled so that the field never grows faster than a distance does, which the sparse mesher relies on
    mesh = k.solid((TH - total) * .006, (tuple(lo), tuple(hi)), .0038, sharp=False)
    mesh = max(k.split(mesh), key=lambda m: len(m.v))
    return k.smooth(mesh, iters=4, amount=.6, keep_volume=True), len(els)


# ---------------------------------------------------------------- paint
def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def sstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def srgb(h):
    v = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)


def mix(A, Bc, t):
    return A * (1 - t[:, None]) + Bc * t[:, None]


def vnoise(P, f, seed):
    X = P * f + seed * 17.31
    i = np.floor(X)
    t = X - i
    t = t * t * (3 - 2 * t)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (t[:, 0] if dx else 1 - t[:, 0]) * (t[:, 1] if dy else 1 - t[:, 1]) * (t[:, 2] if dz else 1 - t[:, 2])
                q = i + np.array([dx, dy, dz])
                out = out + w * np.modf(np.abs(np.sin(q @ np.array([127.1, 311.7, 74.7]) + seed * 3.7) * 43758.5453))[0]
    return out


def fbm(P, f, seed, octaves=4):
    s, a, tot = 0, 1.0, 0
    for o in range(octaves):
        s = s + a * vnoise(P, f * 2 ** o, seed + o)
        tot += a
        a *= .5
    return s / tot


def mouth_y(z):
    u = np.clip((z - MOUTH['hinge_z']) / (MOUTH['z_front'] - MOUTH['hinge_z']), 0, 1)
    return MOUTH['y_back'] + (MOUTH['y_front'] - MOUTH['y_back']) * u


def jaw_mask(Px):
    """1 on the lower jaw (below the lip line, forward of the hinge), blended over 1.2 cm at the hinge."""
    x, y, z = Px[:, 0], Px[:, 1], Px[:, 2]
    below = smoothstep(.006, -.006, y - mouth_y(z))
    fwd = smoothstep(MOUTH['hinge_z'] + .006, MOUTH['hinge_z'] - .012, z)
    return below * fwd * smoothstep(.10, .085, np.abs(x)) * smoothstep(.62, .64, y)


def dress(mesh, col, rough, metal=0.0, grain=0.0, shade=1.0):
    """The attributes the one material reads."""
    n = len(mesh.v)
    mesh['col'] = np.broadcast_to(col, (n, 3))
    for name, value in (('rough', rough), ('metal', metal), ('grain', grain), ('shade', shade)):
        mesh[name] = np.broadcast_to(value, (n,))
    return mesh


def paint_body(hp):
    Px, Nx = to_x(hp.v) / SC, to_x(hp.n)
    x, y, z = Px[:, 0], Px[:, 1], Px[:, 2]
    ny = Nx[:, 1]
    fawn, deep, dark, mask, pale = srgb('#7a5433'), srgb('#4a301b'), srgb('#170f09'), srgb('#15100d'), srgb('#9a8062')
    head = smoothstep(-.47, -.56, z) * smoothstep(.6, .68, y)
    C = mix(np.tile(fawn, (len(Px), 1)), deep, smoothstep(.35, .75, fbm(Px, 5, 1)))
    warp = fbm(Px, 5, 3) * 16 + fbm(Px, 21, 5) * 4
    st = np.maximum(np.sin(z * 96 + y * 28 + warp), .8 * np.sin(z * 150 - y * 20 + warp * 1.3 + 2))
    broken = smoothstep(.28, .6, fbm(Px, 12, 9))
    stripes = smoothstep(.35, .85, st) * broken * smoothstep(-.6, .0, ny) * (1 - head)
    C = mix(C, deep, smoothstep(.0, .4, ny) * .35)  # darker saddle
    C = mix(C, dark, stripes * .8)
    C = mix(C, pale, smoothstep(-.4, -.85, ny) * .4)
    C = mix(C, mask, head * smoothstep(-.63, -.70, z))  # black mask over the muzzle
    C = mix(C, mask, head * smoothstep(.875, .905, y) * .85)  # dark ear leather
    C = mix(C, deep * .7, head * (1 - smoothstep(-.63, -.70, z)) * .35)
    nose = np.linalg.norm(Px - np.array([0, .763, -.83]), axis=1)
    C = mix(C, srgb('#0b0908'), smoothstep(.034, .026, nose))
    lips = smoothstep(.009, .003, np.abs(y - mouth_y(z))) * smoothstep(MOUTH['hinge_z'] + .01, MOUTH['hinge_z'] - .01, z) * smoothstep(.09, .07, np.abs(x))
    C = mix(C, srgb('#1a0f0d'), lips)
    eyes, pupil = np.zeros(len(Px)), np.zeros(len(Px))
    for sx in (-1, 1):
        d = np.linalg.norm(Px - np.array([sx * .046, .807, -.687]), axis=1)
        eyes = np.maximum(eyes, smoothstep(.019, .014, d))
        pupil = np.maximum(pupil, smoothstep(.011, .007, d))
    C = mix(C, srgb('#6a4317'), eyes)
    C = mix(C, srgb('#080605'), pupil)
    C = mix(C, srgb('#3a2a1c'), smoothstep(.05, .02, y) * .5)  # paws
    rough = .82 - .45 * smoothstep(.034, .026, nose) - .65 * eyes - .3 * lips
    k.check((eyes > .5).sum() >= 6 and (nose < .03).sum() >= 20, 'paint: eyes or nose missed the surface')
    return dress(hp, C, rough, grain=1.0)


@k.material
def hide():
    grain = (k.fbm(k.P / .006, detail=2) - .5) * .0009
    return k.Mat(base=k.attr('col', 3), rough=k.attr('rough'), metal=k.attr('metal'), height=grain * k.attr('grain'),
                 ao=k.mix(1.0, .45 + .55 * k.ao(.07), k.attr('shade')), name='alano', sided=True)


# ---------------------------------------------------------------- collar, canines
def collar(hp):
    """Leather band on the neck surface (ray-cast per angle) with 12 iron spikes."""
    c0 = B((0, .728, -.47))
    ax = np.array([0, -.155, .065])
    ax = ax / np.linalg.norm(ax)
    u = np.cross(ax, (1.0, 0, 0))
    u /= np.linalg.norm(u)
    w = np.cross(ax, u)
    n, half, thick = 32, .021, .011
    a = 2 * math.pi * np.arange(n) / n
    d = np.cos(a)[:, None] * u + np.sin(a)[:, None] * w
    dist = k.query(hp).hit(np.tile(c0, (n, 1)), d, .5)[0]
    k.check(np.isfinite(dist).all(), 'collar: no neck surface at some angle')
    r = dist + .002
    V, F, iron = [], [], []
    for i in range(n):
        for off, rr in ((-half, r[i]), (-half, r[i] + thick), (half, r[i] + thick), (half, r[i])):
            V.append(c0 + ax * off + d[i] * rr)
            iron.append(0)
    for i in range(n):
        a0, b0 = i * 4, (i + 1) % n * 4
        for e in range(4):
            F.append([a0 + e, a0 + (e + 1) % 4, b0 + (e + 1) % 4, b0 + e])
    for spike in range(12):
        i = spike * n // 12
        tang = -math.sin(a[i]) * u + math.cos(a[i]) * w
        root = c0 + d[i] * (r[i] + thick - .002)
        base = len(V)
        for e in range(6):
            b = 2 * math.pi * e / 6
            V.append(root + (math.cos(b) * ax + math.sin(b) * tang) * .0085)
        V.append(root + d[i] * .036)
        iron += [1] * 7
        for e in range(6):
            F.append([base + e, base + (e + 1) % 6, base + 6])
    o = k.orient(k.mesh(np.array(V), F))
    iron = np.array(iron, dtype=float)[:, None]
    return dress(o, np.where(iron > .5, srgb('#5d6166'), srgb('#352012')), np.where(iron[:, 0] > .5, .38, .6), np.where(iron[:, 0] > .5, .9, 0.0))


def canines():
    """Four canines: uppers on Head, lowers on Jaw; hidden in the lips at rest, bared when the jaw opens."""
    V, F, jaw = [], [], []
    for sx in (-1, 1):
        for root, tip, r, on_jaw in (((sx * .025, .806, -.872), (sx * .027, .768, -.866), .0075, 0),
                                     ((sx * .021, .788, -.855), (sx * .024, .826, -.859), .0065, 1)):
            a, b = B(np.array(root) + DV), B(np.array(tip) + DV)
            ax = (b - a) / np.linalg.norm(b - a)
            p = np.cross(ax, (1.0, 0, 0))
            p /= np.linalg.norm(p)
            q = np.cross(ax, p)
            base = len(V)
            for e in range(6):
                t = 2 * math.pi * e / 6
                V.append(a + (math.cos(t) * p + math.sin(t) * q) * r * SC)
            V.append(b)
            jaw += [on_jaw] * 7
            for e in range(6):
                F.append([base + e, base + (e + 1) % 6, base + 6])
            F.append([base + e for e in range(5, -1, -1)])
    return dress(k.mesh(np.array(V), F), srgb('#e2d5b6'), .35), np.array(jaw, dtype=float)


def bake_teeth(teeth):
    """The canines as the bake sees them: three quarters as thick, so less of their bone colour lands on the other lip, seen once the jaw
    opens; unshaded, a core inside the lips would bake as occluded."""
    t = k.at(teeth)
    v = t.v.reshape(-1, 7, 3)  # six root corners, then the tip
    root = v[:, :6].mean(1)[:, None]
    t.v[:] = np.concatenate([root + (v[:, :6] - root) * .75, v[:, 6:]], 1).reshape(-1, 3)
    t['shade'] = np.zeros(len(t.v))
    return t


# ---------------------------------------------------------------- mouth
def split_at_lips(v, f, dz):
    """Cuts the triangles along the lip line, so the mouth opens on a straight edge that still lies on the skin."""
    Px = to_x(v + (0, 0, dz)) / SC
    near = (Px[:, 2] < MOUTH['corner_z']) & (np.abs(Px[:, 0]) < .095)
    s = (Px[:, 1] - mouth_y(Px[:, 2])) * SC  # metres above the line
    on = near & (np.abs(s) < .002)  # close enough to move there, which also spares the slivers
    v = v.copy()
    v[on, 2] -= s[on]
    s[on] = 0
    points, mid, out = list(v), {}, []
    for t in f.tolist():
        ring, cuts = [], []
        for a, b in zip(t, t[1:] + t[:1]):
            if near[a] and s[a] == 0:
                cuts.append(len(ring))
            ring.append(a)
            if near[a] and near[b] and s[a] * s[b] < 0:
                i, j = min(a, b), max(a, b)
                if (i, j) not in mid:
                    mid[i, j] = len(points)
                    points.append(v[i] + (v[j] - v[i]) * (s[i] / (s[i] - s[j])))
                cuts.append(len(ring))
                ring.append(mid[i, j])
        parts = [ring]
        if len(cuts) == 2 and 1 < cuts[1] - cuts[0] < len(ring) - 1:
            i, j = cuts
            parts = [ring[i:j + 1], ring[j:] + ring[:i + 1]]
        out += [[q[0], q[i], q[i + 1]] for q in parts for i in range(1, len(q) - 1)]
    return np.array(points), np.array(out)


def cut_mouth(v, f, dz):
    """Split the lip line from mouth corner to mouth corner and close it with a pocket fanned to an inner apex.
    Returns points, faces (the pocket faces last), the jaw weight of every point and, per pocket face, whether it is the floor."""
    v, f = split_at_lips(v, f, dz)
    Px = to_x(v + (0, 0, dz)) / SC
    jaw_face = (jaw_mask(Px[f].mean(1)) > .5).tolist()
    faces = f.tolist()
    edges = {}
    for i, t in enumerate(faces):
        for e in range(3):
            a, b = t[e], t[(e + 1) % 3]
            edges.setdefault((min(a, b), max(a, b)), []).append(i)
    ok = ((Px[:, 2] < MOUTH['corner_z']) & (np.abs(Px[:, 0]) < .095)).tolist()
    cut = {e for e, fs in edges.items() if len(fs) == 2 and jaw_face[fs[0]] != jaw_face[fs[1]] and ok[e[0]] and ok[e[1]]}
    k.check(len(cut) >= 12, f'mouth cut: only {len(cut)} lip edges found')
    rim = sorted({a for e in cut for a in e})
    fan = {}
    for i, t in enumerate(faces):
        for a in t:
            fan.setdefault(a, []).append(i)
    points = [p for p in v]
    out = [list(t) for t in faces]
    for a in rim:
        # faces round a point stay together across every edge that is not cut
        todo, groups = set(fan[a]), []
        while todo:
            stack = [min(todo)]
            todo.discard(stack[0])
            group = []
            while stack:
                i = stack.pop()
                group.append(i)
                for b in faces[i]:
                    e = (min(a, b), max(a, b))
                    if b != a and e not in cut:
                        for j in edges[e]:
                            if j in todo:
                                todo.discard(j)
                                stack.append(j)
            groups.append(group)
        for group in groups[1:]:
            for i in group:
                out[i][faces[i].index(a)] = len(points)
            points.append(v[a])
    directed = {(t[e], t[(e + 1) % 3]): i for i, t in enumerate(out) for e in range(3)}
    border = [(a, b) for a, b in sorted(directed) if (b, a) not in directed]
    points = np.array(points)
    bverts = sorted({a for e in border for a in e})
    centre = points[bverts].mean(0)
    hinge_y = B((0, 0, MOUTH['hinge_z']))[1]
    apex = len(points)  # one for the roof, one for the floor: a shared one would have no normal
    points = np.concatenate([points, [[0, centre[1] + (hinge_y - centre[1]) * .45, centre[2] - .004]] * 2])
    on_jaw = {a for i, t in enumerate(out) if jaw_face[i] for a in t}
    on_head = {a for i, t in enumerate(out) if not jaw_face[i] for a in t}
    w = jaw_mask(to_x(points + (0, 0, dz)) / SC)
    for a in bverts:  # lip rims go with their side; the mouth corners split in half
        w[a] = (0.5 if a in on_head else 1.0) if a in on_jaw else 0.0
    w[apex:] = 0.5
    floor = [jaw_face[directed[e]] for e in border]
    out += [[b, a, apex + side] for (a, b), side in zip(border, floor)]
    return points, np.array(out), w, np.array(floor)


def mouth_lining(points, faces, floor, skin):
    """The pocket as the bake sees it: a triangle soup 3 mm inside the mouth, its rim drawn in until it lies under the skin,
    so lining rays meet it first and skin rays never do."""
    p = points[faces].reshape(-1, 3)
    lift = np.repeat(np.where(floor, .003, -.003), 3)[:, None] * (0, 0, 1)
    to = points[faces[0, 2]] - p  # both apexes lie in one place
    to[:, 2] = 0
    dist = np.linalg.norm(to, axis=1)[:, None]
    q, out = k.query(skin), p + lift
    bad = dist[:, 0] > 1e-4  # the apex is deep inside already
    for inset in (.004, .007, .010, .014, .018):
        out[bad] = (p + to / np.maximum(dist, 1e-9) * np.minimum(inset, dist) + lift)[bad]
        bad &= ~(q.inside(out) & (q.nearest(out)[0] > .001))
    k.log('mouth lining:', int(bad.sum()), 'of', len(p), 'corners still outside the skin')
    # the roof faces down and only the ground lights it: paler, or it reads as black muzzle
    colour = np.where(np.repeat(floor, 3)[:, None], srgb('#290908'), srgb('#54242a'))
    return dress(k.mesh(out, np.arange(len(p)).reshape(-1, 3)), colour, .7, shade=0.0)


# ---------------------------------------------------------------- rig, weights
def quad_bones():
    """24 bones: (name, head, tail, parent) in X units."""
    Jx = dict(J)
    for n in ('headb', 'nose', 'jawh', 'chin'):
        Jx[n] = tuple(np.array(J[n]) + DV)
    out = [('Hips', Jx['pelvis'], Jx['lumbar'], None), ('Spine', Jx['lumbar'], Jx['thorax'], 'Hips'), ('Chest', Jx['thorax'], Jx['neckb'], 'Spine'),
           ('Neck', Jx['neckb'], Jx['headb'], 'Chest'), ('Head', Jx['headb'], Jx['nose'], 'Neck'), ('Jaw', Jx['jawh'], Jx['chin'], 'Head')]
    t = Jx['tail']
    for i in range(len(t) - 1):
        out.append((f'Tail{i + 1}', t[i], t[i + 1], f'Tail{i}' if i else 'Hips'))
    for s, sx in (('L', 1), ('R', -1)):
        def m(p):
            return (p[0] * sx, p[1], p[2])
        out += [(f'FU{s}', m(Jx['sh']), m(Jx['el']), 'Chest'), (f'FL{s}', m(Jx['el']), m(Jx['wr']), f'FU{s}'), (f'FP{s}', m(Jx['wr']), m(Jx['toe']), f'FL{s}'),
                (f'HU{s}', m(Jx['hip']), m(Jx['st']), 'Hips'), (f'HL{s}', m(Jx['st']), m(Jx['hk']), f'HU{s}'), (f'HM{s}', m(Jx['hk']), m(Jx['pj']), f'HL{s}'),
                (f'HP{s}', m(Jx['pj']), m(Jx['ht']), f'HM{s}')]
    return out


def heat_weights(v, f, heads, tails):
    """Bone heat (Baran and Popovic): (L + A H) w = A H p, H = c / distance^2 to the nearest bone the point can see."""
    n = len(v)
    ab = tails - heads
    t = np.clip(((v[:, None] - heads[None]) * ab[None]).sum(2) / (ab * ab).sum(1), 0, 1)
    d = np.linalg.norm(v[:, None] - heads[None] - t[:, :, None] * ab[None], axis=2)
    q, seen = k.query(k.mesh(v, f)), d.copy()
    for j in range(len(heads)):
        to = heads[j] + t[:, j, None] * ab[j] - v
        seen[q.blocked(v + to * .02, to, .96), j] = 1e9
    d = np.where((seen.min(1) < 1e8)[:, None], seen, d)
    near = d.min(1)
    p = (d <= near[:, None] * 1.0001).astype(float)
    p /= p.sum(1)[:, None]
    p0, p1, p2 = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    area2 = np.linalg.norm(np.cross(p1 - p0, p2 - p0), axis=1)
    A = np.zeros(n)
    I, K, W = [], [], []
    for c, (a, b) in enumerate(((1, 2), (2, 0), (0, 1))):
        np.add.at(A, f[:, c], area2 / 6)
        e1, e2 = v[f[:, a]] - v[f[:, c]], v[f[:, b]] - v[f[:, c]]
        cot = np.clip((e1 * e2).sum(1) / np.maximum(area2, 1e-12), 0, 30) / 2
        I += [f[:, a], f[:, b]]
        K += [f[:, b], f[:, a]]
        W += [cot, cot]
    I, K, W = np.concatenate(I), np.concatenate(K), np.concatenate(W)
    H = 4 * A / np.maximum(near, 1e-3) ** 2
    diag = H + np.bincount(I, W, n)

    def apply(x):
        return diag * x - np.bincount(I, W * x[K], n)

    out = np.zeros((n, len(heads)))
    for j in range(len(heads)):
        rhs = H * p[:, j]
        x = p[:, j].copy()
        r = rhs - apply(x)
        z = r / diag
        q = z.copy()
        rz = r @ z
        for _ in range(150):
            if rz < 1e-14:
                break
            Aq = apply(q)
            step = rz / (q @ Aq)
            x += step * q
            r -= step * Aq
            z = r / diag
            rz, old = r @ z, rz
            q = z + rz / old * q
        out[:, j] = np.clip(x, 0, 1)
    return out / out.sum(1)[:, None]


# ---------------------------------------------------------------- animation
AX = dict(X=(1, 0, 0), Y=(0, 1, 0), Z=(0, 0, 1))


def quat(rots):
    """Turns about armature axes, applied like matrices in the order listed."""
    x, y, z, w = 0.0, 0.0, 0.0, 1.0
    for axis, ang in rots:
        a, b, c = (math.sin(ang / 2) * e for e in AX[axis])
        d = math.cos(ang / 2)
        x, y, z, w = w * a + x * d + y * c - z * b, w * b - x * c + y * d + z * a, w * c + x * b - y * a + z * d, w * d - x * a - y * b - z * c
    return (x, y, z, w)


class Legs:
    def __init__(s, bones):
        h = {n: np.array(a) for n, a, b, p in bones}
        t = {n: np.array(b) for n, a, b, p in bones}
        s.names, s.leg = list(h), {}
        for side in 'LR':
            s.leg['F' + side] = dict(root=h['FU' + side], el=h['FL' + side], wr=h['FP' + side], toe=t['FP' + side])
            s.leg['H' + side] = dict(root=h['HU' + side], st=h['HL' + side], hk=h['HM' + side], pj=h['HP' + side], toe=t['HP' + side])
        s.pole = {}  # in the rest leg plane, on the side the joint bends toward
        for leg, L in s.leg.items():
            knee, end = (L['el'], L['wr']) if leg[0] == 'F' else (L['st'], L['hk'])
            out = knee - (L['root'] + end) / 2
            s.pole[leg] = knee + out / np.linalg.norm(out) * .35

    def solve(s, feet, body):
        """feet: {leg: (toe target, fold a, fold b)} -> the ik and look entries of a pose."""
        ik, look = {}, {}
        for leg, (T, a, b) in feet.items():
            side, L = leg[1], s.leg[leg]
            if leg[0] == 'F':
                W = T - rot_x(a) @ (L['toe'] - L['wr'])
                ik['FL' + side] = (W, s.pole[leg] + body)
                look['FP' + side] = T
            else:
                Pj = T - rot_x(b) @ (L['toe'] - L['pj'])
                Hk = Pj - rot_x(a) @ (L['pj'] - L['hk'])
                ik['HL' + side] = (Hk, s.pole[leg] + body)
                look['HM' + side] = Pj
                look['HP' + side] = T
        return ik, look

    def pose(s, P):
        """{loc, rot: {bone: turns}, glide: {side: offset}, jaw, feet} -> what Rig.clip takes."""
        # every bone is keyed in every clip: the game bends head, neck, jaw and spine on top of what the mixer wrote
        out = {b: {'rot': quat(P.get('rot', {}).get(b, ())), 'at': (0, 0, 0)} for b in s.names}
        loc = np.array(P.get('loc', (0, 0, 0)), dtype=float)
        out['Hips']['at'] = loc
        for side, g in P.get('glide', {}).items():
            out['FU' + side]['at'] = g
        out['Jaw']['rot'] = quat([('X', P.get('jaw', 0))])
        if 'feet' in P:
            out['ik'], out['look'] = s.solve(P['feet'], loc)
        return out


def rot_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


FWD = np.array([0.0, -1.0, 0.0])
UP = np.array([0.0, 0.0, 1.0])


def gait_feet(legs, t, on, duty, L, h, fold, centre):
    """Toe targets for a cyclic gait: stance slides the toe back at L / (duty T); swing arcs it forward, folding the paw."""
    feet = {}
    for leg, ph in on.items():
        toe0 = legs.leg[leg]['toe'] + FWD * centre.get(leg[0], 0)
        p = (t - ph) % 1.0
        if p < duty:
            u = p / duty
            T = toe0 + FWD * (L / 2 - L * u)
            roll = 0.45 * sstep(.72, 1.0, u)  # heel lifts at push-off
            feet[leg] = (T, 0, roll) if leg[0] == 'H' else (T, roll, 0)
        else:
            s = (p - duty) / (1 - duty)
            e = 0.5 - 0.5 * math.cos(math.pi * s)
            T = toe0 + FWD * (-L / 2 + L * e) + UP * (h * math.sin(math.pi * s) ** 0.8)
            fk = math.sin(math.pi * min(1.0, s * 1.15)) if s < 0.87 else 0.0
            carry = 0.45 * (1 - sstep(0, .35, s))  # continues the push-off heel lift
            if leg[0] == 'F':
                feet[leg] = (T, max(fold[0] * fk, carry), 0)
            else:
                feet[leg] = (T, -fold[1] * fk, max(fold[2] * fk, carry))
    return feet


WALK = dict(on={'HL': 0, 'FL': .25, 'HR': .5, 'FR': .75}, duty=.6, frames=24, L=.40, h=.05, fold=(1.2, .45, .7),
            centre={'F': .0, 'H': .0}, kappa=.3, low=.012)
RUN = dict(on={'HL': 0, 'HR': .1, 'FR': .5, 'FL': .6}, duty=.27, frames=12, L=.52, h=.09, fold=(1.7, .6, .9),
           centre={'F': .05, 'H': .07}, kappa=.35, low=.03, flex=.18)
for _c in (WALK, RUN):
    _c['v'] = _c['L'] / (_c['duty'] * _c['frames'] / FPS)
ATTACK = {'crouch': 0.4, 'land': 0.8}


def motions(legs):
    """{name: (frames, loops, pose function)} of every clip but death."""
    rest_feet = {leg: (L['toe'], 0, 0) for leg, L in legs.leg.items()}
    sin, cos, pi = math.sin, math.cos, math.pi

    def glide(feet, kappa):
        """Scapula glide: the shoulder joint follows the front toe fore and aft by kappa."""
        return {s: np.array([0, kappa * (feet['F' + s][0][1] - legs.leg['F' + s]['toe'][1]), 0]) for s in 'LR'}

    def idle(t):
        b = sin(2 * pi * 2 * t)
        return dict(loc=(0, 0, .003 * b - .004), feet=rest_feet,
                    rot={'Chest': [('X', .012 * b)], 'Neck': [('Z', .14 * sin(2 * pi * t)), ('X', -.05)],
                         'Head': [('Z', .08 * sin(2 * pi * t)), ('X', .04 * sin(2 * pi * t + 1))],
                         'Tail1': [('Z', .15 * sin(2 * pi * t)), ('X', -.08)], 'Tail2': [('Z', .1 * sin(2 * pi * t - .5))]},
                    jaw=.07 + .05 * sin(2 * pi * 4 * t))

    def walk(t):
        c = WALK
        feet = gait_feet(legs, t, c['on'], c['duty'], c['L'], c['h'], c['fold'], c['centre'])
        return dict(loc=(0, 0, -c['low'] + .006 * cos(4 * pi * t)), feet=feet, glide=glide(feet, c['kappa']),
                    rot={'Hips': [('Y', .03 * sin(2 * pi * t)), ('Z', .03 * sin(2 * pi * (t - .1)))],
                         'Chest': [('Z', -.04 * sin(2 * pi * (t - .1)))],
                         'Neck': [('X', .03 * cos(4 * pi * t + .6))], 'Head': [('X', -.02 * cos(4 * pi * t + .6))],
                         'Tail1': [('Z', .14 * sin(2 * pi * t)), ('X', .06)], 'Tail2': [('Z', .1 * sin(2 * pi * t - .6))]},
                    jaw=.05)

    def run(t):
        c = RUN
        feet = gait_feet(legs, t, c['on'], c['duty'], c['L'], c['h'], c['fold'], c['centre'])
        F = cos(2 * pi * (t - .93))  # +1 gathered (spine flexed), -1 extended
        pitch = .07 * sin(2 * pi * (t - .45))
        a = c['flex']
        return dict(loc=(0, 0, -c['low'] + .028 * cos(4 * pi * (t - .43))), feet=feet, glide=glide(feet, c['kappa']),
                    rot={'Hips': [('X', pitch - .6 * a * F)], 'Spine': [('X', .6 * a * F)], 'Chest': [('X', .6 * a * F)],
                         'Neck': [('X', -.08 * F - .1)], 'Head': [('X', -.6 * (pitch + .6 * a * F) + .05)],
                         'Tail1': [('X', .18 + .1 * sin(2 * pi * t)), ('Z', .05 * sin(2 * pi * t))], 'Tail2': [('X', .05)]},
                    jaw=.2)

    def attack(t):
        fe = {}
        crouch = sstep(0, .4, t) * (1 - sstep(.42, .55, t))
        launch = sstep(.4, .6, t) * (1 - sstep(.8, 1.0, t))
        land = sstep(.62, .8, t) * (1 - sstep(.85, 1.0, t))
        reach = .16 * sstep(.45, .78, t) * (1 - sstep(.86, .98, t))
        for s in 'LR':
            T = legs.leg['F' + s]['toe']
            lift = .07 * sin(pi * min(1, max(0, (t - .44) / .36))) if .44 < t < .8 else 0
            step = .03 * sin(pi * min(1, max(0, (t - .86) / .12))) if .86 < t < .98 else 0
            fe['F' + s] = (T + FWD * reach + UP * (lift + step), .9 * (lift / .07), 0)
            Th = legs.leg['H' + s]['toe']
            push = sstep(.48, .62, t) * (1 - sstep(.82, .95, t))
            fe['H' + s] = (Th + FWD * (-.06 * push) + UP * (.03 * push), -.3 * push, .5 * push)
        rise = .05 * sin(pi * min(1, max(0, (t - .45) / .4))) if .45 < t < .85 else 0
        jaw = .12 + .5 * sstep(.45, .72, t) * (1 - sstep(.76, .8, t))
        # the body moves in the game, not in the clip: only the drop and the rise are keyed
        return dict(loc=(0, 0, -.07 * crouch + rise - .02 * land), feet=fe,
                    rot={'Hips': [('X', .10 * crouch - .12 * launch + .1 * land)], 'Chest': [('X', .06 * crouch)],
                         'Neck': [('X', .22 * crouch - .1 * launch + .25 * land)], 'Head': [('X', -.18 * crouch + .05 * launch - .1 * land)],
                         'Tail1': [('X', -.2 * crouch + .2 * launch)], 'Tail2': [('X', .1 * launch)]},
                    jaw=jaw)

    def hit(t):
        h = sstep(0, .12, t) * (1 - sstep(.3, 1.0, t))
        return dict(loc=(0, 0, -.025 * h), feet=rest_feet,
                    rot={'Hips': [('Y', .10 * h)], 'Chest': [('Z', .12 * h), ('X', .05 * h)], 'Neck': [('X', -.25 * h), ('Z', -.12 * h)],
                         'Head': [('X', -.12 * h)], 'Tail1': [('X', -.3 * h)]},
                    jaw=.08 + .3 * h)

    return {'idle': (60, True, idle), 'walk': (WALK['frames'], True, walk), 'run': (RUN['frames'], True, run),
            'attack': (30, False, attack), 'hit': (12, False, hit)}


def death_pose(drop_to):
    def death(t):
        roll = 1.45 * sstep(.18, .72, t)
        drop = drop_to * sstep(.08, .74, t) - .015 * math.sin(math.pi * sstep(.72, .9, t))
        buckle = sstep(.02, .3, t) * (1 - sstep(.3, .7, t))
        limp = sstep(.15, .8, t)
        rot = {'Hips': [('Y', roll), ('X', -.12 * buckle)], 'Neck': [('Z', .35 * limp), ('X', .25 * limp)], 'Head': [('Z', .25 * limp)],
               'Tail1': [('Z', .5 * limp)], 'Tail2': [('Z', .3 * limp)], 'Spine': [('Z', .08 * limp)]}
        for s in 'LR':
            rot['FU' + s] = [('X', -.35 * limp), ('Y', -.25 * limp)]
            rot['FL' + s] = [('X', .25 * limp)]
            rot['HU' + s] = [('X', .45 * limp), ('Y', -.25 * limp)]
            rot['HL' + s] = [('X', -.35 * limp)]
        return dict(loc=(.02 * roll, 0, -drop), rot=rot, jaw=.15 * limp)
    return death


def gait_report(rig, legs, name, cfg, fn):
    """Planted-toe slip, knee and elbow side, lift of every foot."""
    n = cfg['frames']
    poses = [rig.pose(name, f / FPS) for f in range(n + 1)]
    out, worst, flips = {}, 0.0, 0
    for leg, L in legs.leg.items():
        up, low, end = (('FU', 'FL', 'FP') if leg[0] == 'F' else ('HU', 'HL', 'HP'))
        side = leg[1]
        toe = np.array([p[end + side]['tail'] for p in poses])
        slip = 0.0
        for f in range(n):
            if ((f / n - cfg['on'][leg]) % 1.0) < cfg['duty'] * .9:
                slip = max(slip, float(np.linalg.norm(toe[f] - fn(f / n)['feet'][leg][0])))

        def bend(a, e, b):
            """Signed share of the reach by which the middle joint sits off the line, in the y z plane."""
            u, w = (b - a)[1:], (e - a)[1:]
            return float(u[0] * w[1] - u[1] * w[0]) / float(u @ u)
        knee, ankle = (L['el'], L['wr']) if leg[0] == 'F' else (L['st'], L['hk'])
        rest = np.sign(bend(L['root'], knee, ankle))
        for p in poses:  # a leg at full reach is straight, not inverted
            flips += int(bend(*(np.array(x) for x in (p[up + side]['head'], p[low + side]['head'], p[low + side]['tail']))) * rest < -.02)
        worst = max(worst, slip)
        out[leg] = dict(slip_mm=round(slip * 1000, 1), lift_cm=round(float(toe[:, 2].max() - toe[:, 2].min()) * 100, 1))
    k.log(name, f'stride {cfg["v"]:.2f} m/s', json.dumps(out), f'elbow/stifle flips {flips}')
    k.check(worst <= 0.012, f'{name}: planted toe slips {worst * 1000:.1f} mm (cap 12): target out of IK reach')
    k.check(not flips, f'{name}: knee or elbow inverted on {flips} samples')


# ---------------------------------------------------------------- the asset
@k.asset('alano', tris=TRIS[0], lod=[TRIS[1]], cap_kb=460, lod_cap_kb=260, ground=None, shade_deg=180,
         bake=dict(samples=6, ao_rays=0, mat_ao_rays=16, cage=.006, depth=.03, sharpen=.3, smooth_deg=180),
         names={'rig': 'alano_rig', 'lod': '{id}-lod.glb'})
def alano():
    hp, count = dense_body()
    hp = paint_body(hp)
    k.log('metaball elements', count, 'dense tris', len(hp.f))
    col = collar(hp)
    teeth, teeth_jaw = canines()
    dz = float(hp.v[:, 2].min())
    hp, col, teeth = (k.at(m, (0, 0, -dz)) for m in (hp, col, teeth))

    kit_tris = int(sum(((m.f >= 0).sum(1) - 2).sum() for m in (col, teeth)))
    body = k.decimate(k.mesh(hp.v, hp.f), TRIS[0] - kit_tris - 170)  # 170: what the lip split and pocket add
    v, f, jaw_w, floor = cut_mouth(body.v, body.f[:, :3], dz + LIP_DROP)

    bones = [(n, B(h) - (0, 0, dz), B(t) - (0, 0, dz), p) for n, h, t, p in quad_bones()]
    names = [b[0] for b in bones]
    r = k.Rig({n: (tuple(h), tuple(t), p) for n, h, t, p in bones})
    W = heat_weights(v, f, np.array([b[1] for b in bones]), np.array([b[2] for b in bones]))
    ji, hi = names.index('Jaw'), names.index('Head')
    head_like = W[:, hi] + W[:, ji]
    W[:, ji] = 0
    W = W * (1 - jaw_w[:, None])
    W[:, ji] = jaw_w
    near_head = (head_like > .3) & (jaw_w < .5)
    W[near_head, hi] = np.maximum(W[near_head, hi], head_like[near_head] * (1 - jaw_w[near_head]))
    W /= W.sum(1)[:, None]
    W = np.where(W > 1e-3, W, 0.0)

    # collar: weights of the nearest body point; canines: rigid on Head or Jaw
    near = np.array([int(((v - p) ** 2).sum(1).argmin()) for p in col.v])
    Wc = W[near].copy()
    Wc[:, ji] = 0
    Wt = np.zeros((len(teeth.v), len(names)))
    Wt[:, hi], Wt[:, ji] = 1 - teeth_jaw, teeth_jaw
    low = k.mesh(v, f) + col + teeth
    low = r.weights(low, weights=np.concatenate([W, Wc, Wt]))
    high = hp + col + bake_teeth(teeth) + mouth_lining(v, f[-len(floor):], floor, hp)

    legs = Legs(bones)
    moves = motions(legs)
    for name, (frames, loop, fn) in moves.items():
        r.clip(name, frames / FPS, lambda t, fn=fn: legs.pose(fn(t)), loop=loop, fps=FPS)
    for name, cfg in (('walk', WALK), ('run', RUN)):
        gait_report(r, legs, name, cfg, moves[name][2])
    drop = float(bones[0][1][2]) - .15
    for _ in range(3):
        fn = death_pose(drop)
        r.clip('death', 36 / FPS, lambda t: legs.pose(fn(t)), loop=False, fps=FPS)
        floor = float(r.skin(low, 'death', 36 / FPS).v[:, 2].min())
        k.log(f'death end: lowest point {floor * 1000:.1f} mm (drop {drop:.3f})')
        if abs(floor) < .008:
            break
        drop += floor

    idle = r.skin(low, 'idle', 0).v[:, 2]
    height = round(float(idle.max() - idle.min()), 3)
    peak = max(float(fn(i / 30)['loc'][2]) for fn in [moves['attack'][2]] for i in range(31))
    meta = {'file': 'alano.glb', 'lod': 'alano-lod.glb', 'height': height,
            'stride': {'walk': round(WALK['v'], 3), 'run': round(RUN['v'], 3)},
            'attack': {**ATTACK, 'travel': 0.0, 'peak': round(max(0.0, peak), 3)},
            'bones': {'root': 'Hips', 'head': 'Head', 'neck': 'Neck', 'spine': ['Spine', 'Chest'], 'jaw': 'Jaw'},
            'tris': list(TRIS), 'source': SOURCE_NOTE}
    with open(f"{k.profile['out']}/alano.meta.json", 'w', encoding='utf-8') as fh:
        json.dump(meta, fh, indent=2)
        fh.write('\n')
    return {'alano': k.Part(high, mat=hide(), low=low, shade=100), 'rig': r}  # hard at the lips, or their normals bend into a pale line


if __file__ == 'eval':  # second step, after the build (see the top): the triangle counts that shipped
    path = f"{k.profile['out']}/alano.meta.json"
    with open(path, encoding='utf-8') as fh:
        meta = json.load(fh)
    meta['tris'] = [len(k.load(f"{k.profile['out']}/{meta[key]}")['alano'].mesh.f) for key in ('file', 'lod')]
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(meta, fh, indent=2)
        fh.write('\n')
    print(json.dumps(meta))
