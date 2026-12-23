"""Tideborn item models: the gear and orbs of public/items/models, ported from tools/forge-items.py.

One node per file, named like the file, one flat PBR material per primitive, no textures, double sided.
kiln run items.py            all of them
kiln run items.py:toledo-sabre --sheet
"""
import math

import numpy as np

import kiln as k
from items_sculpt import TAU, Sculptor

# colour, metal, rough, and for the glowing ones emissive colour and strength
MATERIALS = {
    'obsidian': {'color': '#141820', 'metal': 0.22, 'rough': 0.14},
    'obsidian_edge': {'color': '#2b3346', 'metal': 0.42, 'rough': 0.09},
    'guayacan': {'color': '#5e301b', 'metal': 0.04, 'rough': 0.68},
    'driftwood': {'color': '#876d55', 'metal': 0.02, 'rough': 0.78},
    'ebony': {'color': '#2a1b14', 'metal': 0.05, 'rough': 0.56},
    'leather': {'color': '#6f4024', 'metal': 0.02, 'rough': 0.76},
    'cord': {'color': '#c9b38c', 'metal': 0.0, 'rough': 0.88},
    'cloth_teal': {'color': '#16575c', 'metal': 0.05, 'rough': 0.74},
    'cloth_crimson': {'color': '#7b2220', 'metal': 0.05, 'rough': 0.76},
    'guanin_gold': {'color': '#e8ba55', 'metal': 0.88, 'rough': 0.24},
    'aged_brass': {'color': '#b48a3e', 'metal': 0.82, 'rough': 0.34},
    'steel_toledo': {'color': '#cfd6df', 'metal': 0.94, 'rough': 0.17},
    'dark_iron': {'color': '#3c424b', 'metal': 0.84, 'rough': 0.38},
    'jade': {'color': '#1fa578', 'metal': 0.08, 'rough': 0.18},
    'jade_glow': {'color': '#36d99a', 'metal': 0.1, 'rough': 0.16, 'emissive': '#1b9e6c', 'em_str': 0.85},
    'bone': {'color': '#dfd4bd', 'metal': 0.02, 'rough': 0.55},
    'coral': {'color': '#d95645', 'metal': 0.04, 'rough': 0.44},
    'pearl': {'color': '#e6f6f2', 'metal': 0.28, 'rough': 0.12, 'emissive': '#66d4cb', 'em_str': 0.45},
    'glow_tide': {'color': '#36fff4', 'metal': 0.15, 'rough': 0.1, 'emissive': '#24e8de', 'em_str': 1.6},
    'glow_sun': {'color': '#ffcf54', 'metal': 0.35, 'rough': 0.14, 'emissive': '#ff9e24', 'em_str': 1.65},
    'glow_storm': {'color': '#c97aff', 'metal': 0.25, 'rough': 0.12, 'emissive': '#a54dff', 'em_str': 1.7},
    'glow_ember': {'color': '#ff5722', 'metal': 0.2, 'rough': 0.16, 'emissive': '#ff3b14', 'em_str': 1.85},
    'tortoiseshell': {'color': '#7b4319', 'metal': 0.1, 'rough': 0.36},
    'feather_gold': {'color': '#ebae34', 'metal': 0.18, 'rough': 0.52},
    'feather_red': {'color': '#c9312b', 'metal': 0.08, 'rough': 0.58},
    'feather_teal': {'color': '#1a9a98', 'metal': 0.12, 'rough': 0.52},
}


def build_macana(s: Sculptor):
    """Obsidian-bladed Mesoamerican Macuahuitl war-club with carved Guayacan paddle & socket inlays."""
    # Grip & pommel
    s.lathe("guayacan", [
        (0.012, -0.52), (0.042, -0.49), (0.036, -0.44), (0.022, -0.41),
        (0.021, -0.14), (0.032, -0.10), (0.038, -0.06),
    ], segs=18)
    s.torus("guanin_gold", major=0.036, minor=0.008, pos=(0, -0.48, 0))
    s.gem("jade", radius=0.024, height=0.03, pos=(0, -0.525, 0))
    s.grip_wraps(-0.40, -0.15, r=0.023, count=8)
    # Tapered hardwood paddle
    s.box("guayacan", size=(0.115, 0.72, 0.034), bevel=0.012, pos=(0, 0.28, 0))
    s.box("guanin_gold", size=(0.055, 0.60, 0.039), bevel=0.006, pos=(0, 0.28, 0))
    # 12 Razor-fluted obsidian blades along both flanks (6 per side)
    teeth = 6
    for side in (-1, 1):
        for i in range(teeth):
            y = -0.02 + i * (0.58 / max(1, teeth - 1))
            s.blade_sweep("obsidian", [
                (0.0, -0.042, 0.0, 0.026, 0.009),
                (0.0, 0.0, 0.0, 0.034, 0.011),
                (0.0, 0.042, 0.0, 0.022, 0.007),
            ], pos=(side * 0.068, y, 0), rot=(0, 0, -side * 0.14))
            s.box("obsidian_edge", size=(0.016, 0.068, 0.005), pos=(side * 0.095, y, 0))
    # Crown obsidian spear-tip
    s.blade_sweep("obsidian", [
        (0.0, 0.61, 0.0, 0.058, 0.016),
        (0.0, 0.70, 0.0, 0.042, 0.013),
        (0.0, 0.79, 0.0, 0.006, 0.004),
    ])
    # Twin rune sockets embedded into central gold spine
    s.socket_ring((0, 0.18, 0.022), rot=(math.pi / 2, 0, 0), r=0.021, glow="glow_sun")
    s.socket_ring((0, 0.36, 0.022), rot=(math.pi / 2, 0, 0), r=0.021, glow="glow_ember")


def build_tidecall_staff(s: Sculptor):
    """Ceremonial sea-spirit staff with twisted driftwood shaft, sun-crest crown & levitating tide pearl."""
    pts = [(math.sin(t * 2.2) * 0.018, -0.82 + t * 1.48, math.cos(t * 2.2) * 0.015) for t in [i / 14 for i in range(15)]]
    rads = [0.028 - 0.005 * math.sin(i * 0.3) for i in range(15)]
    s.tube("driftwood", pts, rads, segs=16)
    s.grip_wraps(-0.22, 0.16, r=0.028, count=9, mat="cord", band_mat="cloth_teal")
    # Hammered gold collars along upper stave
    for k in range(4):
        s.torus("guanin_gold", major=0.036 + k * 0.003, minor=0.009, pos=(0, 0.42 + k * 0.058, 0))
    # Crescent solar-tide finial
    s.torus("guanin_gold", major=0.145, minor=0.018, pos=(0, 0.80, 0), rot=(math.pi / 2, 0, 0))
    s.torus("jade", major=0.112, minor=0.012, pos=(0, 0.80, 0), rot=(math.pi / 2, 0, 0.4))
    # Radiating sun-rays around finial
    rays = 10
    for i in range(rays):
        a = (i / rays) * TAU
        s.blade_sweep("guanin_gold", [
            (0, 0.0, 0, 0.014, 0.006),
            (0, 0.065, 0, 0.008, 0.004),
            (0, 0.105, 0, 0.002, 0.002),
        ], pos=(math.cos(a) * 0.148, 0.80 + math.sin(a) * 0.148, 0), rot=(0, 0, a - math.pi / 2))
    # Floating spirit core pearl + 3 orbiting tide gems
    s.gem("glow_tide", radius=0.064, height=0.10, facets=10, pos=(0, 0.80, 0))
    for i in range(3):
        a = (i / 3) * TAU
        s.socket_ring((math.cos(a) * 0.085, 0.80 + math.sin(a) * 0.085, 0.018), rot=(math.pi / 2, 0, 0), r=0.016, glow="glow_tide")
    # Bronze butt-cap
    s.lathe("aged_brass", [(0.003, -0.92), (0.024, -0.86), (0.032, -0.80)], segs=14)


def build_azagaya(s: Sculptor):
    """Barbed coastal harpoon-spear with shark-tooth obsidian serrations & bone counterweight."""
    s.lathe("guayacan", [(0.018, -0.92), (0.022, -0.2), (0.024, 0.45), (0.030, 0.56)], segs=16)
    s.grip_wraps(-0.35, 0.05, r=0.024, count=10, mat="leather", band_mat="cord")
    # Bronze butt spike
    s.lathe("aged_brass", [(0.004, -1.04), (0.022, -0.93), (0.025, -0.86)], segs=14)
    # Cord lashing collar
    s.lathe("cord", [(0.028, 0.52), (0.038, 0.57), (0.034, 0.63)], segs=16)
    # Main leaf-shaped obsidian spearhead
    s.blade_sweep("obsidian", [
        (0, 0.61, 0, 0.032, 0.012),
        (0, 0.72, 0, 0.068, 0.016),
        (0, 0.88, 0, 0.044, 0.012),
        (0, 1.06, 0, 0.004, 0.003),
    ])
    # Swept bone harpoon barbs
    for side in (-1, 1):
        for k in range(3):
            y = 0.67 + k * 0.09
            s.blade_sweep("bone", [
                (0, 0, 0, 0.014, 0.007),
                (0, 0.075, 0, 0.003, 0.003),
            ], pos=(side * (0.046 - k * 0.008), y, 0), rot=(0, 0, side * 2.35))
    s.socket_ring((0, 0.69, 0.018), rot=(math.pi / 2, 0, 0), r=0.018, glow="glow_tide")


def build_guayacan_bow(s: Sculptor):
    """Recurve Mesoamerican heartwood bow with horn nocks, jade riser, sinew string & spirit arrow."""
    bow_pts = []
    bow_rads = []
    for i in range(21):
        t = (i / 20.0) * 2.0 - 1.0  # -1..1
        y = t * 0.74
        z = -0.22 * (t * t) + 0.075 * math.sin(abs(t) * math.pi * 1.45) ** 2
        if abs(t) > 0.72:
            z += (abs(t) - 0.72) * 0.34  # recurve flare forward
        bow_pts.append((0.0, y, z))
        bow_rads.append(0.025 * (1.0 - 0.52 * abs(t)))
    s.tube("guayacan", bow_pts, bow_rads, segs=16)
    # Horn tip nocks
    for sign in (-1, 1):
        s.lathe("bone", [(0.014, 0.0), (0.011, 0.05), (0.004, 0.11)], pos=(0, sign * 0.74, -0.12), rot=(sign * 0.6, 0, 0))
    # Wrapped jade-inlaid riser
    s.grip_wraps(-0.11, 0.11, r=0.027, count=7, mat="leather", band_mat="guanin_gold")
    s.socket_ring((0.026, 0.0, 0.005), rot=(0, 0, math.pi / 2), r=0.018, glow="jade_glow")
    # Taut sinew bowstring
    s.tube("cord", [(0.0, -0.73, -0.13), (0.0, 0.0, -0.145), (0.0, 0.73, -0.13)], 0.0038, segs=8)
    # Nocked feathered obsidian arrow
    s.tube("driftwood", [(0.024, 0.0, -0.145), (0.024, 0.0, 0.42)], 0.0065, segs=10)
    s.blade_sweep("obsidian", [
        (0, 0.0, 0, 0.022, 0.006),
        (0, 0.06, 0, 0.014, 0.005),
        (0, 0.11, 0, 0.002, 0.002),
    ], pos=(0.024, 0.0, 0.40), rot=(math.pi / 2, 0, 0))
    for a in (0.0, 2.09, 4.18):
        s.box("feather_red", size=(0.004, 0.036, 0.11), pos=(0.024 + math.cos(a) * 0.016, math.sin(a) * 0.016, -0.07), rot=(0, 0, a))


def build_pedernal(s: Sculptor):
    """Serpentine ritual flint/obsidian assassin dagger with jaguar-bone hilt & blood-coral pommel."""
    # Serpentine flame-waved blade
    stations = []
    for i in range(11):
        t = i / 10.0
        y = 0.05 + t * 0.36
        xc = math.sin(t * math.pi * 3.0) * 0.016 * (1.0 - t * 0.5)
        hw = 0.038 * (1.0 - t * 0.88)
        ht = 0.012 * (1.0 - t * 0.72)
        stations.append((xc, y, 0.0, max(0.004, hw), max(0.003, ht)))
    s.blade_sweep("obsidian", stations)
    # Sculpted gold crossguard with swept fangs
    s.box("guanin_gold", size=(0.145, 0.028, 0.034), bevel=0.007, pos=(0, 0.04, 0))
    for side in (-1, 1):
        s.lathe("guanin_gold", [(0.014, 0), (0.010, 0.045), (0.003, 0.08)], pos=(side * 0.068, 0.045, 0), rot=(0, 0, -side * 1.1))
    # Carved jaguar-bone handle
    s.lathe("bone", [(0.021, -0.15), (0.017, -0.08), (0.020, 0.025)], segs=16, flutes=6, flute_amp=0.08)
    s.grip_wraps(-0.12, 0.0, r=0.020, count=5, mat="cloth_crimson", band_mat="guanin_gold")
    # Blood-coral pommel gem
    s.torus("guanin_gold", major=0.026, minor=0.008, pos=(0, -0.175, 0))
    s.gem("coral", radius=0.022, height=0.032, facets=8, pos=(0, -0.19, 0))
    s.socket_ring((0, 0.04, 0.020), rot=(math.pi / 2, 0, 0), r=0.015, glow="jade_glow")


def build_sunfire_atlatl(s: Sculptor):
    """Solar spear-thrower with carved eagle rail, twin finger loops, gold solar crest & ember core."""
    s.box("ebony", size=(0.064, 0.72, 0.028), bevel=0.009, pos=(0, 0.05, 0))
    # Twin finger rings
    for side in (-1, 1):
        s.torus("guanin_gold", major=0.032, minor=0.007, pos=(side * 0.046, -0.18, 0), rot=(math.pi / 2, 0, 0))
    # Carved golden solar spur at throwing tip
    s.lathe("guanin_gold", [(0.018, 0), (0.012, 0.06), (0.004, 0.11)], pos=(0, 0.40, 0.015), rot=(-0.7, 0, 0))
    # Solar disc emblem with glowing ember heart
    s.torus("guanin_gold", major=0.088, minor=0.014, pos=(0, 0.16, 0.022), rot=(math.pi / 2, 0, 0))
    s.gem("glow_sun", radius=0.044, height=0.048, facets=10, pos=(0, 0.16, 0.026), rot=(math.pi / 2, 0, 0))
    # Obsidian dart resting in track
    s.tube("guayacan", [(0, -0.05, 0.032), (0, 0.54, 0.032)], 0.009, segs=12)
    s.blade_sweep("obsidian", [
        (0, 0.52, 0.032, 0.028, 0.008),
        (0, 0.62, 0.032, 0.018, 0.006),
        (0, 0.70, 0.032, 0.003, 0.002),
    ])
    s.socket_ring((0, -0.04, 0.018), rot=(math.pi / 2, 0, 0), r=0.018, glow="glow_ember")


def build_toledo_sabre(s: Sculptor):
    """Curved Toledo steel cavalry sabre with swept pierced basket-guard & gilded pommel."""
    # Curved single-edged fuller-grooved blade
    stations = []
    for i in range(15):
        t = i / 14.0
        y = 0.05 + t * 0.84
        curve = -0.075 * (t ** 2.2)
        hw = 0.028 * (1.0 - t * 0.68)
        ht = 0.009 * (1.0 - t * 0.55)
        stations.append((curve, y, 0.0, max(0.004, hw), max(0.0025, ht)))
    s.blade_sweep("steel_toledo", stations)
    # Swept basket hilt (D-guard + twin side knuckle bars)
    s.box("guanin_gold", size=(0.17, 0.018, 0.052), bevel=0.005, pos=(0, 0.04, 0))
    guard_pts = [(0.078 * math.sin(a), 0.04 - 0.115 * (1 - math.cos(a)), 0.0) for a in [i * math.pi / 12 for i in range(13)]]
    s.tube("guanin_gold", guard_pts, 0.0085, segs=10)
    for side in (-1, 1):
        bar_pts = [(0.055 * math.sin(a), 0.035 - 0.105 * (1 - math.cos(a)), side * 0.042 * math.sin(a)) for a in [i * math.pi / 10 for i in range(11)]]
        s.tube("aged_brass", bar_pts, 0.0055, segs=8)
    # Ribbed leather grip & lion-cap gold pommel
    s.lathe("leather", [(0.018, -0.18), (0.021, -0.08), (0.019, 0.03)], segs=14)
    s.grip_wraps(-0.16, 0.01, r=0.020, count=7, mat="leather", band_mat="guanin_gold")
    s.sphere("guanin_gold", radius=0.029, pos=(0, -0.20, 0), scale=(1.0, 1.18, 1.0))
    s.socket_ring((0, 0.04, 0.028), rot=(math.pi / 2, 0, 0), r=0.014, glow="glow_sun")


def build_sovereign_glaive(s: Sculptor):
    """Mythic Unique Polearm ('Cloudsong Tide-Glaive'): crescent obsidian-jade wave blade & spinning sun-collar."""
    # Fluted ebony & gold polearm shaft
    s.lathe("ebony", [(0.018, -0.96), (0.022, 0.0), (0.025, 0.42), (0.034, 0.48)], segs=18, flutes=8, flute_amp=0.06)
    s.grip_wraps(-0.32, 0.18, r=0.025, count=11, mat="cloth_teal", band_mat="guanin_gold")
    # Counterweight spear finial
    s.blade_sweep("guanin_gold", [(0, -0.96, 0, 0.028, 0.012), (0, -1.12, 0, 0.004, 0.004)])
    # Spinning gimbal sun-collar
    s.torus("guanin_gold", major=0.086, minor=0.013, pos=(0, 0.49, 0), rot=(0.45, 0, 0.3))
    s.torus("jade_glow", major=0.068, minor=0.008, pos=(0, 0.49, 0), rot=(-0.45, 0.3, 0))
    # Sweeping crescent wave glaive blade
    stations = []
    for i in range(16):
        t = i / 15.0
        y = 0.50 + t * 0.68
        xc = 0.065 * math.sin(t * math.pi * 1.15) - 0.04 * (t ** 2)
        hw = 0.042 + 0.058 * math.sin(t * math.pi * 0.85)
        if t > 0.82:
            hw *= (1.0 - t) / 0.18
        ht = 0.014 * (1.0 - t * 0.6)
        stations.append((xc, y, 0.0, max(0.005, hw), max(0.004, ht)))
    s.blade_sweep("obsidian", stations)
    # Emissive tide-lightning channel down blade spine
    channel_pts = [(0.05 * math.sin((i / 10) * math.pi) - 0.02, 0.54 + (i / 10) * 0.54, 0.012) for i in range(11)]
    s.tube("glow_tide", channel_pts, 0.006, segs=8)
    s.tube("glow_tide", [(p[0], p[1], -0.012) for p in channel_pts], 0.006, segs=8)
    # 3 Mythic linked sockets
    for k, g in enumerate(["glow_tide", "glow_storm", "glow_sun"]):
        s.socket_ring((0.025, 0.58 + k * 0.095, 0.015), rot=(math.pi / 2, 0, 0), r=0.017, glow=g)


def build_helm_sun_crown(s: Sculptor):
    """Hammered Guanin Sun-Crest Diadem with scarlet macaw plumes & jade centerpiece."""
    s.torus("guanin_gold", major=0.145, minor=0.024, pos=(0, 0.0, 0), scale=(1.0, 1.3, 1.06))
    s.torus("jade", major=0.152, minor=0.010, pos=(0, 0.024, 0), scale=(1.0, 1.0, 1.06))
    # Front solar crest plate
    s.box("guanin_gold", size=(0.13, 0.12, 0.022), bevel=0.006, pos=(0, 0.065, 0.145))
    s.gem("jade_glow", radius=0.036, height=0.034, facets=8, pos=(0, 0.068, 0.162), rot=(math.pi / 2, 0, 0))
    # Fan of 9 carved ceremonial feathers / sun rays
    count = 9
    for i in range(count):
        t = (i / (count - 1)) * 2.0 - 1.0
        ang = t * 1.15
        mat = "feather_gold" if i % 3 == 0 else ("feather_red" if i % 3 == 1 else "feather_teal")
        h = 0.20 - abs(t) * 0.06
        s.blade_sweep(mat, [
            (0, 0.0, 0, 0.022, 0.006),
            (0, h * 0.65, -0.02, 0.026, 0.005),
            (0, h, -0.05, 0.004, 0.002),
        ], pos=(math.sin(ang) * 0.135, 0.075, math.cos(ang) * 0.135), rot=(-0.22, ang, -ang * 0.35))
    s.socket_ring((0, 0.135, 0.152), rot=(math.pi / 2, 0, 0), r=0.016, glow="glow_sun")


def build_helm_morion(s: Sculptor):
    """Fluted black-steel conquistador Morion helmet with gold comb crest & brim sweep."""
    s.lathe("dark_iron", [
        (0.165, -0.03), (0.158, 0.04), (0.148, 0.11), (0.125, 0.175),
        (0.085, 0.22), (0.035, 0.245), (0.002, 0.255),
    ], segs=24, flutes=12, flute_amp=0.035, scale=(0.94, 1.0, 1.12))
    # Swept curved brim
    s.torus("dark_iron", major=0.195, minor=0.022, pos=(0, -0.02, 0), scale=(0.92, 0.55, 1.24))
    s.torus("guanin_gold", major=0.208, minor=0.009, pos=(0, -0.02, 0), scale=(0.92, 0.55, 1.24))
    # High central ridge comb
    s.box("guanin_gold", size=(0.018, 0.095, 0.29), bevel=0.005, pos=(0, 0.225, 0))
    s.socket_ring((0, 0.09, 0.172), rot=(math.pi / 2, 0, 0), r=0.018, glow="glow_storm")


def build_chest_cuirass(s: Sculptor):
    """Quilted cotton & tortoiseshell Jaguar Cuirass with hammered gold solar pectoral & pauldrons."""
    # Sculpted torso breastplate
    s.lathe("cloth_crimson", [
        (0.155, -0.24), (0.175, -0.08), (0.205, 0.08), (0.215, 0.19), (0.145, 0.27),
    ], segs=22, scale=(1.12, 1.0, 0.72))
    # Layered tortoiseshell abdominal lames
    for k in range(3):
        s.torus("tortoiseshell", major=0.175 + k * 0.012, minor=0.024, pos=(0, -0.17 + k * 0.068, 0), scale=(1.14, 0.85, 0.76))
    # Hammered gold solar pectoral disc
    s.torus("guanin_gold", major=0.095, minor=0.016, pos=(0, 0.11, 0.148), rot=(math.pi / 2, 0, 0))
    s.gem("glow_sun", radius=0.042, height=0.036, facets=8, pos=(0, 0.11, 0.155), rot=(math.pi / 2, 0, 0))
    # Layered shoulder pauldrons
    for side in (-1, 1):
        s.sphere("tortoiseshell", radius=0.105, pos=(side * 0.245, 0.185, 0), scale=(1.08, 0.78, 1.05))
        s.torus("guanin_gold", major=0.102, minor=0.013, pos=(side * 0.245, 0.155, 0), rot=(0, 0, side * 0.35))
    # 3 chest sockets
    for side in (-1, 0, 1):
        s.socket_ring((side * 0.065, -0.02, 0.155), rot=(math.pi / 2, 0, 0), r=0.017, glow="glow_ember")


def build_chest_mantle(s: Sculptor):
    """Woven Sea-Silk Ceremonial Reef Mantle with iridescent pearl scales & turquoise wave clasps."""
    s.lathe("cloth_teal", [
        (0.245, -0.32), (0.215, -0.10), (0.225, 0.12), (0.165, 0.25), (0.115, 0.29),
    ], segs=24, flutes=10, flute_amp=0.05, scale=(1.15, 1.0, 0.78))
    # Collar yoke in hammered gold & pearls
    s.torus("guanin_gold", major=0.165, minor=0.024, pos=(0, 0.245, 0), scale=(1.12, 0.75, 0.85))
    pearls = 12
    for i in range(pearls):
        a = (i / pearls) * TAU
        s.sphere("pearl", radius=0.018, pos=(math.cos(a) * 0.185, 0.23, math.sin(a) * 0.145))
    # Turquoise wave brooches
    for side in (-1, 1):
        s.socket_ring((side * 0.105, 0.14, 0.145), rot=(math.pi / 2, 0, 0), r=0.022, glow="glow_tide")
    s.socket_ring((0, 0.02, 0.162), rot=(math.pi / 2, 0, 0), r=0.022, glow="jade_glow")


def build_shield_chimalli(s: Sculptor):
    """Round Mesoamerican Chimalli war-shield with concentric jade-gold sun boss & obsidian rim studs."""
    # Convex layered shield disc (facing +Z)
    s.lathe("guayacan", [
        (0.005, 0.075), (0.12, 0.068), (0.24, 0.048), (0.34, 0.018), (0.355, -0.012), (0.33, -0.022), (0.01, 0.012),
    ], segs=32, rot=(math.pi / 2, 0, 0))
    # Concentric ornamental rings
    s.torus("guanin_gold", major=0.348, minor=0.019, pos=(0, 0, 0.008), rot=(math.pi / 2, 0, 0))
    s.torus("cloth_teal", major=0.255, minor=0.016, pos=(0, 0, 0.038), rot=(math.pi / 2, 0, 0))
    s.torus("jade", major=0.155, minor=0.014, pos=(0, 0, 0.062), rot=(math.pi / 2, 0, 0))
    # Central solar boss
    s.sphere("guanin_gold", radius=0.088, pos=(0, 0, 0.065), scale=(1.0, 1.0, 0.55))
    s.gem("glow_sun", radius=0.042, height=0.042, facets=8, pos=(0, 0, 0.105), rot=(math.pi / 2, 0, 0))
    # Rim obsidian studs + feather fringe along bottom arc
    studs = 12
    for i in range(studs):
        a = (i / studs) * TAU
        s.gem("obsidian", radius=0.018, height=0.026, facets=6, pos=(math.cos(a) * 0.348, math.sin(a) * 0.348, 0.022), rot=(math.pi / 2, 0, a))
    for i in range(7):
        t = (i / 6.0) * 2.0 - 1.0
        a = -math.pi / 2 + t * 0.72
        s.blade_sweep("feather_red" if i % 2 == 0 else "feather_gold", [
            (0, 0, 0, 0.020, 0.005), (0, -0.14, 0, 0.004, 0.002),
        ], pos=(math.cos(a) * 0.35, math.sin(a) * 0.35, 0.0))
    # Back grip strap
    s.torus("leather", major=0.085, minor=0.012, pos=(0, 0, -0.02), scale=(0.6, 1.3, 0.6))


def build_gloves_bracers(s: Sculptor):
    """Pair of articulated obsidian-scale coral vambraces with knuckle studs & rune bands."""
    for side in (-1, 1):
        ox = side * 0.125
        s.lathe("leather", [(0.052, -0.14), (0.058, 0.0), (0.068, 0.14)], segs=18, pos=(ox, 0, 0))
        s.torus("guanin_gold", major=0.069, minor=0.010, pos=(ox, 0.135, 0))
        s.torus("guanin_gold", major=0.054, minor=0.009, pos=(ox, -0.135, 0))
        # Articulated scale plates
        plates = 5
        for k in range(plates):
            a = (k / plates) * TAU
            s.box("obsidian", size=(0.032, 0.21, 0.014), bevel=0.004,
                  pos=(ox + math.cos(a) * 0.062, 0.0, math.sin(a) * 0.062), rot=(0, -a + math.pi / 2, 0))
        s.socket_ring((ox, 0.0, 0.072), rot=(math.pi / 2, 0, 0), r=0.017, glow="glow_tide")


def build_boots_sandals(s: Sculptor):
    """Pair of winged Tide-Strider cactli greaves with sun-clasp ankle cuffs."""
    for side in (-1, 1):
        ox = side * 0.13
        # Sole & footbed
        s.box("leather", size=(0.105, 0.035, 0.26), bevel=0.008, pos=(ox, -0.13, 0.03))
        # Shin greave cuff
        s.lathe("tortoiseshell", [(0.058, -0.11), (0.066, 0.04), (0.076, 0.17)], segs=18, pos=(ox, 0, -0.02))
        s.torus("guanin_gold", major=0.077, minor=0.010, pos=(ox, 0.165, -0.02))
        # Ankle strap & winged plume
        s.torus("cord", major=0.068, minor=0.008, pos=(ox, -0.06, -0.01))
        s.blade_sweep("feather_teal", [
            (0, 0, 0, 0.024, 0.005), (0, 0.09, -0.06, 0.030, 0.004), (0, 0.15, -0.14, 0.004, 0.002),
        ], pos=(ox + side * 0.075, 0.02, -0.04), rot=(0, 0, -side * 0.35))
        s.socket_ring((ox, 0.04, 0.055), rot=(math.pi / 2, 0, 0), r=0.015, glow="jade_glow")


def build_amulet_zemi(s: Sculptor):
    """Carved three-pointed Zemi stone pendant suspended in hammered gold bezel & beaded chain."""
    s.torus("guanin_gold", major=0.145, minor=0.010, pos=(0, 0.08, 0), rot=(math.pi / 2, 0, 0))
    # Beaded jade necklace pearls
    for i in range(14):
        a = (i / (14)) * TAU
        s.sphere("jade", radius=0.016, pos=(math.cos(a) * 0.145, 0.08 + math.sin(a) * 0.145, 0))
    # Three-pointed Zemi pendant frame
    s.torus("guanin_gold", major=0.082, minor=0.014, pos=(0, -0.10, 0), rot=(math.pi / 2, 0, 0))
    s.gem("glow_tide", radius=0.056, height=0.095, facets=6, pos=(0, -0.10, 0.01))
    s.lathe("guanin_gold", [(0.022, -0.04), (0.012, -0.09), (0.003, -0.14)], pos=(0, -0.14, 0))


def build_ring_serpent(s: Sculptor):
    """Coiled Plumed-Serpent signet ring in imperial jade & hammered gold fangs."""
    s.torus("guanin_gold", major=0.11, minor=0.024, maj_segs=32, min_segs=16, rot=(math.pi / 2, 0, 0))
    s.torus("jade", major=0.112, minor=0.013, pos=(0, 0, 0.014), rot=(math.pi / 2, 0, 0))
    # Serpent head signet crest
    s.box("guanin_gold", size=(0.088, 0.068, 0.058), bevel=0.012, pos=(0, 0.115, 0.0))
    s.gem("jade_glow", radius=0.036, height=0.042, facets=8, pos=(0, 0.145, 0.0))
    # Twin golden fangs
    for side in (-1, 1):
        s.lathe("bone", [(0.010, 0), (0.003, 0.036)], pos=(side * 0.032, 0.118, 0.032), rot=(0.5, 0, -side * 0.3))


def build_orb(s: Sculptor, core_mat: str, shell_mat: str, accent_mat: str, style: str):
    """Path of Exile inspired Currency Crafting Orb with sculptural metallic cage & radiant core."""
    s.sphere(core_mat, radius=0.115, segs=24, rings=16)
    if style == "transmute":
        # Swirled sea-glass sphere in twin brass wave meridians
        for k in range(3):
            s.torus(shell_mat, major=0.132, minor=0.014, rot=(k * 1.05, k * 0.7, 0))
        s.gem(accent_mat, radius=0.036, height=0.045, pos=(0, 0.145, 0))
    elif style == "chaos":
        # Faceted volcanic orb with twin carved masks & orbiting ember spikes
        for a in (0.0, math.pi * 0.66, math.pi * 1.33):
            s.box(shell_mat, size=(0.088, 0.125, 0.045), bevel=0.010,
                  pos=(math.cos(a) * 0.102, 0.0, math.sin(a) * 0.102), rot=(0, -a + math.pi / 2, 0))
            s.gem(accent_mat, radius=0.022, height=0.026,
                  pos=(math.cos(a) * 0.128, 0.018, math.sin(a) * 0.128))
        s.torus("guanin_gold", major=0.142, minor=0.011, rot=(0.35, 0, 0.25))
    elif style == "exalt":
        # Radiant hammered gold tri-face sphere with solar crown halo
        s.torus("guanin_gold", major=0.155, minor=0.015, rot=(math.pi / 2, 0, 0))
        s.torus("guanin_gold", major=0.142, minor=0.012, rot=(0, 0, 0))
        for i in range(8):
            a = (i / 8.0) * TAU
            s.blade_sweep("guanin_gold", [
                (0, 0, 0, 0.018, 0.008), (0, 0.075, 0, 0.003, 0.003),
            ], pos=(math.cos(a) * 0.155, math.sin(a) * 0.155, 0), rot=(0, 0, a - math.pi / 2))
        for a in (0.0, TAU / 3, 2 * TAU / 3):
            s.gem(accent_mat, radius=0.028, height=0.036, pos=(math.cos(a) * 0.112, 0.0, math.sin(a) * 0.112))
    else:  # vaal / corruption ember
        # Jagged obsidian crystal cage around unstable magma core
        for i in range(6):
            a = (i / 6.0) * TAU
            s.blade_sweep(shell_mat, [
                (0, -0.14, 0, 0.026, 0.012),
                (0, 0.0, 0.035, 0.032, 0.014),
                (0, 0.15, 0, 0.006, 0.005),
            ], pos=(math.cos(a) * 0.115, 0.0, math.sin(a) * 0.115), rot=(0, -a + math.pi / 2, 0))
        s.torus(accent_mat, major=0.148, minor=0.012, rot=(0.6, 0.5, 0))


ITEMS = {
    'macana-obsidian': build_macana,
    'tidecall-staff': build_tidecall_staff,
    'azagaya-harpoon': build_azagaya,
    'guayacan-bow': build_guayacan_bow,
    'pedernal-dagger': build_pedernal,
    'sunfire-atlatl': build_sunfire_atlatl,
    'toledo-sabre': build_toledo_sabre,
    'sovereign-glaive': build_sovereign_glaive,
    'helm-sun-crown': build_helm_sun_crown,
    'helm-ironclad-morion': build_helm_morion,
    'chest-jaguar-cuirass': build_chest_cuirass,
    'chest-reef-mantle': build_chest_mantle,
    'shield-chimalli': build_shield_chimalli,
    'gloves-coral-bracers': build_gloves_bracers,
    'boots-wind-sandals': build_boots_sandals,
    'amulet-zemi-heart': build_amulet_zemi,
    'ring-serpent-jade': build_ring_serpent,
    'orb-tide-transmute': lambda s: build_orb(s, 'glow_tide', 'aged_brass', 'pearl', 'transmute'),
    'orb-obsidian-chaos': lambda s: build_orb(s, 'obsidian', 'dark_iron', 'glow_ember', 'chaos'),
    'orb-solar-exalt': lambda s: build_orb(s, 'guanin_gold', 'guanin_gold', 'glow_sun', 'exalt'),
    'orb-ceniza-vaal': lambda s: build_orb(s, 'glow_ember', 'obsidian', 'glow_storm', 'vaal'),
}


@k.material
def flat(name):
    m = MATERIALS[name]
    glow = k.hex(m['emissive']) * m['em_str'] if 'emissive' in m else None
    return k.Mat(base=k.hex(m['color']), metal=m['metal'], rough=m['rough'], emissive=glow, to='constant', sided=True, name=name)


def register(slug, build):
    # the game loads these with a plain GLTFLoader (no meshopt decoder) and mounts them by their own origin: nothing may be moved or cut
    @k.asset(slug, tris=9000, lod=[], cap_kb=300, ground=None, export={'meshopt': False, 'webp': False, 'quantize': 'none'})
    def item():
        s = Sculptor()
        build(s)
        meshes = []
        for name, part in s.parts.items():
            v = np.array(part.v, float)
            m = k.mesh(np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1), part.f)  # glTF y up -> kiln z up
            m.mat = flat(name)
            meshes.append(m)
        return {slug: k.Part(k.join(meshes), low='same', uv='fixed', shade=180, cull=False)}


for slug, build in ITEMS.items():
    register(slug, build)
