"""three.js r180 direct-light chunks (BRDF_GGX, BRDF_Lambert, F_Schlick, D_Charlie, V_Neubelt, clearcoat, sheen) in double
precision, for the test `direct_light_matches_three_at_angles`: run it and paste the output."""
import numpy as np


def unit(v):
    v = np.array(v, float)
    return v / np.linalg.norm(v)


def F(f0, f90, vh):
    k = 2.0 ** ((-5.55473 * vh - 6.98316) * vh)
    return f0 * (1 - k) + f90 * k


def ggx(rough, nl, nv, nh):
    a2 = rough ** 4
    gv = nl * np.sqrt(a2 + (1 - a2) * nv * nv)
    gl = nv * np.sqrt(a2 + (1 - a2) * nl * nl)
    d = nh * nh * (a2 - 1) + 1
    return 0.5 / max(gv + gl, 1e-6) * a2 / (np.pi * d * d)


def shade(light_deg, view_deg, base=(0.6, 0.3, 0.1), rough=0.5, metal=0.0, ior=1.5, spec=1.0, spec_color=(1, 1, 1),
          coat=0.0, coat_rough=0.0, sheen=(0, 0, 0), sheen_rough=1.0, intensity=2.0):
    n = np.array([0.0, 0, 1])
    l = unit([np.sin(np.radians(light_deg)), 0, np.cos(np.radians(light_deg))])
    v = unit([np.sin(np.radians(view_deg)), 0, np.cos(np.radians(view_deg))])
    h = unit(l + v)
    nl, nv, nh, vh = max(n @ l, 0), max(n @ v, 0), max(n @ h, 0), max(v @ h, 0)
    base, spec_color, sheen = np.array(base, float), np.array(spec_color, float), np.array(sheen, float)
    rough = min(max(rough, 0.0525), 1.0)
    f0 = np.minimum(((ior - 1) / (ior + 1)) ** 2 * spec_color, 1) * spec * (1 - metal) + base * metal
    f90 = spec * (1 - metal) + metal
    irr = nl * intensity
    out = irr * (F(f0, f90, vh) * ggx(rough, nl, nv, nh) + base * (1 - metal) / np.pi)
    if sheen.any():
        r = min(max(sheen_rough, 0.07), 1.0)
        inv = 1 / r ** 2
        d = (2 + inv) * max(1 - nh * nh, 0.0078125) ** (inv / 2) / (2 * np.pi)
        vis = min(max(1 / (4 * (nl + nv - nl * nv)), 0), 1)
        out = out * (1 - 0.157 * sheen.max()) + irr * sheen * d * vis
    if coat:
        cr = min(max(coat_rough, 0.0525), 1.0)
        out = out * (1 - coat * F(0.04, 1.0, nv)) + coat * irr * F(0.04, 1.0, vh) * ggx(cr, nl, nv, nh)
    return out


CASES = [dict(light_deg=0, view_deg=0), dict(light_deg=45, view_deg=0, rough=0.3), dict(light_deg=60, view_deg=-45),
         dict(light_deg=-70, view_deg=60, rough=0.8, metal=1.0), dict(light_deg=30, view_deg=30, ior=2.0, spec=0.5, spec_color=(1, 0.5, 0.25)),
         dict(light_deg=40, view_deg=-20, coat=0.8, coat_rough=0.3), dict(light_deg=50, view_deg=40, sheen=(0.9, 0.4, 0.2), sheen_rough=0.4)]
for c in CASES:
    print('    [%.6f, %.6f, %.6f],' % tuple(shade(**c)))
