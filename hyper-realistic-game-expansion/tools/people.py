"""Articulated island characters, with a common set of attachment points."""


def person(name):
    root = group(name)
    hero = name == "Araya"
    enemy = name in ("Raider", "Captain")
    lord = name == "Captain"
    woman = name == "Weaver"
    dress = red if hero or lord else blue if woman else linen
    bronze = 0xE4AC5D
    iron = 0x647487
    jet = 0x190F0E
    iris = 0x201512
    sepia = 0x7A3827
    jade = 0x22C7B3
    tone = 0xFFFFFF if hero else 0xE8CEB9 if woman else 0xE0BDAB if not enemy else 0xFFEADC
    cloth = 0x423F4A if enemy and not lord else 0xFFEEE6 if woman else white

    def node(f, part, origin, parent=root):
        return f.finish(name + "_" + part, origin, parent)

    def band(f, x, y, z, r, h, mat, col=white, q=1, n=14):
        f.lathe([(y - h * 0.5, r, r * q, x, z), (y + h * 0.5, r, r * q, x, z)], mat, col, n)

    def jewels(f, y, rx, rz, n):
        for i in range(n):
            a = i * T / n
            f.ball(
                (rx * sin(a), y - 0.018 * cos(a), rz * cos(a)),
                (0.011, 0.016, 0.009),
                flat,
                [jade, bronze, 0xFFE6C7, bronze][i % 4],
                6,
                4,
            )

    def bead(f, a, b, r, c):
        f.tube([a, b], r, flat, c, 6)

    f = Form()
    # Woven hip wrapping with multiple narrow belts and a hand-tooled clasp.
    f.lathe(
        [
            (0.817, 0.14, 0.098),
            (0.894, 0.185, 0.133),
            (0.948, 0.181, 0.126),
            (1.03, 0.152, 0.115),
            (1.075, 0.149, 0.112),
        ],
        dress,
        cloth,
        20,
    )
    for h, r, w, m in [
        (0.94, 0.192, 0.055, hide),
        (0.967, 0.191, 0.012, gold),
        (0.98, 0.186, 0.012, rope),
        (1, 0.18, 0.028, blue if hero else hide),
    ]:
        band(f, 0, h, 0, r, w, m, white, 0.732, 22)
    for s in (-1, 1):
        f.ball((0, 0.955, s * 0.14), (0.05, 0.045, 0.012), gold, white, 12, 6)
        f.ball((0, 0.955, s * 0.153), (0.025, 0.021, 0.009), flat, jade if not enemy else 0xA10918, 10, 5)
    if hero:
        for i in range(18):
            a = i * 0.193 - 1.57
            bead(
                f,
                (0.183 * sin(a), 0.969, 0.135 * cos(a)),
                (0.183 * sin(a), 0.919, 0.135 * cos(a)),
                0.003,
                bronze,
            )
        f.ball((-0.171, 0.871, 0.079), (0.071, 0.099, 0.066), hide)
        f.ball((-0.186, 0.895, 0.124), (0.056, 0.056, 0.025), red)
        f.ball((-0.186, 0.889, 0.151), 0.014, gold)
        # Two swags of shells around the sides of the belt.
        for side in [-1, 1]:
            for j in range(18):
                a = side * (0.22 + j * 0.088)
                f.ball(
                    (0.224 * sin(a), 0.971 - 0.135 * sin(j * pi / 17), 0.166 * cos(a)),
                    0.009,
                    flat,
                    [0x16CCB2, 0xFFC865, 0xF9E4B7][j % 3],
                    6,
                    4,
                )
            for j in range(4):
                z = 0.103 - 0.011 * j
                x = side * (0.163 + j * 0.012)
                f.tube(
                    [
                        (x, 0.934, z),
                        (x + 0.022, 0.79, z + 0.069),
                        (x + 0.018, 0.651 + 0.03 * j, z + 0.095),
                    ],
                    [0.009, 0.012, 0.003],
                    red if j % 2 else blue,
                    n=5,
                )
                f.ball((x + 0.022, 0.721 + 0.021 * j, z + 0.079), 0.017, gold, n=6, k=3)
        f.ring((-0.158, 0.92, 0.074), 0.052, 0.006, rope, n=10)
    hips = node(f, "Hips", (0, 0.93, 0))
    f = Form()
    torsoMat = linen if enemy else blue if woman else paint if hero else skin
    bodyCol = 0x364150 if lord else 0x763127 if enemy else white if woman else tone
    profile = [
        (1.007, 0.143, 0.104),
        (1.088, 0.147, 0.105),
        (1.165, 0.15, 0.109),
        (1.213, 0.165, 0.117),
        (1.29, 0.193, 0.13),
        (1.36, 0.224, 0.144),
        (1.418, 0.229, 0.147),
        (1.469, 0.209, 0.132),
        (1.499, 0.171, 0.113),
        (1.518, 0.113, 0.088),
        (1.548, 0.078, 0.075),
    ]
    if woman:
        profile = [(h, r * 0.88, q * 0.93) for h, r, q in profile]
    if enemy:
        profile = [(h, r + 0.016, q + 0.02) for h, r, q in profile]
    f.lathe(profile, torsoMat, bodyCol, 36 if hero else 14)
    f.lathe(
        [(1.493, 0.079, 0.081), (1.589, 0.071, 0.069, 0, -0.012), (1.655, 0.083, 0.068, 0, -0.027)],
        skin,
        tone,
        16,
    )
    if hero:
        # Sash conforms to the back and chest instead of cutting across the ribcage.
        for side in [-1, 1]:

            def point(row, offset):
                h, r, q = row
                x = (h - 1.23) * 0.57 + offset
                return (x, h + 0.003, side * (q * sqrt(max(0.05, 1 - (x / r) ** 2)) + 0.014))

            f.grid(
                [[point(row, i * 0.024) for i in [-1, 0, 1]] for row in profile[:-2]],
                hide,
                white,
                True,
                reverse=side < 0,
            )
            for offs in [-0.02, 0.02]:
                f.tube([point(p, offs) for p in profile[:-2]], 0.003, gold, n=6)
            for i in [3, 5, 7]:
                f.ball(point(profile[i], 0), 0.009, gold, n=8, k=5)
            for i in range(15):
                t = i / 14
                h = 1.462 - 0.21 * sin(t * pi * 0.95)
                x = -0.168 + 0.34 * t
                z = (0.152 * sqrt(max(0.14, 1 - (x / 0.209) ** 2)) + 0.016) * side
                f.ball((x, h, z), 0.013, flat, [0x228876, 0xF9B457, 0x3AC1B5, 0xFFDDB0][i % 4], 7, 5)
            for i in range(3):
                f.tube(
                    [
                        (-0.166, 1.418 + i * 0.018, side * 0.086),
                        (-0.061, 1.323 + i * 0.014, side * 0.146),
                        (0.012, 1.302 + i * 0.016, side * 0.158),
                    ],
                    [0.004, 0.006, 0.005],
                    hide,
                    n=7,
                )
    elif enemy:
        f.lathe(
            [
                (1.076, 0.187, 0.143),
                (1.29, 0.22, 0.161),
                (1.42, 0.252, 0.168),
                (1.46, 0.248, 0.154),
                (1.505, 0.2, 0.11),
                (1.533, 0.102, 0.098),
            ],
            flat,
            iron if not lord else 0x303340,
            14,
            soft=False,
        )
        band(f, 0, 1.063, 0, 0.19, 0.07, hide, q=0.79)
        for i in range(2):
            f.ring(
                (0, 1.49 + i * 0.043, 0),
                0.18 - i * 0.073,
                0.022,
                gold if lord else flat,
                white if lord else iron,
                14,
                0.78,
            )
        for s in [-1, 1]:
            f.ball((s * 0.237, 1.444, 0), (0.12, 0.091, 0.129), flat, iron if not lord else bronze, 10, 5)
            f.tube(
                [(s * 0.116, 1.47, -0.138), (s * 0.08, 1.28, -0.162), (s * 0.024, 1.15, -0.15)],
                0.008,
                gold,
                n=6,
            )
    else:
        band(f, 0, 1.074, 0, 0.157, 0.063, red, q=0.77)
    if not enemy:
        jewels(f, 1.509, 0.121, 0.113, 28 if hero else 16)
        if hero:
            jewels(f, 1.495, 0.146, 0.123, 32)
            for s in [-1, 1]:
                for i in range(-6, 7):
                    x = i * 0.024
                    f.tube(
                        [
                            (x, 1.49, s * (0.127 - x * x * 1.45)),
                            (x, 1.426 + abs(i) * 0.004, s * (0.159 - x * x * 1.42)),
                        ],
                        [0.011, 0.001],
                        flat,
                        0xFFEDCA,
                        7,
                    )
        for sign in [-1, 1]:
            f.ball((0, 1.435, sign * 0.164), (0.036, 0.045, 0.011), gold, white, 12, 6)
            f.ball((0, 1.435, sign * 0.176), (0.017, 0.02, 0.009), flat, jade, 9, 5)
    torso = node(f, "Torso", (0, 1.014, 0), hips)
    # Cheekbones, brows, eyelids, nose, lips and chin are independently contoured.
    f = Form()
    face = [
        (1.565, 0.019, 0.033, 0, -0.092),
        (1.578, 0.052, 0.063, 0, -0.068),
        (1.61, 0.077, 0.089, 0, -0.043),
        (1.647, 0.089, 0.097, 0, -0.037),
        (1.685, 0.098, 0.106, 0, -0.03),
        (1.72, 0.096, 0.103, 0, -0.026),
        (1.744, 0.096, 0.105, 0, -0.029),
        (1.779, 0.095, 0.101, 0, -0.026),
        (1.813, 0.079, 0.084, 0, -0.022),
        (1.851, 0.013, 0.018, 0, -0.024),
    ]
    f.lathe(face, skin, tone, 24 if hero else 14)
    f.lathe(
        [
            (1.636, 0.016, 0.012, 0, -0.134),
            (1.652, 0.021, 0.018, 0, -0.144),
            (1.669, 0.014, 0.017, 0, -0.139),
            (1.727, 0.009, 0.01, 0, -0.126),
        ],
        skin,
        tone,
        10,
    )
    f.ball((0, 1.616, -0.138), (0.028, 0.005, 0.008), flat, 0x6B3026, 10, 5)
    for s in [-1, 1]:
        f.ball((s * 0.093, 1.665, -0.018), (0.014, 0.036, 0.018), skin, tone, 8, 5)
        f.ball((s * 0.037, 1.686, -0.128), (0.019, 0.007, 0.005), flat, 0xE0B799, 9, 4)
        f.ball((s * 0.037, 1.686, -0.133), 0.006, flat, iris, 7, 4)
        f.tube(
            [(s * 0.013, 1.701, -0.135), (s * 0.043, 1.712, -0.128), (s * 0.073, 1.708, -0.099)],
            [0.006, 0.007, 0.002],
            hair,
            n=6,
        )
        if not enemy:
            f.ball((s * 0.104, 1.631, -0.026), (0.012, 0.018, 0.012), gold, n=7, k=5)
            for k in [0, 1]:
                y = 1.668 - k * 0.013
                f.tube(
                    [
                        (s * 0.023, y, -0.136),
                        (s * 0.055, y + 0.003, -0.121),
                        (s * 0.089, y + 0.014, -0.077),
                    ],
                    [0.003, 0.006, 0.004],
                    flat,
                    0x861A13,
                    n=5,
                )
        else:
            f.tube(
                [(s * 0.072, 1.658, -0.098), (s * 0.042, 1.59, -0.114), (0, 1.566, -0.136)],
                [0.009, 0.028, 0.023],
                hair,
                white,
                7,
            )
            f.tube(
                [(0, 1.628, -0.142), (s * 0.028, 1.621, -0.142), (s * 0.044, 1.609, -0.131)],
                [0.007, 0.009, 0.003],
                hair,
                n=6,
            )
    f.ball((0, 1.748, 0.007), (0.11, 0.111, 0.118), hair, white, 18 if hero else 10, 9)
    if enemy:
        f.lathe(
            [
                (1.732, 0.114, 0.135, 0, -0.015),
                (1.745, 0.14, 0.166, 0, -0.015),
                (1.757, 0.108, 0.125, 0, -0.015),
                (1.822, 0.091, 0.098),
                (1.871, 0.014, 0.022),
            ],
            flat,
            0x4E5563,
            12,
        )
        f.ring((0, 1.755, -0.015), 0.111, 0.011, gold if lord else hide, n=14, ratio=1.18)
        if lord:
            f.tube(
                [(0, 1.79, -0.09), (0, 1.936, 0), (0, 1.93, 0.125), (0, 1.821, 0.19)],
                [0.012, 0.031, 0.035, 0.003],
                plume,
                n=9,
            )
    else:
        f.ball((-0.014, 1.86, 0.066), (0.075, 0.07, 0.081), hair, white, 14, 9)
        f.ring((0, 1.814, 0.05), 0.067, 0.01, gold)
        f.lathe(
            [(1.719, 0.111, 0.134, 0, -0.01), (1.772, 0.113, 0.136, 0, -0.01)],
            blue if hero else red,
            white,
            24,
        )
        for h in (1.722, 1.765):
            f.ring((0, h, -0.01), 0.112, 0.0037, gold, n=22, ratio=1.2)
        if hero:
            for j in range(25):
                a = j * T / 25
                f.ball(
                    (0.115 * sin(a), 1.744, 0.141 * cos(a) - 0.01),
                    0.006,
                    flat,
                    0xFEF1C5 if j % 2 else jade,
                    6,
                    4,
                )
            for j in range(6):
                startX = 0.048
                d = 0.28 - 0.019 * j

                def featherLine(t):
                    return (
                        0.058 + t * d,
                        1.784 + (0.198 - 0.061 * j) * t - 0.114 * t * t,
                        0.091 + 0.189 * t + 0.013 * j,
                    )

                rows = []
                for i in range(11):
                    t = i / 10
                    w = 0.003 + 0.035 * sin(t * pi) ** 0.76
                    xx, yy, zz = featherLine(t)
                    rows.append(
                        [(xx + abs(k) * 0.014, yy + k * w, zz - k * k * 0.008) for k in [-1, 0, 1]]
                    )
                f.grid(
                    rows, plume if j != 4 else blue, lambda u, v: shade(white, 0.57 + 0.43 * sin(v * 2))
                )
                f.tube(
                    [featherLine(i / 6) for i in range(7)],
                    [0.003, 0.003, 0.002, 0.002, 0.001, 0.001, 0.0004],
                    flat,
                    bronze,
                    n=4,
                )
            f.ball((0.074, 1.77, 0.168), 0.036, gold, n=10, k=6)
            f.ball((0.074, 1.77, 0.193), 0.019, flat, jade, n=8, k=5)
            for j in range(18):
                a = rnd(-1.7, 1.7)
                f.tube(
                    [
                        (0.098 * sin(a), 1.752, 0.124 * cos(a)),
                        (0.108 * sin(a), 1.793, 0.092 * cos(a)),
                        (0.066 * sin(a), 1.84, 0.05 + 0.052 * cos(a)),
                        (0.047 * sin(a), 1.884, 0.055),
                    ],
                    [0.008, 0.01, 0.01, 0.004],
                    hair,
                    n=5,
                )
    head = node(f, "Head", (0, 1.59, 0), torso)
    if not enemy:
        f = Form()
        for i in range(32 if hero else 11):
            a = rnd(-1.59, 1.54)
            x = sin(a) * 0.107
            z = cos(a) * 0.107
            drop = rnd(0.002, 0.224)
            f.tube(
                [
                    (x * 0.7, 1.766, z * 0.7),
                    (x, 1.685, z + 0.009),
                    (x * 0.83 + 0.02, 1.565, 0.08 + z * 0.48),
                    (x * 0.92 + 0.04, 1.503, 0.14 + z * 0.45),
                    (x * 0.88 + 0.073, 1.45 - drop, 0.177 + z * 0.52),
                ],
                [0.021, 0.027, 0.022, 0.016, 0.001],
                hair,
                white,
                6,
            )
        if hero:
            for j in range(13):
                x = rnd(-0.107, 0.1)
                h = rnd(1.171, 1.349)
                z = 0.166 + rnd(0, 0.052)
                f.tube(
                    [
                        (x, 1.72, 0.071),
                        (x - 0.02, 1.646, 0.127),
                        (x + 0.033, 1.483, z),
                        (x + 0.132, 1.352, z + 0.016),
                        (x + 0.182, h, z + 0.065),
                    ],
                    [0.009, 0.014, 0.009, 0.006, 0.0007],
                    hair,
                    n=5,
                )
            for j in range(3):
                x = -0.116 + j * 0.03
                for k in range(13):
                    f.ball(
                        (x + 0.092 * (k / 12) ** 2, 1.649 - 0.026 * k, 0.14 + 0.007 * k),
                        (0.008, 0.014, 0.009),
                        flat,
                        [jet, jet, 0xCB6945, jade, jet, bronze, jet][k % 7],
                        6,
                        4,
                    )
        node(f, "Locks", (0, 1.735, 0), head)
    # Separate limbs articulate around the centre of the joints.
    for s, side in [(-1, "L"), (1, "R")]:
        x = s * (0.236 if not woman else 0.204)
        z = 0.006
        f = Form()
        rad = 0.085 if not woman else 0.071
        f.lathe(
            [
                (1.118, 0.052, 0.052, x + s * 0.067, z),
                (1.17, 0.062, 0.064, x + s * 0.065, z),
                (1.243, rad * 0.87, rad * 0.92, x + s * 0.053, z),
                (1.30, rad * 0.8, rad * 0.92, x + s * 0.043, z),
                (1.39, rad, rad + 0.004, x + s * 0.019, z),
                (1.445, rad * 0.87, rad * 0.86, x, z),
                (1.49, rad * 0.53, rad * 0.5, x - s * 0.016, z),
                (1.496, 0.01, 0.01, x - s * 0.019, z),
            ],
            linen if enemy else skin,
            bodyCol if enemy else tone,
            18 if hero else 10,
        )
        q = x + s * 0.052
        f.lathe(
            [(1.232, rad * 0.94, rad, q, z), (1.286, rad * 0.94, rad, q - s * 0.006, z)],
            gold if enemy else blue if hero else red,
            n=14,
        )
        if not enemy:
            for h in [1.22, 1.292]:
                f.ring((q, h, z), rad * 0.93, 0.005, gold, n=13)
            if hero:
                for j in range(3):
                    ff = 1.325 + j * 0.032
                    a = x + s * (0.038 - j * 0.008)
                    f.lathe(
                        [(ff, 0.089, 0.093, a, z), (ff + 0.018, 0.091, 0.095, a - 0.005 * s, z)],
                        flat,
                        0x982313 if j != 1 else 0x402323,
                        n=17,
                        start=-0.6 if s == 1 else -2.7,
                        end=2.7 if s == 1 else 0.6,
                    )
        arm = node(f, "Arm" + side, (x, 1.421, 0), torso)
        x += s * 0.069
        f = Form()
        f.lathe(
            [
                (0.857, 0.038, 0.038, x, -0.067),
                (0.965, 0.046, 0.048, x, -0.037),
                (1.05, 0.062, 0.065, x, -0.007),
                (1.12, 0.061, 0.061, x, 0.007),
                (1.165, 0.04, 0.044, x, 0.002),
            ],
            skin,
            tone,
            13 if hero else 9,
        )
        f.ball((x, 1.13, 0.001), (0.057, 0.058, 0.057), skin, tone, 10, 5)
        f.lathe(
            [(0.909, 0.047, 0.05, x, -0.05), (1.002, 0.059, 0.059, x, -0.027)],
            hide if enemy else red,
            n=12,
        )
        for i, h in enumerate([0.872, 0.887, 0.907, 1.004]):
            f.ring(
                (x, h, -0.065 + (h - 0.864) * 0.27),
                0.039 + (h - 0.864) * 0.135,
                0.007,
                gold if i != 1 else blue,
                n=11,
            )
        f.ball((x, 0.829, -0.079), (0.042, 0.068, 0.052), skin, tone, 10, 6)
        for i in range(4 if hero else 1):
            f.tube(
                [
                    (x, 0.816, -0.108 + 0.019 * i),
                    (x + s * 0.002, 0.767, -0.111 + 0.019 * i),
                    (x - s * 0.022, 0.747 + 0.003 * i, -0.106 + 0.019 * i),
                ],
                [0.013, 0.011, 0.008],
                skin,
                tone,
                7,
            )
        f.tube(
            [
                (x - s * 0.019, 0.837, -0.101),
                (x - s * 0.027, 0.801, -0.125),
                (x - s * 0.024, 0.779, -0.127),
            ],
            [0.017, 0.014, 0.008],
            skin,
            tone,
            6,
        )
        node(f, "Hand" + side, (x, 1.136, 0.003), arm)
        x = 0.104 * s
        f = Form()
        f.lathe(
            [
                (0.448, 0.073, 0.073, x, 0),
                (0.523, 0.076, 0.083, x, 0),
                (0.673, 0.093, 0.107, x, 0),
                (0.8, 0.103, 0.118, x, 0),
                (0.923, 0.089, 0.103, x, 0),
            ],
            hide if enemy else skin,
            tone,
            14 if hero else 9,
        )
        f.lathe(
            [
                (0.68 if not woman else 0.48, 0.102, 0.129, x, 0.002),
                (0.741, 0.106, 0.134, x, 0),
                (0.93, 0.099, 0.127, x, 0),
            ],
            dress,
            cloth,
            12,
        )
        thigh = node(f, "Leg" + side, (x, 0.908, 0), hips)
        f = Form()
        f.ball((x, 0.477, -0.016), (0.067, 0.072, 0.069), hide if enemy else skin, tone, 10, 5)
        f.lathe(
            [
                (0.087, 0.041, 0.052, x, 0.009),
                (0.199, 0.052, 0.062, x, 0.022),
                (0.346, 0.074, 0.084, x, 0.027),
                (0.398, 0.067, 0.068, x, 0.012),
                (0.495, 0.063, 0.066, x, 0),
            ],
            hide if enemy else skin,
            tone,
            13 if hero else 8,
        )
        if hero or enemy:
            f.lathe([(0.115, 0.056, 0.06, x, 0.009), (0.297, 0.075, 0.082, x, 0.025)], hide, n=11)
            for i in range(4):
                f.ring((x, 0.147 + 0.034 * i, 0.022), 0.057 + 0.005 * i, 0.006, rope, n=10)
        band(f, x, 0.379, 0.016, 0.074, 0.034, gold if enemy else blue, n=12)
        f.ball((x, 0.074, -0.039), (0.06, 0.057, 0.119), hide if enemy else skin, tone, 11, 5)
        f.ball((x, 0.038, -0.049), (0.067, 0.021, 0.135), hide, white, 10, 5)
        f.ball((x, 0.065, -0.101), (0.069, 0.045, 0.04), hide if not hero else red, white, 11, 5)
        node(f, "Calf" + side, (x, 0.475, 0), thigh)
    if hero or lord or woman:
        f = Form()
        for index in range(3):
            f.grid(
                [
                    [
                        (
                            (i / 6 - 0.5) * (0.19 if index != 1 else 0.31)
                            + index * 0.061
                            - 0.027
                            + j * 0.013,
                            0.97 - j * 0.054 + 0.011 * sin(i + j),
                            0.137 + j * 0.023 + 0.022 * sin(i * 3 + j * 0.4) + index * 0.023,
                        )
                        for i in range(7)
                    ]
                    for j in range(10 - index)
                ],
                red if index != 2 else blue,
                white,
                True,
                reverse=True,
            )
        if hero:
            # A longer asymmetric split sash, curved along the trade winds.
            for strip in range(3):
                rows = []
                for j in range(13):
                    t = j / 12
                    theta = t * 8.41 + strip
                    rows.append(
                        [
                            (
                                0.108 + 0.507 * t * (1 - 0.128 * strip) + 0.04 * sin(theta),
                                0.933
                                - 0.341 * t
                                - strip * 0.061 * t
                                + 0.061 * sin(theta)
                                + i * (0.034 + 0.01 * sin(theta)),
                                0.122 + 0.168 * t + 0.077 * sin(theta * 0.71) + 0.013 * i * i,
                            )
                            for i in [-2, -1, 0, 1, 2]
                        ]
                    )
                f.grid(rows, red if strip != 1 else blue, white if strip == 0 else 0xEAC6AC)
            f.ball((0.151, 0.93, 0.179), (0.068, 0.053, 0.065), red, n=12, k=6)
        node(f, "Sash", (0, 0.96, 0.145), hips)


for char in ["Araya", "Keeper", "Weaver", "Raider", "Captain"]:
    person(char)

# Collapse rigid joints to a single low-cost proxy outside conversation distance.
for name in ["Keeper", "Weaver", "Raider", "Captain"]:
    bpy.context.view_layer.update()
    nodes = [obj for obj in bpy.data.objects if obj.name.startswith(name + "_") and obj.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    parts = []
    for o in nodes:
        mesh = o.data.copy()
        mesh.transform(o.matrix_world)
        clone = group("proxy_part", data=mesh)
        clone.select_set(True)
        parts.append(clone)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name + "Far"
    m = obj.modifiers.new("Distant silhouette", "DECIMATE")
    m.ratio = 0.14
    bpy.ops.object.modifier_apply(modifier=m.name)
