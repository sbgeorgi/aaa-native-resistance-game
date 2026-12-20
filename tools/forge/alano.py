"""Alano espanol forge: the 1495 Hispaniola war dog. 0.18 track T1-alano (SPEC 4, SPEC-AMEND 2, 22, 27).

Headless Blender only, one process per step (sheets run in parallel):
  blender -b --factory-startup --python-exit-code 1 --python tools/forge/alano.py -- --only alano
      forge: public/creatures/alano.glb, alano-lod.glb, assets/creature-source/alano.meta.json (refuses to overwrite without --only)
  blender -b --factory-startup --python-exit-code 1 --python tools/forge/alano.py -- --sheet <round> --view main|gait|8m|20m --out <dir>
      review sheet rendered from the shipped GLB beside the 0.17 soldier
No third-party input: the body is a new metaball sculpt from X's hound joint and radius list (iterate-3d-enemy-assets
tools/forge-bestiary.py:101-175), read and ported here by hand as data, widened into a molosser. Nothing from X is run.
Pipeline: metaballs (ellipsoids, ball chains for tapered limbs: smooth unions) -> mesh -> voxel remesh -> smooth -> fur grain
displacement -> brindle painted per vertex -> collapse-decimate to 14k with a cut mouth, iron collar and canines -> Cycles bake
of base, normal and ORM -> 24 bones, heat weights (jaw masked) -> clips keyed from IK targets -> 14k / 3.5k GLBs, Meshopt.
Fail loudly: no catch-all except; every self-check raises.
"""
import argparse
import json
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402

ID = 'alano'
FPS = 30
TRIS = (14000, 3500)
BONES_META = {'root': 'Hips', 'head': 'Head', 'neck': 'Neck', 'spine': ['Spine', 'Chest'], 'jaw': 'Jaw'}
SOURCE_NOTE = 'Tideborn metaball sculpt (no third-party input) from the X hound joint and radius list, ported by hand'
T_START = time.time()


def log(*a):
    print(f'[alano {time.time() - T_START:6.1f}s]', *a, flush=True)


# ---------------------------------------------------------------- data, in X's frame: Y up, -Z forward, left side at -x
# Ported by hand from X forge-bestiary.py hound() (joints J, radii R, sculpt list). Changes for an alano (molosser):
# thicker limbs and neck, broader skull and chest, a shorter broad muzzle (nose -.905 not -.93), cheek muscles, no eye sockets.
SC = 0.732  # X units -> metres; withers land at 0.62 m (printed as a self-check)
TH = 0.6    # metaball threshold
J = dict(pelvis=(0, .66, .36), lumbar=(0, .655, .08), thorax=(0, .63, -.20), neckb=(0, .70, -.40), headb=(0, .83, -.60),
         nose=(0, .82, -.905), jawh=(0, .80, -.66), chin=(0, .78, -.865),
         tail=[(0, .70, .55), (0, .655, .66), (0, .575, .755), (0, .495, .83), (0, .43, .89)],
         sh=(-.125, .60, -.30), el=(-.13, .385, -.21), wr=(-.125, .115, -.245), toe=(-.125, .022, -.31),
         hip=(-.105, .62, .40), st=(-.125, .40, .31), hk=(-.118, .20, .505), pj=(-.118, .05, .468), ht=(-.118, .018, .39))
R = dict(fu=(.11, .075), fl=(.066, .049), fp=(.045, .045), hu=(.13, .074), hl=(.066, .038), hm=(.033, .031), hp=(.034, .038),
         tail=[.046, .036, .027, .019, .012])
DV = (0, -.085, .075)  # the head rides low and close on a short bull neck (X)
MOUTH = dict(hinge_z=-.585, corner_z=-.615, y_back=.722, y_front=.708, z_front=-.83)  # shifted X frame


class Sculpt:
    def __init__(s):
        s.items = []

    @staticmethod
    def mir(b):
        return b[:-1] + 'R' if b.endswith('L') else b

    def ell(s, bone, c, r, k=.03, rot=None, m=False, sub=False):
        r = tuple(r) if hasattr(r, '__len__') else (r, r, r)
        rm = Euler([math.radians(d) for d in rot], 'XYZ').to_matrix() if rot else Matrix.Identity(3)
        s.items.append(dict(kind='e', bone=bone, c=Vector(c), r=Vector(r), R=rm, k=k, neg=sub))
        if m:
            M = Matrix.Diagonal((-1, 1, 1))
            s.items.append(dict(kind='e', bone=s.mir(bone), c=Vector((-c[0], c[1], c[2])), r=Vector(r), R=M @ rm @ M, k=k, neg=sub))

    def cone(s, bone, a, b, r0, r1, k=.03, m=False):
        s.items.append(dict(kind='c', bone=bone, a=Vector(a), b=Vector(b), r0=r0, r1=r1, k=k, neg=False))
        if m:
            s.items.append(dict(kind='c', bone=s.mir(bone), a=Vector((-a[0], a[1], a[2])), b=Vector((-b[0], b[1], b[2])), r0=r0, r1=r1, k=k, neg=False))

    def shift(s, bones, dv):
        for it in s.items:
            if it['bone'] in bones:
                for key in ('a', 'b', 'c'):
                    if key in it:
                        it[key] = it[key] + Vector(dv)


def hound_sculpt():
    S = Sculpt()
    S.ell('Chest', (0, .595, -.20), (.192, .228, .275), k=.06)
    S.ell('Chest', (-.11, .645, -.29), (.07, .125, .10), k=.05, m=True)  # shoulder blades
    S.ell('Chest', (0, .485, -.33), (.105, .10, .09), k=.05)  # deep brisket
    S.ell('Chest', (-.105, .50, -.27), (.068, .11, .088), k=.04, m=True)  # triceps over the elbow
    S.cone('Spine', (0, .64, -.02), (0, .665, .30), .14, .125, k=.07)
    S.ell('Spine', (0, .55, -.02), (.13, .09, .16), k=.06)  # rib cage tuck into the loin
    S.ell('Hips', (0, .655, .38), (.145, .14, .17), k=.06)
    S.ell('HUL', (-.105, .57, .40), (.088, .14, .13), k=.05, m=True)  # haunch
    S.ell('HUL', (-.105, .48, .43), (.06, .09, .09), k=.04, m=True)  # second thigh
    S.cone('Neck', (0, .69, -.38), (0, .755, -.535), .158, .132, k=.06)
    S.ell('Neck', (0, .625, -.44), (.085, .075, .085), k=.05)  # dewlap
    S.ell('Head', (0, .868, -.68), (.106, .078, .102), k=.04)  # broad flat skull
    S.ell('Head', (-.058, .86, -.66), (.045, .05, .06), k=.03, m=True)  # cheek muscles
    S.ell('Head', (0, .838, -.825), (.07, .054, .08), k=.03)  # broad short muzzle
    S.ell('Head', (-.05, .822, -.745), (.048, .05, .06), k=.03, m=True)  # flews
    S.ell('Head', (-.042, .902, -.738), (.034, .024, .028), k=.02, m=True)  # brow over a marked stop
    S.ell('Head', (0, .848, -.905), (.028, .022, .018), k=.012)  # nose
    S.cone('Head', (-.072, .925, -.648), (-.092, 1.0, -.632), .026, .012, k=.012, m=True)  # cropped ears, short upright points
    S.cone('Jaw', (0, .792, -.71), (0, .785, -.86), .038, .03, k=.02)
    # limbs (X limbs()): FU/FL/FP, HU/HL/HM/HP, four toes a foot, tail chain
    S.cone('FUL', J['sh'], J['el'], *R['fu'], m=True)
    S.cone('FLL', J['el'], J['wr'], *R['fl'], m=True)
    S.cone('FPL', J['wr'], J['toe'], *R['fp'], k=.02, m=True)
    S.cone('HUL', J['hip'], J['st'], *R['hu'], k=.045, m=True)
    S.cone('HLL', J['st'], J['hk'], *R['hl'], m=True)
    S.cone('HML', J['hk'], J['pj'], *R['hm'], k=.02, m=True)
    S.cone('HPL', J['pj'], J['ht'], *R['hp'], k=.02, m=True)
    for bone, tip in (('FPL', J['toe']), ('HPL', J['ht'])):
        for i in range(4):
            u = i - 1.5
            S.ell(bone, (tip[0] + u * .023, tip[1] + .007, tip[2] - .012 + abs(u) * .012), (.021, .019, .03), k=.008, m=True)
    t = J['tail']
    for i in range(len(t) - 1):
        S.cone(f'Tail{i + 1}', t[i], t[i + 1], R['tail'][i], R['tail'][i + 1], k=.03)
    S.shift({'Head', 'Jaw'}, DV)
    return S


def joints():
    out = dict(J)
    for k in ('headb', 'nose', 'jawh', 'chin'):
        out[k] = tuple(Vector(J[k]) + Vector(DV))
    return out


def quad_bones(Jx):
    """X quad_bones(): 24 bones (Hips, Spine, Chest, Neck, Head, Jaw, Tail1-4, FU/FL/FP + HU/HL/HM/HP a side)."""
    B = [('Hips', Jx['pelvis'], Jx['lumbar'], None), ('Spine', Jx['lumbar'], Jx['thorax'], 'Hips'), ('Chest', Jx['thorax'], Jx['neckb'], 'Spine'),
         ('Neck', Jx['neckb'], Jx['headb'], 'Chest'), ('Head', Jx['headb'], Jx['nose'], 'Neck'), ('Jaw', Jx['jawh'], Jx['chin'], 'Head')]
    t = Jx['tail']
    for i in range(len(t) - 1):
        B.append((f'Tail{i + 1}', t[i], t[i + 1], f'Tail{i}' if i else 'Hips'))
    for s, sx in (('L', 1), ('R', -1)):
        def m(p, sx=sx):
            return (p[0] * sx, p[1], p[2])
        B += [(f'FU{s}', m(Jx['sh']), m(Jx['el']), 'Chest'), (f'FL{s}', m(Jx['el']), m(Jx['wr']), f'FU{s}'), (f'FP{s}', m(Jx['wr']), m(Jx['toe']), f'FL{s}'),
              (f'HU{s}', m(Jx['hip']), m(Jx['st']), 'Hips'), (f'HL{s}', m(Jx['st']), m(Jx['hk']), f'HU{s}'), (f'HM{s}', m(Jx['hk']), m(Jx['pj']), f'HL{s}'),
              (f'HP{s}', m(Jx['pj']), m(Jx['ht']), f'HM{s}')]
    return B


# X frame -> Blender: X (x, y, z) -> glTF (-x, y, -z) so the dog faces glTF +Z like the hog and jaguar sources,
# -> Blender (gx, -gz, gy) = (-x, z, y). Blender forward is -Y, the dog's left is Blender -X (glTF +X).
P3 = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))


def B(p):
    return Vector((-p[0], p[2], p[1])) * SC


def to_x(P):
    """Blender (n,3) -> X frame (unscaled when P is a direction)."""
    return np.stack([-P[:, 0], P[:, 2], P[:, 1]], 1)


# ---------------------------------------------------------------- metaballs
# Blender's metaball field is s * (1 - d^2 / R^2)^3 per element; the surface is where the sum reaches TH.
def stiff_ell(k, r):
    """Stiffness and surface factor c (surface at c * radius) so the blend zone outside an ellipsoid is about k."""
    c = 1 / (1 + k / r)
    s = TH / (1 - c * c) ** 3
    if s > 10:
        s = 10.0
        c = math.sqrt(1 - (TH / s) ** (1 / 3))
    return s, c


def chain_ball(rho, k, h):
    """Radius and stiffness of balls spaced h along a line so the summed field crosses TH at distance rho (blend ~k)."""
    R_ = rho + k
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


def add_ellipsoid(mb, c, r, rot, k, neg):
    s, cf = stiff_ell(k, min(r))
    el = mb.elements.new(type='ELLIPSOID')
    el.co = c
    el.radius = 1 / cf
    el.size_x, el.size_y, el.size_z = r[0], r[1], r[2]
    el.rotation = rot.to_quaternion()
    el.stiffness = s
    el.use_negative = neg


def add_chain(mb, a, b, r0, r1, k):
    L = (b - a).length
    amin = min(math.sqrt((r + k) ** 2 - r * r) for r in (r0, r1))
    n = max(2, math.ceil(L / (0.4 * amin)))
    h = L / n
    for i in range(n):  # midpoints, so chains sharing an end tile without a doubled ball
        u = (i + .5) / n
        s, Rb = chain_ball(r0 + (r1 - r0) * u, k, h)
        el = mb.elements.new(type='BALL')
        el.co = a.lerp(b, u)
        el.radius = Rb
        el.stiffness = s


def new_metaball(name, res):
    mb = bpy.data.metaballs.new(name)
    mb.resolution = mb.render_resolution = res
    mb.threshold = TH
    ob = bpy.data.objects.new(name, mb)
    bpy.context.scene.collection.objects.link(ob)
    return mb, ob


def to_mesh(ob, name):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def verts(o):
    co = np.empty(len(o.data.vertices) * 3, dtype=np.float64)
    o.data.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def calibrate():
    """Self-check of the field model: an ellipsoid and a ball chain must come out at their asked radii (+-12%)."""
    mb, ob = new_metaball('calE', 0.004)
    add_ellipsoid(mb, Vector((0, 0, 0)), (0.10, 0.05, 0.07), Matrix.Identity(3), 0.03, False)
    e = to_mesh(ob, 'calE_m')
    mb2, ob2 = new_metaball('calC', 0.004)
    add_chain(mb2, Vector((0, -0.2, 0)), Vector((0, 0.2, 0)), 0.05, 0.05, 0.03)
    c = to_mesh(ob2, 'calC_m')
    ve, vc = verts(e), verts(c)
    got_e = np.ptp(ve, 0) / 2
    mid = vc[np.abs(vc[:, 1]) < 0.05]
    got_c = np.ptp(mid[:, 0]) / 2
    for o in (ob, ob2, e, c):
        bpy.data.objects.remove(o, do_unlink=True)
    log('calibrate: ellipsoid semi-axes', got_e.round(4).tolist(), 'want [0.1, 0.05, 0.07]; chain radius', round(float(got_c), 4), 'want 0.05')
    if np.any(np.abs(got_e / np.array([0.10, 0.05, 0.07]) - 1) > 0.12) or abs(got_c / 0.05 - 1) > 0.12:
        raise RuntimeError(f'metaball field model off: ellipsoid {got_e}, chain {got_c}')


def build_metaball(S, res):
    mb, ob = new_metaball('alano_mb', res)
    for it in S.items:
        k = it['k'] * SC
        if it['kind'] == 'e':
            r = it['r'] * SC
            add_ellipsoid(mb, B(it['c']), (r.x, r.z, r.y), P3 @ it['R'] @ P3.transposed(), k, it['neg'])
        else:
            add_chain(mb, B(it['a']), B(it['b']), it['r0'] * SC, it['r1'] * SC, k)
    log('metaball elements', len(mb.elements))
    return ob


# ---------------------------------------------------------------- helpers
def override(o, sel=None):
    sel = sel or [o]
    bpy.context.view_layer.update()
    for x in bpy.context.view_layer.objects:
        if x is not None:
            x.select_set(x in sel)
    bpy.context.view_layer.objects.active = o
    return bpy.context.temp_override(object=o, active_object=o, selected_objects=sel, selected_editable_objects=sel)


def apply_mod(o, mod):
    with override(o):
        bpy.ops.object.modifier_apply(modifier=mod.name)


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

    def h(o):
        q = i + o
        return np.modf(np.abs(np.sin(q @ np.array([127.1, 311.7, 74.7]) + seed * 3.7) * 43758.5453))[0]
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (t[:, 0] if dx else 1 - t[:, 0]) * (t[:, 1] if dy else 1 - t[:, 1]) * (t[:, 2] if dz else 1 - t[:, 2])
                out = out + w * h(np.array([dx, dy, dz]))
    return out


def fbm(P, f, seed, octaves=4):
    s, a, tot = 0, 1.0, 0
    for o in range(octaves):
        s = s + a * vnoise(P, f * 2 ** o, seed + o)
        tot += a
        a *= .5
    return s / tot


def mouth_y(z):
    m = MOUTH
    u = np.clip((z - m['hinge_z']) / (m['z_front'] - m['hinge_z']), 0, 1)
    return m['y_back'] + (m['y_front'] - m['y_back']) * u


def jaw_mask(Px):
    """1 on the lower jaw (below the lip line, forward of the hinge), blended over 1.2 cm at the hinge (shifted X frame)."""
    x, y, z = Px[:, 0], Px[:, 1], Px[:, 2]
    below = smoothstep(.006, -.006, y - mouth_y(z))
    fwd = smoothstep(MOUTH['hinge_z'] + .006, MOUTH['hinge_z'] - .012, z)
    return below * fwd * smoothstep(.10, .085, np.abs(x)) * smoothstep(.62, .64, y)


# ---------------------------------------------------------------- dense sculpt and paint
def dense_body():
    S = hound_sculpt()
    ob = build_metaball(S, 0.005)
    hp = to_mesh(ob, 'alano_hp')
    bpy.data.objects.remove(ob, do_unlink=True)
    log('metaball mesh', len(hp.data.vertices), 'verts')
    m = hp.modifiers.new('remesh', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = 0.0035
    apply_mod(hp, m)
    m = hp.modifiers.new('smooth', 'LAPLACIANSMOOTH')
    m.iterations = 4
    m.lambda_factor = 0.6
    m.use_volume_preserve = True
    apply_mod(hp, m)
    tex = bpy.data.textures.new('fur_grain', 'CLOUDS')
    tex.noise_scale = 0.006
    tex.noise_depth = 2
    m = hp.modifiers.new('grain', 'DISPLACE')
    m.texture = tex
    m.texture_coords = 'LOCAL'
    m.strength = 0.0014
    m.mid_level = 0.5
    apply_mod(hp, m)
    for p in hp.data.polygons:
        p.use_smooth = True
    log('dense body', len(hp.data.polygons), 'faces')
    return hp


def paint_body(hp):
    me = hp.data
    P = verts(hp)
    N = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('normal', N)
    Px, Nx = to_x(P) / SC, to_x(N.reshape(-1, 3))
    x, y, z = Px[:, 0], Px[:, 1], Px[:, 2]
    ny = Nx[:, 1]
    fawn, deep, dark, mask, pale = srgb('#7a5433'), srgb('#4a301b'), srgb('#170f09'), srgb('#15100d'), srgb('#9a8062')
    head = smoothstep(-.47, -.56, z) * smoothstep(.6, .68, y)
    C = mix(np.tile(fawn, (len(P), 1)), deep, smoothstep(.35, .75, fbm(Px, 5, 1)))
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
    eyes = np.zeros(len(P))
    pupil = np.zeros(len(P))
    for sx in (-1, 1):
        d = np.linalg.norm(Px - np.array([sx * .046, .807, -.687]), axis=1)
        eyes = np.maximum(eyes, smoothstep(.019, .014, d))
        pupil = np.maximum(pupil, smoothstep(.011, .007, d))
    C = mix(C, srgb('#6a4317'), eyes)
    C = mix(C, srgb('#080605'), pupil)
    paws = smoothstep(.05, .02, y)
    C = mix(C, srgb('#3a2a1c'), paws * .5)
    rough = np.full(len(P), .82) - .45 * smoothstep(.034, .026, nose) - .65 * eyes - .3 * lips
    log('paint: eye verts', int((eyes > .5).sum()), 'nose verts', int((nose < .03).sum()), 'lip verts', int((lips > .5).sum()))
    if (eyes > .5).sum() < 6 or (nose < .03).sum() < 20:
        raise RuntimeError('paint: eyes or nose missed the surface')
    set_colors(hp, C, np.stack([np.ones(len(P)), rough, np.zeros(len(P))], 1))


def set_colors(o, C, ORM):
    me = o.data
    for name, val in (('Col', C), ('Orm', ORM)):
        if name in me.color_attributes:
            me.color_attributes.remove(me.color_attributes[name])
        a = me.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
        rgba = np.concatenate([val, np.ones((len(val), 1))], 1).astype(np.float32)
        a.data.foreach_set('color', rgba.ravel())


# ---------------------------------------------------------------- kit geometry: collar, canines
def mesh_from(name, V, F):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in V], [], [tuple(f) for f in F])
    me.validate()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    for p in me.polygons:
        p.use_smooth = True
    return o


def collar(hp):
    """Leather band on the neck surface (ray-cast per angle) with 12 iron spikes; returns (object, per-vertex iron flag)."""
    bvh = BVHTree.FromObject(hp, bpy.context.evaluated_depsgraph_get())
    c0 = B((0, .728, -.47))
    ax = (P3 @ Vector((0, .065, -.155))).normalized()
    u = ax.cross(Vector((1, 0, 0))).normalized()
    w = ax.cross(u).normalized()
    n, half, thick = 32, .021, .011
    V, F, iron = [], [], []
    rings = []
    for i in range(n):
        a = 2 * math.pi * i / n
        d = (math.cos(a) * u + math.sin(a) * w).normalized()
        hit = bvh.ray_cast(c0, d, 0.5)
        if hit[0] is None:
            raise RuntimeError(f'collar: no neck surface at angle {i}')
        r = (hit[0] - c0).length + .002
        base = len(V)
        for off, rr in ((-half, r), (-half, r + thick), (half, r + thick), (half, r)):
            V.append(c0 + ax * off + d * rr)
            iron.append(0)
        rings.append((base, d, r + thick))
    for i in range(n):
        a0, b0 = rings[i][0], rings[(i + 1) % n][0]
        for k in range(4):
            F.append((a0 + k, a0 + (k + 1) % 4, b0 + (k + 1) % 4, b0 + k))
    for s in range(12):
        i = s * n // 12
        a = 2 * math.pi * i / n
        d = rings[i][1]
        tang = (-math.sin(a) * u + math.cos(a) * w).normalized()
        root = c0 + d * (rings[i][2] - .002)
        tip = root + d * .036
        base = len(V)
        for k in range(6):
            b = 2 * math.pi * k / 6
            V.append(root + (math.cos(b) * ax + math.sin(b) * tang) * .0085)
            iron.append(1)
        V.append(tip)
        iron.append(1)
        for k in range(6):
            F.append((base + k, base + (k + 1) % 6, base + 6))
    o = mesh_from('alano_collar', V, F)
    fix_normals_outward(o, c0)
    return o, np.array(iron, dtype=float)


def canines():
    """Four canines (6-sided cones): uppers on Head, lowers on Jaw; hidden in the lips at rest, bared when the jaw opens."""
    V, F, jaw = [], [], []
    dv = Vector(DV)
    for sx in (-1, 1):
        for root, tip, r, on_jaw in (((sx * .025, .806, -.872), (sx * .027, .768, -.866), .0075, 0),
                                     ((sx * .021, .788, -.855), (sx * .024, .826, -.859), .0065, 1)):
            a, b = B(Vector(root) + dv), B(Vector(tip) + dv)
            ax = (b - a).normalized()
            p = ax.orthogonal().normalized()
            q = ax.cross(p)
            base = len(V)
            for k in range(6):
                t = 2 * math.pi * k / 6
                V.append(a + (math.cos(t) * p + math.sin(t) * q) * r * SC)
                jaw.append(on_jaw)
            V.append(b)
            jaw.append(on_jaw)
            for k in range(6):
                F.append((base + k, base + (k + 1) % 6, base + 6))
            F.append(tuple(base + k for k in range(5, -1, -1)))
    o = mesh_from('alano_teeth', V, F)
    return o, np.array(jaw, dtype=float)


def fix_normals_outward(o, centre):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for f in bm.faces:
        if f.normal.dot(f.calc_center_median() - centre) < 0:
            f.normal_flip()
    bm.to_mesh(o.data)
    bm.free()


# ---------------------------------------------------------------- low poly, mouth cut
def low_body(hp, target):
    lo = hp.copy()
    lo.data = hp.data.copy()
    lo.name = 'alano'
    bpy.context.scene.collection.objects.link(lo)
    for a in list(lo.data.color_attributes):
        lo.data.color_attributes.remove(a)
    m = lo.modifiers.new('sym_decimate', 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.use_symmetry = True
    m.symmetry_axis = 'X'
    m.ratio = target / lib.tris(lo) * 1.03
    apply_mod(lo, m)
    n = lib.decimate(lo, target)
    log('low body', n, 'tris')
    return lo


def cut_mouth(lo):
    """Split the lip line from mouth corner to mouth corner and close it with a pocket fanned to an inner apex.
    Returns per-vertex jaw weight (1 on the lower-lip side) and marks the pocket faces in the int face attribute 'mouth'."""
    bm = bmesh.new()
    bm.from_mesh(lo.data)
    bm.verts.ensure_lookup_table()
    P = np.array([tuple(v.co) for v in bm.verts])
    Px = to_x(P) / SC
    jm = jaw_mask(Px)
    in_jaw = {f.index for f in bm.faces if all(jm[v.index] > .5 for v in f.verts)}
    zc = MOUTH['corner_z']
    cut = [e for e in bm.edges if len(e.link_faces) == 2
           and ((e.link_faces[0].index in in_jaw) != (e.link_faces[1].index in in_jaw))
           and all(Px[v.index, 2] < zc for v in e.verts) and all(abs(Px[v.index, 0]) < .095 for v in e.verts)]
    if len(cut) < 12:
        raise RuntimeError(f'mouth cut: only {len(cut)} lip edges found')
    jl = bm.faces.layers.int.new('jawf')
    for f in bm.faces:
        f[jl] = int(f.index in in_jaw)
    bmesh.ops.split_edges(bm, edges=cut)
    lay = bm.faces.layers.int.new('mouth')
    bm.verts.ensure_lookup_table()
    jaw_faces = [f for f in bm.faces if f[jl]]
    jaw_set = set(jaw_faces)
    on_jaw = set()
    for f in jaw_faces:
        on_jaw.update(v for v in f.verts)
    border = [e for e in bm.edges if len(e.link_faces) == 1]
    bverts = {v for e in border for v in e.verts}
    cen = sum((v.co for v in bverts), Vector()) / len(bverts)
    hinge = B((0, mouth_y(np.array([MOUTH['hinge_z']]))[0], MOUTH['hinge_z']))
    apex_co = Vector((0, cen.y + (hinge.y - cen.y) * .45, cen.z - .004))
    apex = bm.verts.new(apex_co)
    made = 0
    for e in border:
        lp = e.link_loops[0]
        a, b = lp.vert, lp.link_loop_next.vert
        f = bm.faces.new((b, a, apex))
        f[lay] = 1
        f.smooth = True
        made += 1
    bm.verts.index_update()
    on_head = set()
    for f in bm.faces:
        if f not in jaw_set and not f[lay]:
            on_head.update(f.verts)
    # lip-border verts go rigidly with their side (the two mouth corners, on both sides, split 0.5); the rest keep the
    # smooth geometric mask (cheek blend at the hinge)
    border_w = {v.index: (0.5 if v in on_head else 1.0) if v in on_jaw else 0.0 for v in bverts}
    apex_i = apex.index
    bm.faces.layers.int.remove(jl)
    bm.to_mesh(lo.data)
    bm.free()
    w = jaw_mask(to_x(verts(lo)) / SC)
    for i, x in border_w.items():
        w[i] = x
    w[apex_i] = 0.5
    log('mouth cut:', len(cut), 'lip edges,', made, 'pocket faces')
    return w


# ---------------------------------------------------------------- rig, weights
def build_rig(Jx, dz):
    data = bpy.data.armatures.new('alano_rig')
    arm = bpy.data.objects.new('alano_rig', data)
    bpy.context.scene.collection.objects.link(arm)
    with override(arm):
        bpy.ops.object.mode_set(mode='EDIT')
        eb = {}
        for name, h, t, par in quad_bones(Jx):
            b = data.edit_bones.new(name)
            b.head = B(h) - Vector((0, 0, dz))
            b.tail = B(t) - Vector((0, 0, dz))
            b.roll = 0
            eb[name] = (b, par)
        for name, (b, par) in eb.items():
            if par:
                b.parent = eb[par][0]
                b.use_connect = (eb[par][0].tail - b.head).length < 1e-6
        bpy.ops.object.mode_set(mode='OBJECT')
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    if len(arm.data.bones) != 24:
        raise RuntimeError(f'rig has {len(arm.data.bones)} bones, want 24')
    return arm


def heat_weights(lo, arm):
    with override(arm, [lo, arm]):
        bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    W = weight_matrix(lo, arm)
    dead = np.where(W.sum(1) < 1e-4)[0]
    if len(dead):
        P = verts(lo)
        kd = KDTree(len(P))
        live = np.where(W.sum(1) >= 1e-4)[0]
        for i in live:
            kd.insert(P[i], int(i))
        kd.balance()
        for i in dead:
            W[i] = W[kd.find(P[i])[1]]
        log('heat weights: copied weights onto', len(dead), 'unweighted verts')
    return W


def weight_matrix(o, arm):
    names = [b.name for b in arm.data.bones]
    W = np.zeros((len(o.data.vertices), len(names)))
    gi = {g.index: names.index(g.name) for g in o.vertex_groups if g.name in names}
    for v in o.data.vertices:
        for g in v.groups:
            if g.group in gi:
                W[v.index, gi[g.group]] = g.weight
    return W


def write_weights(o, arm, W):
    names = [b.name for b in arm.data.bones]
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    W = W / np.maximum(W.sum(1, keepdims=True), 1e-9)
    for j, n in enumerate(names):
        g = o.vertex_groups.new(name=n)
        idx = np.where(W[:, j] > 1e-3)[0]
        for i in idx:
            g.add([int(i)], float(W[i, j]), 'REPLACE')


# ---------------------------------------------------------------- bake
def bake_textures(lo, hps):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 4
    mat = bpy.data.materials.new('alano')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    imgs = {}
    for role, size, fill, cs in (('base', 1024, (0.20, 0.035, 0.03, 1), 'sRGB'), ('normal', 1024, (.5, .5, 1, 1), 'Non-Color'),
                                 ('orm', 512, (1, .55, 0, 1), 'Non-Color')):
        img = bpy.data.images.new(f'alano_{role}', size, size, alpha=False)
        img.colorspace_settings.name = cs
        img.generated_color = fill
        node = nt.nodes.new('ShaderNodeTexImage')
        node.image = img
        imgs[role] = (img, node)
    lo.data.materials.clear()
    lo.data.materials.append(mat)
    hmat = bpy.data.materials.new('alano_hp')
    hmat.use_nodes = True
    hn = hmat.node_tree
    hn.nodes.clear()
    attr = hn.nodes.new('ShaderNodeAttribute')
    em = hn.nodes.new('ShaderNodeEmission')
    out = hn.nodes.new('ShaderNodeOutputMaterial')
    hn.links.new(em.outputs[0], out.inputs[0])
    for h in hps:
        h.data.materials.clear()
        h.data.materials.append(hmat)
    for role, kind in (('normal', 'NORMAL'), ('base', 'EMIT'), ('orm', 'EMIT')):
        img, node = imgs[role]
        for n in nt.nodes:
            n.select = False
        node.select = True
        nt.nodes.active = node
        attr.attribute_name = 'Orm' if role == 'orm' else 'Col'
        for l in list(hn.links):
            if l.to_node == em:
                hn.links.remove(l)
        hn.links.new(attr.outputs['Color'], em.inputs['Color'])
        t0 = time.time()
        with override(lo, [*hps, lo]):
            bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.006, max_ray_distance=0.02,
                                margin=6, normal_space='TANGENT', use_clear=False)
        log(f'bake {role} {img.size[0]}px in {time.time() - t0:.1f}s')
    return mat, imgs


def finish_material(mat, imgs):
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    nt.links.new(imgs['base'][1].outputs['Color'], bsdf.inputs['Base Color'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(imgs['normal'][1].outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(imgs['orm'][1].outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])


def pack_image_region(img, box, rgba):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    u0, v0, u1, v1 = box
    px[int(v0 * h):int(math.ceil(v1 * h)), int(u0 * w):int(math.ceil(u1 * w))] = rgba
    img.pixels.foreach_set(px.ravel())
    img.pack()


# ---------------------------------------------------------------- animation
AX = {'X': Vector((1, 0, 0)), 'Y': Vector((0, 1, 0)), 'Z': Vector((0, 0, 1))}
FWD = Vector((0, -1, 0))
LOC_BONES = ('Hips', 'FUL', 'FUR')


class Rig:
    def __init__(s, arm):
        s.arm = arm
        bo = arm.data.bones
        s.rest_inv = {b.name: b.matrix_local.to_3x3().inverted() for b in bo}
        s.leg = {}
        for side in 'LR':
            s.leg['F' + side] = dict(root=bo['FU' + side].head_local.copy(), el=bo['FL' + side].head_local.copy(),
                                     wr=bo['FP' + side].head_local.copy(), toe=bo['FP' + side].tail_local.copy())
            s.leg['H' + side] = dict(root=bo['HU' + side].head_local.copy(), st=bo['HL' + side].head_local.copy(),
                                     hk=bo['HM' + side].head_local.copy(), pj=bo['HP' + side].head_local.copy(), toe=bo['HP' + side].tail_local.copy())
        s.pole = {}  # pole in the rest leg plane, on the side the joint bends toward
        for leg, L in s.leg.items():
            knee, end = (L['el'], L['wr']) if leg[0] == 'F' else (L['st'], L['hk'])
            mid = (L['root'] + end) / 2
            s.pole[leg] = knee + (knee - mid).normalized() * .35
        s.emp = {}
        for name in [f'{k}{s_}' for k in ('tF', 'toeF', 'poleF', 'tH', 'pjH', 'toeH', 'poleH') for s_ in 'LR']:
            e = bpy.data.objects.new('_ik_' + name, None)
            bpy.context.scene.collection.objects.link(e)
            s.emp[name] = e
        pb = arm.pose.bones
        s.cons = []
        for side in 'LR':
            for bone, tgt, pole in (('FL' + side, 'tF' + side, 'poleF' + side), ('HL' + side, 'tH' + side, 'poleH' + side)):
                c = pb[bone].constraints.new('IK')
                c.target, c.pole_target, c.chain_count, c.use_tail = s.emp[tgt], s.emp[pole], 2, True
                s.cons.append(c)
            for bone, tgt in (('FP' + side, 'toeF' + side), ('HM' + side, 'pjH' + side), ('HP' + side, 'toeH' + side)):
                c = pb[bone].constraints.new('DAMPED_TRACK')
                c.target, c.track_axis = s.emp[tgt], 'TRACK_Y'
                s.cons.append(c)

    def q(s, bone, rots):
        q = Quaternion()
        for axis, ang in rots:
            q = q @ Quaternion(s.rest_inv[bone] @ AX[axis], ang)
        return q

    def legs(s, feet, body):
        """feet: {leg: (toe target, fold a, fold b)}; body: Hips offset for the poles."""
        for leg, (T, a, b) in feet.items():
            side, L = leg[1], s.leg[leg]
            if leg[0] == 'F':
                d = L['toe'] - L['wr']
                W = T - Matrix.Rotation(a, 3, 'X') @ d
                s.emp['toeF' + side].location = T
                s.emp['tF' + side].location = W
                s.emp['poleF' + side].location = s.pole[leg] + body
            else:
                dp, dm = L['toe'] - L['pj'], L['pj'] - L['hk']
                Pj = T - Matrix.Rotation(b, 3, 'X') @ dp
                Hk = Pj - Matrix.Rotation(a, 3, 'X') @ dm
                s.emp['toeH' + side].location = T
                s.emp['pjH' + side].location = Pj
                s.emp['tH' + side].location = Hk
                s.emp['poleH' + side].location = s.pole[leg] + body

    def apply(s, P):
        pb = s.arm.pose.bones
        for b in pb:
            b.location = (0, 0, 0)
            b.rotation_quaternion = (1, 0, 0, 0)
        pb['Hips'].location = s.rest_inv['Hips'] @ P.get('loc', Vector())
        for bone, rots in P.get('rot', {}).items():
            pb[bone].rotation_quaternion = s.q(bone, rots)
        for side, g in P.get('glide', {}).items():
            pb['FU' + side].location = s.rest_inv['FU' + side] @ g
        if P.get('jaw'):
            pb['Jaw'].rotation_quaternion = s.q('Jaw', [('X', P['jaw'])])
        ik = P.get('ik', 1.0)
        for c in s.cons:
            c.influence = ik
        if 'feet' in P:
            s.legs(P['feet'], P.get('loc', Vector()))

    def calibrate_poles(s):
        s.apply({'feet': {leg: (L['toe'].copy(), 0, 0) for leg, L in s.leg.items()}})
        for c in s.cons:
            if c.type != 'IK':
                continue
            best = None
            for deg in range(-180, 180, 3):
                c.pole_angle = math.radians(deg)
                bpy.context.view_layer.update()
                pbn = c.id_data.pose.bones
                bone = [b for b in pbn if c in list(b.constraints)][0]
                err = sum((pbn[n].matrix.to_3x3() @ Vector((0, 1, 0)) - s.arm.data.bones[n].matrix_local.to_3x3() @ Vector((0, 1, 0))).length
                          for n in (bone.parent.name, bone.name))
                if best is None or err < best[0]:
                    best = (err, deg)
            c.pole_angle = math.radians(best[1])
            log(f'pole {c.id_data.name}:{c.name} angle {best[1]} rest error {best[0]:.4f}')
            if best[0] > 0.05:  # ~1.5 deg a bone; foot slip and knee side are checked per clip
                raise RuntimeError(f'IK pole calibration failed: rest error {best[0]:.3f}')

    def bake(s, name, nframes, fn, checks=None):
        arm = s.arm
        arm.animation_data_create()
        frames, rec = [], []
        for f in range(nframes + 1):
            t = f / nframes
            P = fn(t)
            s.apply(P)
            bpy.context.view_layer.update()
            pb = arm.pose.bones
            frames.append({b.name: arm.convert_space(pose_bone=b, matrix=b.matrix, from_space='POSE', to_space='LOCAL') for b in pb})
            rec.append(dict(t=t, P=P, toe={leg: (pb[('FP' if leg[0] == 'F' else 'HP') + leg[1]].tail.copy()) for leg in s.leg},
                            el={leg: pb[('FL' if leg[0] == 'F' else 'HL') + leg[1]].head.copy() for leg in s.leg},
                            root={leg: pb[('FU' if leg[0] == 'F' else 'HU') + leg[1]].head.copy() for leg in s.leg},
                            end={leg: pb[('FL' if leg[0] == 'F' else 'HL') + leg[1]].tail.copy() for leg in s.leg}))
        for c in s.cons:
            c.influence = 0.0
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data.action = act
        prev = {}
        for f, mats in enumerate(frames):
            for b in arm.pose.bones:
                loc, rot, _ = mats[b.name].decompose()
                if b.name in prev and prev[b.name].dot(rot) < 0:
                    rot.negate()
                prev[b.name] = rot
                b.rotation_quaternion = rot
                b.keyframe_insert('rotation_quaternion', frame=f)
                if b.name in LOC_BONES:
                    b.location = loc
                    b.keyframe_insert('location', frame=f)
        arm.animation_data.action = None
        for b in arm.pose.bones:
            b.location = (0, 0, 0)
            b.rotation_quaternion = (1, 0, 0, 0)
        act.frame_range = (0, nframes)
        act.use_frame_range = True
        return rec


def gait_feet(rig, t, on, duty, L, h, fold, centre, lift=(0, 0)):
    """Toe targets for a cyclic gait: stance slides the toe back at L / (duty T); swing arcs it forward, folding the paw."""
    feet, stance = {}, {}
    for leg, ph in on.items():
        toe0 = rig.leg[leg]['toe'] + FWD * centre.get(leg[0], 0)
        p = (t - ph) % 1.0
        if p < duty:
            u = p / duty
            T = toe0 + FWD * (L / 2 - L * u)
            roll = 0.45 * sstep(.72, 1.0, u)  # heel lifts at push-off (paw turns toward vertical)
            feet[leg] = (T, 0, roll) if leg[0] == 'H' else (T, roll, 0)
            stance[leg] = True
        else:
            s = (p - duty) / (1 - duty)
            e = 0.5 - 0.5 * math.cos(math.pi * s)
            T = toe0 + FWD * (-L / 2 + L * e) + Vector((0, 0, h * math.sin(math.pi * s) ** 0.8))
            k = math.sin(math.pi * min(1.0, s * 1.15)) if s < 0.87 else 0.0
            carry = 0.45 * (1 - sstep(0, .35, s))  # continues the push-off heel lift
            if leg[0] == 'F':
                feet[leg] = (T, max(fold[0] * k, carry), 0)
            else:
                feet[leg] = (T, -fold[1] * k, max(fold[2] * k, carry))
            stance[leg] = False
    return feet, stance


def clips(rig, run_cfg, walk_cfg):
    rec = {}
    rest_feet = {leg: (L['toe'].copy(), 0, 0) for leg, L in rig.leg.items()}

    def idle(t):
        b = math.sin(2 * math.pi * 2 * t)
        return dict(loc=Vector((0, 0, .003 * b - .004)), feet=rest_feet,
                    rot={'Chest': [('X', .012 * b)], 'Neck': [('Z', .14 * math.sin(2 * math.pi * t)), ('X', -.05)],
                         'Head': [('Z', .08 * math.sin(2 * math.pi * t)), ('X', .04 * math.sin(2 * math.pi * t + 1))],
                         'Tail1': [('Z', .15 * math.sin(2 * math.pi * t)), ('X', -.08)], 'Tail2': [('Z', .1 * math.sin(2 * math.pi * t - .5))]},
                    jaw=.07 + .05 * math.sin(2 * math.pi * 4 * t))

    def walk(t):
        c = walk_cfg
        feet, st = gait_feet(rig, t, c['on'], c['duty'], c['L'], c['h'], c['fold'], c['centre'])
        return dict(loc=Vector((0, 0, -c['low'] + .006 * math.cos(4 * math.pi * t))), feet=feet, glide=glide_vec(rig, feet, c['kappa']),
                    rot={'Hips': [('Y', .03 * math.sin(2 * math.pi * t)), ('Z', .03 * math.sin(2 * math.pi * (t - .1)))],
                         'Chest': [('Z', -.04 * math.sin(2 * math.pi * (t - .1)))],
                         'Neck': [('X', .03 * math.cos(4 * math.pi * t + .6))], 'Head': [('X', -.02 * math.cos(4 * math.pi * t + .6))],
                         'Tail1': [('Z', .14 * math.sin(2 * math.pi * t)), ('X', .06)], 'Tail2': [('Z', .1 * math.sin(2 * math.pi * t - .6))]},
                    jaw=.05)

    def run(t):
        c = run_cfg
        feet, st = gait_feet(rig, t, c['on'], c['duty'], c['L'], c['h'], c['fold'], c['centre'])
        F = math.cos(2 * math.pi * (t - .93))  # +1 gathered (spine flexed), -1 extended
        pitch = .07 * math.sin(2 * math.pi * (t - .45))
        a = c['flex']
        return dict(loc=Vector((0, 0, -c['low'] + .028 * math.cos(4 * math.pi * (t - .43)))), feet=feet, glide=glide_vec(rig, feet, c['kappa']),
                    rot={'Hips': [('X', pitch - .6 * a * F)], 'Spine': [('X', .6 * a * F)], 'Chest': [('X', .6 * a * F)],
                         'Neck': [('X', -.08 * F - .1)], 'Head': [('X', -.6 * (pitch + .6 * a * F) + .05)],
                         'Tail1': [('X', .18 + .1 * math.sin(2 * math.pi * t)), ('Z', .05 * math.sin(2 * math.pi * t))], 'Tail2': [('X', .05)]},
                    jaw=.2)

    def attack(t):
        fe = {k: v for k, v in rest_feet.items()}
        crouch = sstep(0, .4, t) * (1 - sstep(.42, .55, t))
        launch = sstep(.4, .6, t) * (1 - sstep(.8, 1.0, t))
        land = sstep(.62, .8, t) * (1 - sstep(.85, 1.0, t))
        reach = .16 * sstep(.45, .78, t) * (1 - sstep(.86, .98, t))
        for s in 'LR':
            T = rig.leg['F' + s]['toe'].copy()
            lift = .07 * math.sin(math.pi * min(1, max(0, (t - .44) / .36))) if .44 < t < .8 else 0
            step = .03 * math.sin(math.pi * min(1, max(0, (t - .86) / .12))) if .86 < t < .98 else 0
            fe['F' + s] = (T + FWD * reach + Vector((0, 0, lift + step)), .9 * (lift / .07), 0)
            Th = rig.leg['H' + s]['toe'].copy()
            push = sstep(.48, .62, t) * (1 - sstep(.82, .95, t))
            fe['H' + s] = (Th + FWD * (-.06 * push) + Vector((0, 0, .03 * push)), -.3 * push, .5 * push)
        rise = .05 * math.sin(math.pi * min(1, max(0, (t - .45) / .4))) if .45 < t < .85 else 0
        jaw = .12 + .5 * sstep(.45, .72, t) * (1 - sstep(.76, .8, t))
        return dict(loc=Vector((0, -.03 * launch, -.07 * crouch + rise - .02 * land)), feet=fe,
                    rot={'Hips': [('X', .10 * crouch - .12 * launch + .1 * land)], 'Chest': [('X', .06 * crouch)],
                         'Neck': [('X', .22 * crouch - .1 * launch + .25 * land)], 'Head': [('X', -.18 * crouch + .05 * launch - .1 * land)],
                         'Tail1': [('X', -.2 * crouch + .2 * launch)], 'Tail2': [('X', .1 * launch)]},
                    jaw=jaw)

    def hit(t):
        k = sstep(0, .12, t) * (1 - sstep(.3, 1.0, t))
        return dict(loc=Vector((0, .012 * k, -.025 * k)), feet=rest_feet,
                    rot={'Hips': [('Y', .10 * k)], 'Chest': [('Z', .12 * k), ('X', .05 * k)], 'Neck': [('X', -.25 * k), ('Z', -.12 * k)],
                         'Head': [('X', -.12 * k)], 'Tail1': [('X', -.3 * k)]},
                    jaw=.08 + .3 * k)

    death_drop = {'z': None}

    def death(t):
        roll = 1.45 * sstep(.18, .72, t)
        drop = death_drop['z'] * sstep(.08, .74, t) - .015 * math.sin(math.pi * sstep(.72, .9, t))
        buckle = sstep(.02, .3, t) * (1 - sstep(.3, .7, t))
        limp = sstep(.15, .8, t)
        rot = {'Hips': [('Y', roll), ('X', -.12 * buckle)], 'Neck': [('Z', .35 * limp), ('X', .25 * limp)], 'Head': [('Z', .25 * limp)],
               'Tail1': [('Z', .5 * limp)], 'Tail2': [('Z', .3 * limp)], 'Jaw': [], 'Spine': [('Z', .08 * limp)]}
        for s in 'LR':
            rot['FU' + s] = [('X', -.35 * limp), ('Y', -.25 * limp)]
            rot['FL' + s] = [('X', .25 * limp)]
            rot['HU' + s] = [('X', .45 * limp), ('Y', -.25 * limp)]
            rot['HL' + s] = [('X', -.35 * limp)]
        return dict(loc=Vector((.02 * roll, 0, -drop)), rot=rot, ik=0.0, jaw=.15 * limp)

    rec['idle'] = rig.bake('idle', 60, idle)
    rec['walk'] = rig.bake('walk', walk_cfg['frames'], walk)
    rec['run'] = rig.bake('run', run_cfg['frames'], run)
    rec['attack'] = rig.bake('attack', 30, attack)
    rec['hit'] = rig.bake('hit', 12, hit)
    return rec, death, death_drop


def glide_vec(rig, feet, kappa):
    """Scapula glide: the shoulder joint follows the front toe fore and aft by kappa."""
    return {s: Vector((0, kappa * (feet['F' + s][0].y - rig.leg['F' + s]['toe'].y), 0)) for s in 'LR'}


def bend_sign(a, e, b):
    return np.sign((b - a).y * (e - a).z - (b - a).z * (e - a).y)


def gait_report(name, rec, cfg, rig, fps=FPS):
    """Self-checks on a cyclic gait: footfall order, planted-toe slip, knee/elbow side, reach."""
    n = len(rec) - 1
    out = {}
    worst = 0.0
    for leg in ('HL', 'FL', 'HR', 'FR'):
        z = np.array([r['toe'][leg].z for r in rec[:-1]])
        ph = cfg['on'][leg]
        stance = [((r['t'] - ph) % 1.0) < cfg['duty'] * .9 for r in rec[:-1]]
        slip = max((r['toe'][leg] - r['P']['feet'][leg][0]).length for r, s in zip(rec[:-1], stance) if s)
        worst = max(worst, slip)
        out[leg] = dict(on=ph, slip_mm=round(slip * 1000, 1), lift_cm=round(float(z.max() - z.min()) * 100, 1))
    rest = {leg: bend_sign(L['root'], L['el'] if leg[0] == 'F' else L['st'], L['wr'] if leg[0] == 'F' else L['hk']) for leg, L in rig.leg.items()}
    flips = sum(int(bend_sign(r['root'][leg], r['el'][leg], r['end'][leg]) != rest[leg]) for r in rec for leg in rest)
    log(f'{name}: {n} frames at {fps} fps, stride {cfg["v"]:.2f} m/s; feet', json.dumps(out), f'; elbow/stifle flips {flips}')
    if worst > 0.012:
        raise RuntimeError(f'{name}: planted toe slips {worst * 1000:.1f} mm (cap 12): target out of IK reach')
    if flips:
        raise RuntimeError(f'{name}: knee/elbow inverted on {flips} samples')
    return out


def glb_tris(path):
    with open(path, 'rb') as f:
        b = f.read()
    n = int.from_bytes(b[12:16], 'little')
    g = json.loads(b[20:20 + n])
    return sum(g['accessors'][p['indices']]['count'] // 3 for m in g['meshes'] for p in m['primitives'])


# ---------------------------------------------------------------- forge
def forge(overwrite):
    outs = [f'{lib.PUBLIC}/{ID}.glb', f'{lib.PUBLIC}/{ID}-lod.glb', f'{lib.SOURCE}/{ID}.meta.json']
    if not overwrite and any(os.path.exists(p) for p in outs):
        raise FileExistsError(f'{[p for p in outs if os.path.exists(p)]} exist; rerun with --only {ID} to replace them')
    lib.reset()
    sc = bpy.context.scene
    sc.render.fps = FPS
    calibrate()
    hp = dense_body()
    paint_body(hp)
    Pd = verts(hp)
    withers = Pd[np.abs(Pd[:, 1] - B(J['sh']).y) < .05, 2].max()
    log(f'dense: withers {withers:.3f} m (pre-ground), nose-rump {np.ptp(Pd[:, 1]):.3f} m, width {np.ptp(Pd[:, 0]):.3f} m')
    col, iron = collar(hp)
    teeth, tjaw = canines()
    dz = float(Pd[:, 2].min())
    for o in (hp, col, teeth):
        o.data.transform(Matrix.Translation((0, 0, -dz)))
        o.data.update()
    log(f'ground shift {dz * 1000:.1f} mm; withers {withers - dz:.3f} m')
    # collar / teeth colours (HP copies carry them for the bake)
    nc, nt_ = len(col.data.vertices), len(teeth.data.vertices)
    set_colors(col, np.where(iron[:, None] > .5, srgb('#5d6166'), srgb('#352012')),
               np.stack([np.ones(nc), np.where(iron > .5, .38, .6), np.where(iron > .5, .9, 0)], 1))
    set_colors(teeth, np.tile(srgb('#e2d5b6'), (nt_, 1)), np.stack([np.ones(nt_), np.full(nt_, .35), np.zeros(nt_)], 1))
    col_hp, teeth_hp = col.copy(), teeth.copy()
    col_hp.data, teeth_hp.data = col.data.copy(), teeth.data.copy()
    for o in (col_hp, teeth_hp):
        sc.collection.objects.link(o)
    kit_tris = lib.tris(col) + lib.tris(teeth)
    lo = low_body(hp, TRIS[0] - kit_tris - 120)
    jw = cut_mouth(lo)
    Jx = joints()
    arm = build_rig(Jx, dz)
    W = heat_weights(lo, arm)
    names = [b.name for b in arm.data.bones]
    ji, hi = names.index('Jaw'), names.index('Head')
    head_like = W[:, hi] + W[:, ji]
    W[:, ji] = 0
    W = W * (1 - jw[:, None])
    W[:, ji] = jw
    near_head = (head_like > .3) & (jw < .5)
    W[near_head, hi] = np.maximum(W[near_head, hi], head_like[near_head] * (1 - jw[near_head]))
    write_weights(lo, arm, W)
    # collar: weights of the nearest body vertex; canines: rigid on Head / Jaw
    Pl = verts(lo)
    kd = KDTree(len(Pl))
    for i, p in enumerate(Pl):
        kd.insert(p, i)
    kd.balance()
    Wc = np.array([W[kd.find(p)[1]] for p in verts(col)])
    Wc[:, ji] = 0
    Wt = np.zeros((nt_, len(names)))
    Wt[:, hi], Wt[:, ji] = 1 - tjaw, tjaw
    for o, Wx in ((col, Wc), (teeth, Wt)):
        for a in list(o.data.color_attributes):
            o.data.color_attributes.remove(a)
        write_weights(o, arm, Wx)
    with override(lo, [lo, col, teeth]):
        bpy.ops.object.join()
    log('joined low mesh', lib.tris(lo), 'tris')
    # UVs: smart project, then the mouth pocket into a reserved corner painted after the bake
    with override(lo):
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
        bpy.ops.object.mode_set(mode='OBJECT')
    uv = lo.data.uv_layers.active.data
    mouth = np.zeros(len(lo.data.polygons), dtype=np.int32)
    lo.data.attributes['mouth'].data.foreach_get('value', mouth)
    uvs = np.empty(len(uv) * 2)
    uv.foreach_get('uv', uvs)
    uvs = uvs.reshape(-1, 2)
    uvs[:, 0] *= 0.965
    box = (0.97, 0.0, 1.0, 0.03)
    for p in lo.data.polygons:
        if mouth[p.index]:
            for k, li in enumerate(p.loop_indices):
                uvs[li] = (0.975 + 0.01 * k, 0.005 + 0.008 * (k % 2))
    uv.foreach_set('uv', uvs.ravel())
    lo.data.attributes.remove(lo.data.attributes['mouth'])
    mat, imgs = bake_textures(lo, [hp, col_hp, teeth_hp])
    pack_image_region(imgs['base'][0], box, (0.16, 0.035, 0.03, 1))
    pack_image_region(imgs['normal'][0], box, (.5, .5, 1, 1))
    pack_image_region(imgs['orm'][0], box, (1, .45, 0, 1))
    for role in ('base', 'normal', 'orm'):
        imgs[role][0].pack()
    finish_material(mat, imgs)
    for o in (hp, col_hp, teeth_hp):
        bpy.data.objects.remove(o, do_unlink=True)
    sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [i.identifier for i in sc.render.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
    lo.parent = arm
    # clips from IK
    rig = Rig(arm)
    rig.calibrate_poles()
    walk_cfg = dict(on={'HL': 0, 'FL': .25, 'HR': .5, 'FR': .75}, duty=.6, frames=24, L=.40, h=.05, fold=(1.2, .45, .7),
                    centre={'F': .0, 'H': .0}, kappa=.3, low=.012)
    run_cfg = dict(on={'HL': 0, 'HR': .1, 'FR': .5, 'FL': .6}, duty=.27, frames=12, L=.52, h=.09, fold=(1.7, .6, .9),
                   centre={'F': .05, 'H': .07}, kappa=.35, low=.03, flex=.18)
    for c in (walk_cfg, run_cfg):
        c['v'] = c['L'] / (c['duty'] * c['frames'] / FPS)
    rec, death, death_drop = clips(rig, run_cfg, walk_cfg)
    gait = {'walk': gait_report('walk', rec['walk'], walk_cfg, rig), 'run': gait_report('run', rec['run'], run_cfg, rig)}
    hips_h = arm.data.bones['Hips'].head_local.z
    death_drop['z'] = hips_h - .15
    for attempt in range(2):
        if 'death' in bpy.data.actions:
            bpy.data.actions.remove(bpy.data.actions['death'])
        rig.bake('death', 36, death)
        lib.pose_at(arm, 'death', 1.0)
        lo_z = lib.bbox([lo])[0].z
        log(f'death end: lowest point {lo_z * 1000:.1f} mm (drop {death_drop["z"]:.3f})')
        if abs(lo_z) < .008:
            break
        death_drop['z'] += lo_z
    for b in arm.pose.bones:
        for c in list(b.constraints):
            b.constraints.remove(c)
    for e in rig.emp.values():
        bpy.data.objects.remove(e, do_unlink=True)
    for clip, frac in (('attack', .8), ('idle', 0), ('hit', .3)):
        lib.pose_at(arm, clip, frac)
        z = lib.bbox([lo])[0].z
        log(f'{clip} at {frac}: lowest point {z * 1000:.1f} mm')
    moved = lib.in_place(arm, ['Hips'])
    log('in_place', json.dumps(moved))
    h = lib.height(arm, lo, 'idle')
    stride = {'walk': round(walk_cfg['v'], 3), 'run': round(run_cfg['v'], 3)}
    attack = {'crouch': 0.4, 'land': 0.8, 'travel': moved['attack']['travel'], 'peak': moved['attack']['peak']}
    log('height', h, 'stride', stride, 'attack', attack, 'clips', sorted(a.name for a in bpy.data.actions))
    t = lib.export_lods(ID, arm, lo, tris_=TRIS, overwrite=overwrite)
    t = [glb_tris(f'{lib.PUBLIC}/{ID}.glb'), glb_tris(f'{lib.PUBLIC}/{ID}-lod.glb')]  # the exporter drops degenerate tris
    print('TRIS', t)
    print('META', lib.write_meta(ID, height=h, stride=stride, attack=attack, bones=BONES_META, tris=t, source=SOURCE_NOTE, overwrite=overwrite))
    print('GAIT', json.dumps(gait))


# ---------------------------------------------------------------- review sheets (from the shipped GLB)
def warm_noon(studio):
    """Wrap lib._studio: warm high sun and a pale sky like the game's noon, earth-toned ground (same as the hog sheets)."""
    def f(w, h):
        cam, lab = studio(w, h)
        sun = bpy.data.objects['_sheet_sun']
        sun.data.energy = 4.5
        sun.data.color = (1.0, 0.93, 0.8)
        sun.rotation_euler = (math.radians(28), 0, math.radians(35))
        bg = bpy.context.scene.world.node_tree.nodes['Background']
        bg.inputs[0].default_value = (0.62, 0.7, 0.8, 1)
        bg.inputs[1].default_value = 0.9
        bpy.data.materials['_sheet_floor'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.24, 0.2, 0.13, 1)
        return cam, lab
    return f


def sheet(rnd, view, out, glb):
    lib.reset()
    arm, _ = lib.import_glb(glb)
    mesh = lib.skinned_mesh(arm)
    lib._studio = warm_noon(lib._studio)
    print('CLIPS', sorted(a.name for a in bpy.data.actions), 'TRIS', lib.tris(mesh))
    dist = None
    if view == 'main':
        panels = [('3/4 idle', 'idle', 0.0, 35), ('side idle', 'idle', 0.0, 90), ('run mid-stride', 'run', 0.5, 90),
                  ('attack at land', 'attack', 0.8, 60), ('death end', 'death', 1.0, 35), ('attack crouch', 'attack', 0.4, 90)]
    elif view == 'gait':
        panels = [(f'walk {f:.3f}', 'walk', f, 90) for f in (0, .125, .25, .375, .5, .625)] + \
                 [(f'run {f:.3f}', 'run', f, 90) for f in (0, .17, .33, .5, .67, .83)]
    elif view == 'front':
        panels = [('front idle', 'idle', 0.0, 0), ('attack 0.70 jaw', 'attack', 0.7, 25), ('hit 0.3', 'hit', 0.3, 45),
                  ('top 3/4 walk', 'walk', 0.3, 145), ('rear 3/4 run', 'run', 0.75, 150), ('death mid', 'death', 0.5, 60)]
    elif view == 'close':  # the dog alone, framed tight, to judge anatomy and feet
        lib.load_soldier = lambda: (bpy.data.objects.new('no_soldier', None), [])
        panels = [('side idle', 'idle', 0.0, 90), ('3/4 idle', 'idle', 0.0, 35), ('front idle', 'idle', 0.0, 10),
                  ('walk 0.25', 'walk', .25, 90), ('run 0.0', 'run', 0.0, 90), ('run 0.5', 'run', .5, 90)]
    else:
        dist = float(view[:-1])
        panels = [('3/4 idle', 'idle', 0.0, 35), ('run mid-stride', 'run', 0.5, 90), ('attack at land', 'attack', 0.8, 60)]
    bpy.context.view_layer.update()
    path = f'{out}/{ID}-r{rnd}' + ('' if view == 'main' else f'-{view}') + '.png'
    print('SHEET', lib.contact_sheet(path, arm, mesh, panels=panels, dist=dist))


def args():
    p = argparse.ArgumentParser(prog='alano.py')
    p.add_argument('--only', choices=[ID], help='allow overwriting the shipped alano files')
    p.add_argument('--sheet', type=int, help='review round number')
    p.add_argument('--view', choices=['main', 'gait', 'front', 'close', '8m', '20m'], default='main')
    p.add_argument('--out', help='sheet folder')
    p.add_argument('--glb', default=f'{lib.PUBLIC}/{ID}.glb', help='model the sheet renders')
    return p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])


if __name__ == '__main__':
    a = args()
    if a.sheet is not None:
        if not a.out:
            raise SystemExit('--sheet needs --out <folder>')
        sheet(a.sheet, a.view, a.out, a.glb)
    else:
        forge(overwrite=a.only == ID)
