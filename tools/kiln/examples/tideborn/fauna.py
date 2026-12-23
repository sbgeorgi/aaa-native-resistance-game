"""Wild animals: coati, tapir, iguana. One continuous painted skin each, on a skeleton without clips: the game poses the
bones itself (public/fauna/*.glb).

  cd examples/tideborn && kiln run fauna.py               # or fauna.py:coati

One list of blended primitives per animal is the sculpt and the skin weights in one: a point belongs to the bones of the
primitives it lies nearest, so bone and flesh cannot disagree. Kiln space: z up, faces -y, the animal's left is +x.
"""
import numpy as np
import kiln as k

SIDES = (('L', 1), ('R', -1))


# ---------- primitives ----------

class Sculpt:
    def __init__(self):
        self.prims = []   # (bone, field, blend)
        self.lo, self.hi = np.full(3, 9.0), np.full(3, -9.0)

    def _grow(self, c, r):
        self.lo, self.hi = np.minimum(self.lo, np.array(c) - r), np.maximum(self.hi, np.array(c) + r)

    def cap(self, bone, a, b, r0, r1=None, blend=.02):
        """Tapered capsule from a to b."""
        r1 = r0 if r1 is None else r1
        a, b = np.array(a, float), np.array(b, float)
        ab = b - a
        q = k.P - tuple(a)
        t = k.clip(k.dot(q, tuple(ab)) / float(ab @ ab), 0, 1)
        d = k.length(q - k.vec(t * ab[0], t * ab[1], t * ab[2])) - (r0 + (r1 - r0) * t)
        self.prims.append((bone, d, blend))
        self._grow(a, r0), self._grow(b, r1)

    def ell(self, bone, c, r, blend=.02, pitch=0, roll=0):
        """Ellipsoid; pitch (degrees) turns it about x, roll about y."""
        cp, sp, cr, sr = (f(np.radians(a)) for a in (pitch, roll) for f in (np.cos, np.sin))
        R = np.array([[cr, 0, sr], [0, 1, 0], [-sr, 0, cr]]) @ np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
        q = k.P - tuple(c)
        u, v, w = (k.dot(q, tuple(R[:, i])) for i in range(3))
        k0 = k.length(k.vec(u / r[0], v / r[1], w / r[2]))
        k1 = k.length(k.vec(u / r[0] ** 2, v / r[1] ** 2, w / r[2] ** 2))
        self.prims.append((bone, k0 * (k0 - 1) / k.maximum(k1, 1e-6), blend))
        self._grow(c, max(r))

    def mesh(self, voxel):
        f = self.prims[0][1]
        for _, d, blend in self.prims[1:]:
            f = k.union(f, d, blend)
        return k.solid(f, (tuple(self.lo - .03), tuple(self.hi + .03)), voxel)

    def weights(self, m, bones, tau, smooth=6):
        """Each bone's share of each point: softmax over the distance to its primitives, then relaxed over the mesh."""
        v = m.v
        names = list(bones)
        D = np.full((len(v), len(names)), 9.0)
        for bone, d, _ in self.prims:
            j = names.index(bone)
            D[:, j] = np.minimum(D[:, j], d.at(v))
        W = np.exp(-(D - D.min(1)[:, None]) / tau)
        for j, n in enumerate(names):               # a leg never pulls the other side's skin
            if n[:2] in ('FL', 'HL'):
                W[v[:, 0] < -.004, j] = 0
            if n[:2] in ('FR', 'HR'):
                W[v[:, 0] > .004, j] = 0
        W /= W.sum(1)[:, None]
        # neighbours over welded positions, so seams of the low mesh cannot tear
        _, at = np.unique(np.round(v, 5), axis=0, return_inverse=True)
        at = at.ravel()
        n = at.max() + 1
        P = np.zeros((n, len(names)))
        np.add.at(P, at, W)
        P /= P.sum(1)[:, None]
        f = m.f[:, :3]
        e = at[np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])]
        e = np.concatenate([e, e[:, ::-1]])
        count = np.bincount(e[:, 0], minlength=n)[:, None]
        for _ in range(smooth):
            S = np.zeros_like(P)
            np.add.at(S, e[:, 0], P[e[:, 1]])
            P = .5 * P + .5 * S / np.maximum(count, 1)
        W = P[at]
        drop = np.argsort(W, axis=1)[:, :-4]        # four bones a point
        np.put_along_axis(W, drop, 0, 1)
        W[W < .02] = 0
        return W / W.sum(1)[:, None]


def finish(s, bones, voxel, tris, tau, extra=None):
    """(high, low with weights, rig). bones: {name: (head, tail, parent)}; extra = (mesh, bone per point or None)."""
    rig = k.Rig(bones)
    high = s.mesh(voxel)
    spare = 0 if extra is None else int(len(extra.f))
    low = k.decimate(high, tris - spare)
    W = s.weights(low, bones, tau)
    if extra is not None:                            # fins and spines take the weights of the skin they grow from
        _, face, _ = k.query(low).nearest(extra.v)
        near = []
        for p, fc in zip(extra.v, face):
            ids = low.f[fc][:3]
            near.append(ids[((low.v[ids] - p) ** 2).sum(1).argmin()])
        W = np.concatenate([W, W[near]])
        low, high = low + extra, high + extra
    low = rig.weights(low, weights={n: W[:, j] for j, n in enumerate(bones)})
    return high, low, rig


def leg(bones, name, pts, parent):
    """u, l, f from hip through knee and ankle to the ground."""
    above = parent
    for part, a, b in zip('ulf', pts, pts[1:]):
        bones[name + part] = (tuple(a), tuple(b), above)
        above = name + part


def chain(bones, stem, pts, parent):
    for i in range(len(pts) - 1):
        bones[f'{stem}{i}'] = (tuple(pts[i]), tuple(pts[i + 1]), parent)
        parent = f'{stem}{i}'


# ---------- paint ----------

def band(x, a, b, soft=.006):
    return k.smoothstep(a - soft, a + soft, x) * (1 - k.smoothstep(b - soft, b + soft, x))


def ball(p, c, r, soft=.004):
    """1 within r of c (ellipsoid when r is a triple)."""
    r = np.array(r if isinstance(r, tuple) else (r, r, r), float)
    q = p - tuple(c)
    d = (k.length(k.vec(q.x / r[0], q.y / r[1], q.z / r[2])) - 1) * float(r.min())
    return 1 - k.smoothstep(-soft, soft, d)


def along(p, pts):
    """(distance to the polyline, metres along it)."""
    best, at, s0 = None, None, 0.0
    for a, b in zip(pts, pts[1:]):
        a, b = np.array(a, float), np.array(b, float)
        ab, L = b - a, float(np.linalg.norm(b - a))
        q = p - tuple(a)
        t = k.clip(k.dot(q, tuple(ab)) / L ** 2, 0, 1)
        d = k.length(q - k.vec(t * ab[0], t * ab[1], t * ab[2]))
        s = s0 + t * L
        if best is None:
            best, at = d, s
        else:
            at, best = k.where(d < best, s, at), k.minimum(d, best)
        s0 += L
    return best, at


def ragged(scale, amount):
    """The point, jittered: painted edges break like brush strokes instead of ruled lines."""
    n = [k.fbm(k.P / scale + o, detail=2) - .5 for o in (0.0, 17.3, 41.9)]
    return k.P + k.vec(n[0] * amount, n[1] * amount, n[2] * amount)


def painted(col, grain, ao_r, stroke=.14, rough=.82):
    """The finish all three share: strokes along the body, warm light from above, soft occlusion."""
    n = k.fbm(k.P * k.vec(1 / grain, 1 / (grain * 5), 1 / grain), detail=3)
    blot = k.fbm(k.P / (grain * 9), detail=2)
    col = col * (1 + (n - .5) * stroke + (blot - .5) * stroke * 1.3)
    col = col * k.mix(.8, 1.12, k.smoothstep(-.8, .95, k.N.z))
    return k.Mat(base=k.clip(col, 0, 1), rough=rough, height=(n - .5) * grain * .12,
                 ao=k.mix(.42, 1.0, k.ao(ao_r)))


# ---------- coati ----------

COATI_TAIL = [(0, .20, .325), (0, .31, .385), (0, .40, .485), (0, .448, .61), (0, .452, .735), (0, .415, .845),
              (0, .325, .895)]
COATI_TAIL_R = [.052, .055, .060, .062, .058, .048, .030]


def coati_shape():
    s, b = Sculpt(), {}
    z = .30
    b['hips'] = ((0, .14, z), (0, .045, z), None)
    b['spine'] = ((0, .045, z), (0, -.06, z + .005), 'hips')
    b['chest'] = ((0, -.06, z + .005), (0, -.19, .32), 'spine')
    b['neck'] = ((0, -.19, .325), (0, -.29, .385), 'chest')
    b['head'] = ((0, -.29, .385), (0, -.47, .375), 'neck')
    s.ell('hips', (0, .13, .305), (.110, .13, .114), .05)
    s.ell('spine', (0, .01, .288), (.108, .14, .108), .05)
    s.ell('chest', (0, -.12, .305), (.104, .115, .118), .05)
    s.cap('neck', (0, -.17, .32), (0, -.30, .39), .080, .060, .04)
    s.ell('head', (0, -.335, .408), (.080, .086, .070), .025)
    for _, x in SIDES:
        s.ell('head', (x * .055, -.335, .378), (.040, .050, .036), .018, pitch=-12)          # cheek ruff
        s.ell('head', (x * .037, -.392, .443), (.022, .028, .014), .012)                      # brow
        s.ell('head', (x * .050, -.397, .416), (.0135, .0135, .0135), .003)                   # eye
    s.cap('head', (0, -.355, .392), (0, -.465, .371), .045, .026, .018)                        # long muzzle
    s.cap('head', (0, -.465, .371), (0, -.538, .385), .026, .017, .008)                         # turned-up snout
    s.ell('head', (0, -.550, .394), (.019, .015, .018), .004)                                  # nose
    s.cap('head', (0, -.345, .358), (0, -.458, .344), .030, .012, .012)                        # jaw
    for side, x in SIDES:
        b['ear' + side] = ((x * .052, -.315, .452), (x * .074, -.302, .510), 'head')
        s.ell('ear' + side, (x * .064, -.305, .478), (.028, .015, .033), .008, roll=x * 28)
        fx, fy, hx, hy = x * .082, -.155, x * .088, .15
        leg(b, 'F' + side, [(fx, fy, .265), (fx, fy, .145), (fx, fy, .048), (fx, fy, 0)], 'chest')
        s.ell('F' + side + 'u', (x * .068, -.145, .268), (.046, .062, .085), .035)
        s.cap('F' + side + 'u', (fx, fy, .25), (fx, fy, .145), .043, .031, .022)
        s.cap('F' + side + 'l', (fx, fy, .145), (fx, fy, .048), .032, .025, .012)
        s.cap('F' + side + 'f', (fx, fy, .048), (fx, fy - .012, .024), .025, .024, .01)
        s.ell('F' + side + 'f', (fx, fy - .024, .020), (.034, .046, .020), .012)
        leg(b, 'H' + side, [(hx, hy, .285), (hx, hy, .160), (hx, hy, .060), (hx, hy, 0)], 'hips')
        s.ell('H' + side + 'u', (x * .072, .14, .258), (.055, .085, .095), .035)
        s.cap('H' + side + 'u', (hx, hy, .24), (hx, hy, .16), .049, .034, .022)
        s.cap('H' + side + 'l', (hx, hy, .16), (hx, hy, .06), .035, .025, .012)
        s.cap('H' + side + 'f', (hx, hy, .06), (hx, hy - .016, .026), .025, .025, .01)
        s.ell('H' + side + 'f', (hx, hy - .03, .021), (.035, .054, .021), .012)
        for foot, cx, cy in (('F' + side + 'f', fx, fy - .066), ('H' + side + 'f', hx, hy - .08)):
            for i in (-1, 0, 1):
                s.cap(foot, (cx + i * .017, cy + .012, .014), (cx + i * .02, cy - .012, .006), .0095, .004, .005)
    chain(b, 'tail', COATI_TAIL, 'hips')
    for i in range(6):
        s.cap(f'tail{i}', COATI_TAIL[i], COATI_TAIL[i + 1], COATI_TAIL_R[i], COATI_TAIL_R[i + 1], .012)
    return s, b


@k.material
def coati_skin():
    p = ragged(.014, .022)
    fine = ragged(.01, .007)
    ax, y, z = k.abs(p.x), p.y, p.z
    m = k.vec(k.abs(fine.x), fine.y, fine.z)
    mx, my, mz = m.x, m.y, m.z
    fur, saddle, cream = k.hex('#aa622d'), k.hex('#4a281a'), k.hex('#e9c88f')
    dark, black, pale = k.hex('#2c1c14'), k.hex('#140d0b'), k.hex('#f1e2c2')
    col = k.mix(fur, saddle, k.smoothstep(.335, .39, z) * band(y, -.18, .20, .07))
    col = k.mix(col, k.hex('#c07a38'), ball(m, (.11, -.10, .31), (.04, .09, .09), .06) * .7)        # shoulder flash
    col = k.mix(col, cream, (1 - k.smoothstep(.215, .265, z)) * band(y, -.17, .16, .03) * (1 - k.smoothstep(.04, .07, ax)))
    col = k.mix(col, cream, ball(p, (0, -.25, .305), (.075, .09, .065), .014))                    # throat bib
    col = k.mix(col, dark, (1 - k.smoothstep(.13, .19, z)) * k.smoothstep(-.2, -.12, y - 0) )     # stockings, hind
    col = k.mix(col, dark, (1 - k.smoothstep(.13, .19, z)) * band(y, -.3, -.05, .02))             # stockings, front
    # face: dark mask along a pale snout, pale spots round the eyes, cream chin
    face = 1 - k.smoothstep(-.345, -.325, my)
    col = k.mix(col, saddle, face * k.smoothstep(.40, .44, mz))
    col = k.mix(col, dark, ball(m, (.042, -.405, .408), (.036, .078, .032), .006))
    col = k.mix(col, pale, ball(m, (.033, -.400, .450), (.022, .032, .011), .003))
    col = k.mix(col, pale, ball(m, (.058, -.390, .390), (.024, .032, .012), .003))
    col = k.mix(col, pale, ball(m, (.0, -.49, .378), (.05, .045, .05), .004))                     # pale snout ring
    col = k.mix(col, dark, band(mz, .392, .43, .004) * band(my, -.53, -.40, .006) * (1 - k.smoothstep(.009, .014, mx)))
    col = k.mix(col, pale, (1 - k.smoothstep(.358, .368, mz)) * band(my, -.55, -.33, .01))        # chin and lip
    X = k.vec(k.abs(k.P.x), k.P.y, k.P.z)
    col = k.mix(col, black, ball(k.P, (0, -.555, .398), (.022, .018, .020), .002))                 # nose leather
    col = k.mix(col, black, ball(X, (.054, -.401, .417), .0160, .0015))
    col = k.mix(col, pale, ball(X, (.060, -.410, .425), .0046, .001))                             # glint
    # ears: dark, rimmed pale
    ear = ball(X, (.065, -.305, .483), (.040, .032, .043), .004)
    col = k.mix(col, pale, ear)
    col = k.mix(col, dark, ball(X, (.062, -.316, .474), (.022, .03, .026), .003))
    col = k.mix(col, saddle, ear * k.smoothstep(-.309, -.299, k.P.y))
    # claws
    col = k.mix(col, k.hex('#cbb78f'), (1 - k.smoothstep(.016, .022, k.P.z)) * band(k.P.y, -.245, -.228, .002))
    # ringed tail
    d, at = along(ragged(.012, .010), COATI_TAIL)
    tail = (1 - k.smoothstep(.072, .086, d)) * k.smoothstep(.04, .065, at)
    ring = k.smoothstep(-.22, .22, k.sin((at - .03) / .132 * 2 * np.pi))
    rings = k.mix(k.hex('#bd834a'), k.hex('#523220'), ring)  # soft rings: hard ones make a troop read as copies
    rings = k.mix(rings, k.hex('#3a2417'), k.smoothstep(.70, .74, at))
    col = k.mix(col, rings, tail)
    return painted(col, .006, .06)


# ---------- tapir ----------

def tapir_shape():
    s, b = Sculpt(), {}
    b['hips'] = ((0, .40, .73), (0, .14, .73), None)
    b['spine'] = ((0, .14, .73), (0, -.12, .72), 'hips')
    b['chest'] = ((0, -.12, .72), (0, -.40, .76), 'spine')
    b['neck'] = ((0, -.42, .79), (0, -.70, .87), 'chest')
    b['head'] = ((0, -.70, .87), (0, -.98, .76), 'neck')
    s.ell('hips', (0, .37, .755), (.285, .33, .300), .12)
    s.ell('spine', (0, .06, .695), (.300, .36, .308), .12)
    s.ell('chest', (0, -.28, .740), (.250, .28, .285), .12)
    s.cap('neck', (0, -.38, .80), (0, -.70, .875), .215, .112, .07)
    s.cap('neck', (0, -.30, .985), (0, -.62, 1.005), .035, .050, .035)                         # mane ridge
    s.cap('head', (0, -.62, 1.005), (0, -.79, .960), .050, .028, .03)
    for i, (my, mz) in enumerate(((-.36, 1.04), (-.44, 1.065), (-.52, 1.078), (-.60, 1.082), (-.68, 1.064), (-.75, 1.03))):
        s.cap('neck' if i < 4 else 'head', (0, my, mz - .05), (0, my + .035, mz), .032, .009, .012)
    s.ell('head', (0, -.78, .865), (.128, .165, .132), .06)
    s.cap('head', (0, -.82, .855), (0, -.985, .765), .108, .068, .04)
    s.cap('head', (0, -.985, .765), (0, -1.085, .640), .068, .047, .02)                        # trunk
    s.cap('head', (0, -1.085, .640), (0, -1.082, .545), .047, .038, .012)
    s.cap('head', (0, -.76, .775), (0, -.945, .705), .078, .034, .025)                         # lower lip
    for side, x in SIDES:
        s.ell('head', (x * .070, -.80, .815), (.070, .11, .075), .04)                          # cheek
        s.ell('head', (x * .085, -.855, .905), (.040, .048, .022), .02)                        # brow
        s.ell('head', (x * .108, -.868, .878), (.020, .020, .020), .004)                       # eye
        b['ear' + side] = ((x * .085, -.73, .955), (x * .15, -.70, 1.10), 'head')
        s.cap('ear' + side, (x * .082, -.732, .945), (x * .110, -.718, 1.005), .036, .040, .015)
        s.ell('ear' + side, (x * .123, -.712, 1.036), (.046, .026, .066), .012, roll=x * 28)
        fx, fy, hx, hy = x * .185, -.34, x * .195, .41
        leg(b, 'F' + side, [(fx, fy, .57), (fx, fy, .32), (fx, fy, .095), (fx, fy, 0)], 'chest')
        s.ell('F' + side + 'u', (x * .155, -.325, .65), (.105, .15, .19), .07)
        s.cap('F' + side + 'u', (fx, fy, .57), (fx, fy, .32), .120, .074, .05)
        s.cap('F' + side + 'l', (fx, fy, .32), (fx, fy, .095), .076, .060, .025)
        s.cap('F' + side + 'f', (fx, fy, .095), (fx, fy - .012, .05), .060, .066, .02)
        s.ell('F' + side + 'f', (fx, fy - .022, .042), (.074, .082, .042), .02)
        leg(b, 'H' + side, [(hx, hy, .635), (hx, hy, .37), (hx, hy, .115), (hx, hy, 0)], 'hips')
        s.ell('H' + side + 'u', (x * .165, .39, .665), (.130, .21, .230), .07)
        s.cap('H' + side + 'u', (hx, hy, .60), (hx, hy, .37), .130, .078, .05)
        s.cap('H' + side + 'l', (hx, hy, .37), (hx, hy, .115), .082, .060, .025)
        s.cap('H' + side + 'f', (hx, hy, .115), (hx, hy - .012, .055), .060, .066, .02)
        s.ell('H' + side + 'f', (hx, hy - .022, .044), (.074, .082, .044), .02)
        for foot, cx, cy in (('F' + side + 'f', fx, fy - .09), ('H' + side + 'f', hx, hy - .09)):
            for i in (-1, 0, 1):                                                              # hoofed toes
                s.ell(foot, (cx + i * .045, cy + abs(i) * .022, .028), (.026, .034, .028), .008)
    tail = [(0, .665, .80), (0, .735, .725), (0, .757, .64)]
    chain(b, 'tail', tail, 'hips')
    s.cap('tail0', tail[0], tail[1], .052, .033, .03)
    s.cap('tail1', tail[1], tail[2], .033, .018, .01)
    return s, b


@k.material
def tapir_skin():
    p = ragged(.035, .05)
    fine = ragged(.02, .016)
    y, z = p.y, p.z
    m = k.vec(k.abs(fine.x), fine.y, fine.z)
    X = k.vec(k.abs(k.P.x), k.P.y, k.P.z)
    hide, back, belly = k.hex('#7d543c'), k.hex('#5c3d2c'), k.hex('#9c7860')
    leg_c, black, pale = k.hex('#4a332a'), k.hex('#120c0b'), k.hex('#f0e0bc')
    col = k.mix(hide, back, k.smoothstep(.86, .99, z))
    col = k.mix(col, belly, (1 - k.smoothstep(.47, .60, z)) * band(y, -.3, .34, .08))
    col = k.mix(col, leg_c, 1 - k.smoothstep(.24, .46, z))
    col = k.mix(col, k.hex('#6e4a34'), ball(m, (.27, .40, .80), (.14, .24, .20), .12) * .55)     # warm haunch
    col = k.mix(col, k.hex('#8a7263'), ball(m, (.14, -.77, .81), (.13, .25, .13), .04))           # pale cheek
    col = k.mix(col, k.hex('#b39a7c'), ball(m, (0, -.66, .665), (.18, .28, .16), .08))            # throat
    lip = (1 - k.smoothstep(.742, .760, m.z + (m.y + .945) * .40)) * band(m.y, -1.045, -.76, .012)
    col = k.mix(col, pale, lip)                                                                   # lower lip and chin
    col = k.mix(col, pale, (1 - k.smoothstep(.538, .552, m.z)) * (1 - k.smoothstep(-.99, -.97, m.y)))   # trunk tip
    col = k.mix(col, black, ball(m, (.022, -1.114, .575), .014, .002))                            # nostrils
    col = k.mix(col, black, ball(m, (.108, -.772, .815), (.055, .040, .035), .014))               # cheek spot
    mane = band(k.P.y, -.81, -.27, .04) * k.smoothstep(.975, 1.015, k.P.z) * (1 - k.smoothstep(.045, .075, X.x))
    col = k.mix(col, black, mane)
    col = k.mix(col, k.hex('#8a7263'), ball(X, (.112, -.872, .882), .046, .012))                  # eye ring
    col = k.mix(col, black, ball(X, (.114, -.875, .880), .0255, .002))
    col = k.mix(col, pale, ball(X, (.128, -.892, .892), .0065, .0015))
    col = k.mix(col, black, ball(X, (.128, -.735, 1.045), (.030, .045, .048), .006))              # inner ear
    col = k.mix(col, pale, k.smoothstep(1.032, 1.056, m.z) * k.smoothstep(.09, .11, m.x))         # white ear tips
    hoof = (1 - k.smoothstep(.048, .058, k.P.z)) * (band(k.P.y, -.50, -.405, .006) + band(k.P.y, .24, .345, .006))
    col = k.mix(col, k.hex('#8d775f'), hoof)
    return painted(col, .017, .2, stroke=.17)


# ---------- iguana ----------

IG_TAIL = [(0, .165, .108), (0, .275, .085), (0, .385, .060), (0, .495, .040), (0, .60, .029), (0, .70, .022),
           (0, .80, .017), (0, .89, .012), (0, .98, .008)]
IG_TAIL_R = [.052, .041, .032, .026, .021, .017, .013, .009, .004]
# along the back: (y, z of the skin under the spine, height, bone)
IG_CREST = [(-.232, .236, .020), (-.205, .232, .032), (-.174, .216, .040), (-.140, .196, .042), (-.106, .183, .040),
            (-.072, .180, .038), (-.038, .179, .036), (-.004, .178, .034), (.030, .176, .032), (.064, .173, .029),
            (.098, .170, .026), (.132, .165, .024), (.166, .158, .021), (.200, .146, .018), (.236, .132, .015),
            (.275, .122, .012)]


def iguana_shape():
    s, b = Sculpt(), {}
    b['hips'] = ((0, .145, .112), (0, .055, .115), None)
    b['spine'] = ((0, .055, .115), (0, -.03, .117), 'hips')
    b['chest'] = ((0, -.03, .117), (0, -.12, .13), 'spine')
    b['neck'] = ((0, -.12, .135), (0, -.21, .185), 'chest')
    b['head'] = ((0, -.21, .19), (0, -.355, .185), 'neck')
    b['dewlap'] = ((0, -.19, .15), (0, -.215, .065), 'neck')
    s.ell('hips', (0, .125, .112), (.062, .090, .056), .035)
    s.ell('spine', (0, .030, .112), (.074, .115, .065), .035)
    s.ell('chest', (0, -.080, .122), (.066, .095, .062), .035)
    s.cap('neck', (0, -.11, .132), (0, -.22, .188), .054, .042, .025)
    s.ell('head', (0, -.255, .198), (.052, .070, .045), .016)
    s.cap('head', (0, -.27, .197), (0, -.352, .186), .039, .024, .012)                          # wedge snout
    s.cap('head', (0, -.235, .172), (0, -.338, .170), .034, .017, .01)                          # jaw
    for _, x in SIDES:
        s.ell('head', (x * .036, -.232, .180), (.027, .035, .029), .01)                         # jowl
        s.ell('head', (x * .039, -.268, .221), (.018, .024, .013), .008)                        # brow
        s.ell('head', (x * .045, -.274, .206), (.012, .013, .012), .003)                     # eye
    s.ell('dewlap', (0, -.205, .125), (.0085, .050, .062), .012, pitch=-18)
    for side, x in SIDES:
        for end, ys, parent in (('F', (-.085, -.048, -.100, -.135), 'chest'), ('H', (.120, .082, .155, .122), 'hips')):
            name = end + side
            hip, knee = (x * .048, ys[0], .112), (x * .150, ys[1], .128)
            ankle, toe = (x * .172, ys[2], .030), (x * .196, ys[3], .008)
            leg(b, name, [hip, knee, ankle, toe], parent)
            thick = 1.12 if end == 'F' else 1.32
            s.cap(name + 'u', hip, knee, .034 * thick, .022 * thick, .018)
            s.cap(name + 'l', knee, ankle, .022 * thick, .015, .008)
            s.cap(name + 'f', ankle, (x * .184, (ys[2] + ys[3]) / 2, .014), .016, .017, .008)
            base = np.array((x * .184, (ys[2] + ys[3]) / 2, .012))
            for ang, ln in ((-28, .048), (8, .060), (44, .064), (84, .046)):
                a = np.radians(ang)
                tip = base + (x * np.sin(a) * ln, -np.cos(a) * ln, -.005)
                s.cap(name + 'f', tuple(base), tuple(tip), .0105, .0055, .004)
    chain(b, 'tail', IG_TAIL, 'hips')
    for i in range(8):
        s.cap(f'tail{i}', IG_TAIL[i], IG_TAIL[i + 1], IG_TAIL_R[i], IG_TAIL_R[i + 1], .003)
    return s, b


def crest():
    """Spines down the back: thin leaning wedges, six triangles each."""
    v, f = [], []
    for i, (y, z, h) in enumerate(IG_CREST):
        n, w, ln = len(v), .006, .019
        h *= 1.12 if i % 2 == 0 else .86
        v += [(-w, y, z - .014), (0, y - ln, z - .012), (w, y, z - .014), (0, y + ln, z - .012),
              (0, y + h * .55, z + h)]
        f += [(n, n + 1, n + 4), (n + 1, n + 2, n + 4), (n + 2, n + 3, n + 4), (n + 3, n, n + 4),
              (n, n + 3, n + 2), (n, n + 2, n + 1)]
    return k.mesh(np.array(v, float), np.array(f))


@k.material
def iguana_skin():
    p = ragged(.01, .014)
    fine = ragged(.006, .004)
    z = p.z
    m = k.vec(k.abs(fine.x), fine.y, fine.z)
    X = k.vec(k.abs(k.P.x), k.P.y, k.P.z)
    green, deep, belly = k.hex('#5c9a3c'), k.hex('#2e5d33'), k.hex('#c3cc77')
    black, shield = k.hex('#12160c'), k.hex('#b9d3b4')
    col = k.mix(green, k.hex('#3f9a7a'), ball(p, (0, -.14, .16), (.11, .11, .08), .04))          # turquoise shoulders
    col = k.mix(col, deep, k.smoothstep(.145, .185, z) * band(p.y, -.12, .17, .03))
    stripes = k.smoothstep(.45, .8, k.sin(p.y / .064 * 2 * np.pi + k.abs(p.x) * 40)) * band(p.y, -.09, .15, .02)
    col = k.mix(col, deep, stripes * k.smoothstep(.09, .12, z))
    col = k.mix(col, belly, (1 - k.smoothstep(.075, .10, z)) * (1 - k.smoothstep(.055, .085, k.abs(p.x))) * band(p.y, -.2, .18, .03))
    col = k.mix(col, k.hex('#7a8c3a'), 1 - k.smoothstep(.022, .045, X.z + .03 * (1 - k.smoothstep(.11, .15, X.x))))   # feet
    # head
    col = k.mix(col, k.hex('#86b352'), ball(m, (0, -.33, .195), (.06, .08, .05), .015))
    col = k.mix(col, shield, ball(m, (.060, -.228, .170), (.024, .023, .023), .002))              # big cheek scale
    col = k.mix(col, deep, ball(m, (.060, -.228, .170), (.024, .011, .011), .002))
    mouth = band(k.P.z, .1750, .1805, .0012) * band(k.P.y, -.375, -.245, .004)
    col = k.mix(col, black, mouth)
    col = k.mix(col, k.hex('#d8d49a'), band(k.P.z, .162, .1745, .002) * band(k.P.y, -.37, -.25, .006))
    col = k.mix(col, black, ball(X, (.015, -.367, .194), .0052, .0012))                           # nostril
    col = k.mix(col, deep, ball(X, (.049, -.275, .207), .0205, .003))
    col = k.mix(col, k.hex('#f0952b'), ball(X, (.051, -.277, .207), .0136, .0012))
    col = k.mix(col, black, ball(X, (.057, -.280, .207), .0072, .001))
    col = k.mix(col, k.hex('#fff2d0'), ball(X, (.059, -.285, .212), .0028, .0006))
    # dewlap: warm, dark at the lip
    flap = (1 - k.smoothstep(.009, .013, X.x)) * (1 - k.smoothstep(.125, .14, k.P.z + (k.P.y + .2) * .2)) * band(k.P.y, -.28, -.15, .01)
    warm = k.mix(k.hex('#e0a832'), k.hex('#f0d060'), k.smoothstep(.4, .7, k.sin((k.P.z + k.P.y) / .019 * 2 * np.pi)))
    col = k.mix(col, k.mix(warm, k.hex('#8d5a22'), 1 - k.smoothstep(.068, .088, k.P.z)), flap)
    # banded tail
    d, at = along(ragged(.008, .006), IG_TAIL)
    tail = (1 - k.smoothstep(.058, .068, d)) * k.smoothstep(.02, .05, at)
    ring = k.smoothstep(-.1, .3, k.sin((at - .02) / .125 * 2 * np.pi))
    rings = k.mix(k.mix(green, k.hex('#b7ae58'), k.smoothstep(.2, .7, at)), k.hex('#263322'), ring)
    col = k.mix(col, rings, tail)
    # crest: amber, darker at the root
    y = k.P.y
    top = k.interp(y, [c[0] for c in IG_CREST], [c[1] for c in IG_CREST])
    fin = (1 - k.smoothstep(.006, .008, X.x)) * k.smoothstep(-.004, .006, k.P.z - top) * band(y, -.25, .30, .006)
    col = k.mix(col, k.mix(k.hex('#c9772c'), k.hex('#f2cd6a'), k.smoothstep(.004, .03, k.P.z - top)), fin)
    return painted(col, .0035, .035, stroke=.16, rough=.62)


# ---------- assets ----------

def settings(size, cage):
    return dict(cls='prop', lod=[], ground=None, shade_deg=180, size=size, maps={'normal': size, 'orm': size // 2},
                cap_kb=400, bake=dict(samples=6, ao_rays=0, mat_ao_rays=24, cage=cage, depth=cage * 4, sharpen=.3,
                                      smooth_deg=180))


@k.asset('coati', tris=3000, names={'rig': 'coati_rig'}, **settings(512, .007))
def coati():
    s, bones = coati_shape()
    high, low, rig = finish(s, bones, .0055, 2990, .012)
    return {'coati': k.Part(high, mat=coati_skin(), low=low, shade=180), 'rig': rig}


@k.asset('tapir', tris=3500, names={'rig': 'tapir_rig'}, **settings(1024, .016))
def tapir():
    s, bones = tapir_shape()
    high, low, rig = finish(s, bones, .011, 3490, .028)
    return {'tapir': k.Part(high, mat=tapir_skin(), low=low, shade=180), 'rig': rig}


@k.asset('iguana', tris=2500, names={'rig': 'iguana_rig'}, **settings(512, .004))
def iguana():
    s, bones = iguana_shape()
    spines = crest()
    high, low, rig = finish(s, bones, .0032, 2495, .007, extra=spines)
    return {'iguana': k.Part(high, mat=iguana_skin(), low=low, shade=180), 'rig': rig}
