"""Environments and vessels. Simplified companion meshes for distance tiers."""


def house(far=False):
    f = Form()
    k = 12 if far else 28
    panels = 2 if far else 8
    for j in range(panels):
        width = (T - 0.496) / panels
        f.lathe(
            [(-1.32, 2.86), (2.46, 2.86)],
            cane,
            lambda u, v: shade(0xFFEFD9, 0.24 + 0.7 * sin(v * pi - 0.51)),
            k // panels + 1,
            start=0.248 + j * width,
            end=0.248 + (j + 1) * width,
        )
    f.lathe([(-1.36, 2.78), (2.38, 2.78)], flat, 0x271711, 10)
    for j in range(panels):
        f.lathe(
            [(2.02, 3.71), (2.64, 3.06), (3.78, 2.07), (5.34, 0.85), (6.42, 0.21)],
            straw,
            lambda u, v: shade(white, 0.74 + 0.26 * v),
            k // panels + 1,
            start=j * T / panels,
            end=(j + 1) * T / panels,
        )
    if not far:
        for i in range(15):
            a = 0.254 + i * (T - 0.508) / 14
            x = sin(a) * 2.86
            z = cos(a) * 2.86
            f.tube([(x, -1.4, z), (x, 2.46, z)], 0.088, wood, n=7)
            f.tube([(x, 2.36, z), (x * 1.26, 2.06, z * 1.26)], 0.069, bark, n=6)
        f.lathe([(0.244, 2.872), (0.531, 2.872)], red, n=30, start=0.245, end=T - 0.245)
        for y in [0.263, 1.951]:
            f.tube(
                [
                    (sin(0.24 + i * (T - 0.48) / 30) * 2.884, y, cos(0.24 + i * (T - 0.48) / 30) * 2.884)
                    for i in range(31)
                ],
                0.044,
                rope,
                n=5,
            )
        for y, r, d, h in [
            (2.2, 3.73, 1.187, 1.06),
            (3.03, 2.827, 0.98, 1.12),
            (3.92, 2.026, 0.77, 1.04),
            (4.69, 1.452, 0.72, 1.08),
        ]:
            rows = [[], [], [], []]
            for i in range(79):
                a = i * T / 78
                drop = rnd(0.012, 0.29)
                for j in range(4):
                    rr = r - d * j / 3 + rnd(-0.028, 0.033)
                    rows[j].append((sin(a) * rr, y + h * j / 3 - drop * (1 - j / 3), cos(a) * rr))
            for panel in range(6):
                f.grid(
                    [row[panel * 13 : panel * 13 + 14] for row in rows],
                    straw,
                    lambda u, v: shade(white, 0.69 + 0.31 * sin(0.1 + v * pi)),
                )
        f.box((0, 1.984, 2.874), (1.759, 0.141, 0.214), wood)
        f.panel((0, 1.868, 2.997), (1.699, 0, 0), (0, 0.307, 0), blue)
        f.box((0, 0.078, 3.128), (1.809, 0.204, 0.72), wood)
        f.lathe([(2.045, 3.695), (2.51, 2.754)], hide, 0x9A8574, n=28)
        for i in range(6):
            a = T * i / 6
            f.tube(
                [(0.071 * sin(a), 5.879, 0.071 * cos(a)), (0.314 * sin(a), 6.937, 0.314 * cos(a))],
                0.047,
                wood,
                n=5,
            )
        f.ring((0, 6.416, 0), 0.218, 0.049, rope, n=10)
    f.finish("HutFar" if far else "Hut")


house()
house(True)

f = Form()
# Rectangular great house, shaded portico on the south side.
f.box((0, 0.664, 0), (9.24, 3.96, 5.504), cane, 0xD5B795)
for y, m in [(2.364, red), (0.356, blue)]:
    for x in [-2.36, 2.36]:
        f.box((x, y, 0), (4.69, 0.37, 5.55), m)
for x in [-4.51, -2.837, 0, 2.837, 4.51]:
    for z in [-2.716, 2.79]:
        f.box((x, 1.42, z), (0.198, 3.32, 0.218), bark)
for sign in [-1, 1]:
    f.box((sign * 1.675, 1.29, 2.812), (1.733, 2.538, 0.084), flat, 0x221819)
    for x in [0.81, 2.54]:
        f.box((sign * x, 1.27, 2.931), (0.166, 2.54, 0.214), wood)
    for j in range(3):
        v = j / 3
        f.panel(
            (0, 2.614 + v * 3.797, sign * (3.505 - 3.405 * v)),
            (11.482, 0, 0),
            (0, 1.738, -sign * 1.583),
            straw,
        )
    f.grid(
        [
            [(sign * 4.721, 2.396, -3.795), (sign * 4.721, 2.396, 3.795)],
            [(sign * 4.721, 5.902, 0), (sign * 4.721, 5.902, 0.041)],
        ],
        cane,
    )
    f.tube(
        [(sign * 5.578, 1.782, -4.265), (sign * 5.578, 5.978, 0), (sign * 5.578, 1.782, 4.265)],
        0.096,
        wood,
    )
    for x in [1.58, 4.179]:
        f.tube([(sign * x, -0.29, 4.39), (sign * x, 2.791, 4.39)], 0.123, wood)
        for y in [0.598, 2.31]:
            f.tube([(sign * x, y, 4.39), (sign * x, y + 0.23, 4.39)], 0.138, red)
    f.tube([(sign * 5.232, 5.86, 0), (sign * 5.83, 6.668, 0.01)], 0.08, wood)
f.tube([(-5.834, 5.91, 0), (5.834, 5.91, 0)], 0.152, wood)
f.box((0, 0.09, 3.682), (9.32, 0.354, 2.377), wood)
f.panel((0, 2.807, 3.729), (10.136, 0, 0), (0, -0.319, 2.237), red)
f.panel((0, 2.514, 4.841), (10.126, 0, 0), (0, 0.299, 0), blue)
f.finish("Hall")

f = Form()


def pot(x, y, z, r):
    f.lathe(
        [
            (y, r * 0.51, r * 0.51, x, z),
            (y + r * 0.52, r, r, x, z),
            (y + r * 0.93, r * 0.85, r * 0.85, x, z),
            (y + r * 1.22, r * 0.42, r * 0.42, x, z),
            (y + r * 1.32, r * 0.57, r * 0.57, x, z),
            (y + r * 1.43, r * 0.51, r * 0.51, x, z),
            (y + r * 1.18, r * 0.364, r * 0.364, x, z),
        ],
        flat,
        0xC5623A,
        n=9,
    )
    f.tube([(x, y + r * 0.648, z), (x, y + r * 0.91, z)], [r * 0.985, r * 0.904], red, n=9)
    f.lathe(
        [(y + r * 1.18, r * 0.363, r * 0.363, x, z), (y + r * 1.18, 0.001, 0.001, x, z)],
        flat,
        0x231813,
        9,
    )


for x in [-1.529, 1.529]:
    for z in [-0.96, 0.96]:
        f.tube([(x, -0.287, z), (x, 2.559, z)], 0.076, wood, n=7)
f.box((0, 0.871, 0.489), (3.512, 0.166, 1.221), wood)
f.box((0, 0.44, 0.391), (3.045, 0.781, 1.013), cane)
f.panel((0, 0.606, 1.111), (3.508, 0, 0), (0, 0.62, 0), red)
for j in range(5):
    x = (j - 2) * 0.724
    f.grid(
        [
            [(x + k * 0.362, 2.796 - abs(i) * 0.29 + 0.052 * k * k, i * 0.688) for k in [-1, 0, 1]]
            for i in [-2, -1, 0, 1, 2]
        ],
        blue if j % 2 == 0 else linen,
    )
    f.panel((x, 2.086, 1.376), (0.724, 0, 0), (0, 0.348, 0), red if j % 2 == 0 else linen)
for j in range(36):
    f.ball(
        (rnd(-1.471, 0.629), rnd(1, 1.11), rnd(0.051, 0.993)),
        rnd(0.074, 0.148),
        flat,
        random.choice([0xC94224, 0x92BE36, 0xF1B539]),
        6,
        4,
    )
for x, y, z, r in [
    (1, 0.96, 0.69, 0.285),
    (1.443, 0.96, 0.15, 0.19),
    (-2.14, 0, 1.178, 0.414),
    (-1.85, 0, 0.311, 0.323),
]:
    pot(x, y, z, r)
f.finish("Stall")

f = Form()
f.box((0, 0.412, 0), (1.484, 0.82, 0.84), wood)
f.box((0, 0.821, 0), (1.557, 0.208, 0.896), cane)
for x in [-0.49, 0.49]:
    f.box((x, 0.49, 0), (0.119, 0.932, 0.921), hide)
for y in [0.09, 0.712, 0.904]:
    f.box((0, y, 0), (1.598, 0.064, 0.912), gold)
f.box((0, 0.678, 0.484), (0.268, 0.257, 0.088), gold)
f.ball((0, 0.678, 0.561), 0.084, flat, 0x28FCEA, n=8, k=4)
f.finish("Chest")

f = Form()
for k in range(3):
    f.box((0, 0.124 + 0.239 * k, 0), (4.8 - k * 0.607, 0.272, 4.8 - k * 0.607), stone, 0xC2C1A3)
for s in [-1, 1]:
    f.lathe(
        [
            (0.692, 0.71, 0.52, s * 0.91, 0),
            (3, 0.513, 0.424, s * 1.114, 0),
            (3.275, 0.624, 0.524, s * 1.114, 0),
        ],
        stone,
        n=9,
        soft=False,
    )
    for h in [1.11, 1.72, 2.331, 2.943]:
        x = (0.904 + h * 0.069) * s
        f.tube([(x, h, 0), (x, h + 0.19, 0)], 0.713 - 0.055 * h, gold if h > 2 else blue, n=9)
    f.box((s * 1.139, 3.342, 0), (1.34, 0.321, 1.322), stone)
    f.box((s * 1.139, 3.546, 0), (1.104, 0.118, 1.129), gold)
f.box((0, 3.846, 0), (4.316, 0.618, 1.232), stone)
f.box((0, 4.176, 0), (4.668, 0.204, 1.354), stone, 0x9B997B)
f.box((0, 3.869, 0), (4.326, 0.342, 1.245), blue)
for k in range(12):
    a = k * T / 12
    f.ball((0.871 * sin(a), 4.318 + 0.871 * cos(a), 0.681), 0.084, flat, 0x5DFFF4, 7, 4)
f.ball((0, 4.318, 0.63), (0.71, 0.71, 0.173), gold)
f.ball((0, 4.318, 0.756), (0.506, 0.506, 0.144), stone, 0x549993)
f.tube(
    [(0.031 * i * sin(0.366 * i), 4.318 + 0.031 * i * cos(0.366 * i), 0.927) for i in range(23)],
    0.056,
    flat,
    0x78FFFC,
    n=6,
)
f.finish("Gate")

f = Form()
for s in [-1, 1]:
    for q in [-1, 1]:
        f.tube([(s * 1.783, -1, q * 1.783), (s * 1.325, 7, q * 1.325)], 0.191, bark)
        f.tube([(q * 1.64, 0.327, s * 1.64), (-q * 1.383, 4.738, s * 1.383)], 0.106, bark)
    for y in [5.847, 6.238]:
        f.box((0, y, s * 1.6), (3.34, 0.158, 0.165), wood)
        f.box((s * 1.6, y, 0), (0.165, 0.158, 3.34), wood)
f.box((0, 5.032, 0), (3.674, 0.483, 3.674), wood)
f.tube([(0, 7, 0), (0, 9.824, 0)], [3.225, 0.029], straw, n=6, soft=False)
f.tube([(0, 8.2, 0), (0, 12.17, 0)], 0.084, bark, n=7)
f.grid(
    [[(j * 0.677, 10.411 + y + 0.148 * sin(j * 2), 0.277 * sin(j)) for j in range(5)] for y in [0, 1.62]],
    red,
)
f.finish("Tower")

f = Form()
for j in range(12):
    a = T * j / 12
    f.ball((0.784 * sin(a), 0.147, 0.784 * cos(a)), (0.261, 0.175, 0.241), stone, 0x87786C, n=7, k=4)
for i in range(7):
    a = T * i / 7
    f.tube(
        [(0.617 * sin(a), 0.116, 0.617 * cos(a)), (-0.23 * sin(a), 0.744, -0.23 * cos(a))],
        [0.118, 0.079],
        bark,
        n=6,
    )
f.finish("Fire")

f = Form()
for k in range(4):
    f.box((0, 0.169 * k - 0.208, 0), (3.657 - 0.5 * k, 0.273, 3.657 - 0.5 * k), stone)
f.lathe(
    [
        (0.347, 1.11),
        (1.149, 0.701),
        (1.646, 0.794),
        (1.899, 0.629),
        (2.371, 0.723),
        (3.243, 0.49),
        (3.687, 0.03),
    ],
    stone,
    n=9,
    soft=False,
)
for j in range(2):
    f.tube([(0, 0.876 + 0.688 * j, 0), (0, 1.162 + 0.688 * j, 0)], [0.922, 0.804], red, n=8)
f.ball((0, 2.161, 0.628), (0.62, 0.64, 0.229), gold, n=10, k=6)
f.ball((0, 2.161, 0.804), (0.443, 0.457, 0.121), flat, 0x249787)
f.finish("Stone")

f = Form()
for j in range(8):
    f.box(
        (0, 0.721, -1.778 + j * 0.506),
        (3.254 + rnd(-0.137, 0.137), 0.236, 0.489),
        wood,
        shade(white, rnd(0.75, 1.02)),
    )
for s in [-1, 1]:
    f.box((s * 1.09, 0.49, 0), (0.271, 0.289, 4.041), wood)
    f.tube([(s * 1.472, -4, 1.784), (s * 1.472, 1.498, 1.784)], 0.134, bark, n=8)
    f.tube([(s * 1.472, 1.109, 1.784), (s * 1.472, 1.348, 1.784)], 0.151, rope, n=8)
    f.ball((s * 1.472, 1.49, 1.784), (0.139, 0.042, 0.139), wood, n=8, k=4)
f.finish("Pier")

# Curved dugout with a real inner skin and three seats.
f = Form()
rows = []
for i in range(21):
    t = i / 10 - 1
    w = (1 - t**4) * 0.695 + 0.065
    h = 0.543 * abs(t) ** 4
    z = t * 3.861
    rows.append(
        [
            (u * w, h + y, z)
            for u, y in [
                (-0.901, 0.429),
                (-1, 0.431),
                (-0.911, 0.01),
                (-0.681, -0.27),
                (0, -0.393),
                (0.681, -0.27),
                (0.914, 0.01),
                (1, 0.431),
                (0.896, 0.431),
                (0.776, 0.042),
                (0, -0.145),
                (-0.776, 0.042),
                (-0.901, 0.429),
            ]
        ]
    )
f.grid(rows, wood)
for s in [-1, 1]:
    f.grid(
        [
            [
                (s * ((1 - t**4) * 0.695 + 0.065) * q, 0.543 * abs(t) ** 4 + y, t * 3.861)
                for q, y in [(0.981, 0.246), (1.014, 0.414)]
            ]
            for t in [i / 10 - 1 for i in range(21)]
        ],
        red,
    )
    f.tube(
        [
            (s * ((1 - t**4) * 0.695 + 0.065), 0.543 * abs(t) ** 4 + 0.441, t * 3.861)
            for t in [i / 10 - 1 for i in range(21)]
        ],
        0.043,
        rope,
        n=5,
    )
for z in [-1.85, 0, 1.85]:
    f.box((0, 0.287, z), (1.411, 0.124, 0.406), wood)
f.finish("Canoe")


def ship(far):
    f = Form()
    n = 10 if far else 22

    # The bow narrows forward and the aftercastle rises to the stern.
    def dims(t):
        return (
            0.305 + 3.178 * (1 - 0.531 * t * t + 0.419 * t**3),
            0.773 * t * t + 0.482 * max(0, t),
            t * 12.411,
        )

    hull = []
    deck = []
    for i in range(n + 1):
        t = i * 2 / n - 1
        w, d, z = dims(t)
        hull.append(
            [
                (w * q, y + d, z)
                for q, y in [
                    (-0.908, 2.324),
                    (-1, 0.573),
                    (-0.88, -0.551),
                    (-0.61, -1.332),
                    (0, -1.733),
                    (0.61, -1.332),
                    (0.88, -0.551),
                    (1, 0.573),
                    (0.908, 2.324),
                ]
            ]
        )
        deck.append([(-0.908 * w, d + 2.31, z), (0.908 * w, d + 2.31, z)])
    f.grid(hull, wood, 0xE1BB90)
    f.grid(deck, wood, reverse=True)
    for t in [-1, 1]:
        w, d, z = dims(t)
        f.box((0, 0.853 + d, z), (w * 1.827, 2.956, 0.199), wood)
    for s in [-1, 1]:
        for y, wfactor in [(2.328, 0.915), (0.705, 1)] + (
            [] if far else [(1.766, 0.964), (1.628, 0.969), (0.291, 1), (2.989, 0.929)]
        ):
            path = [
                (w * wfactor * s, y + d, z) for w, d, z in [dims(2 * i / n - 1) for i in range(n + 1)]
            ]
            f.tube(
                path,
                0.068 if y > 2.8 else 0.117,
                gold if y == 1.628 else wood,
                0xDCA972 if y == 0.705 else white,
                n=5,
            )
        if not far:
            for j in range(n):
                w, d, z = dims(2 * j / n - 1)
                f.tube([(w * 0.916 * s, d + 2.329, z), (w * 0.926 * s, d + 3, z)], 0.067, wood, n=5)
                if j % 2 and j > 4:
                    f.box((w * 0.976 * s, d + 1.183, z), (0.138, 0.551, 0.659), flat, 0x231419)
    f.box((0, 3.683, 9.869), (5.752, 1.429, 5.198), wood)
    f.box((0, 4.469, 9.869), (6.031, 0.257, 5.387), wood)
    f.box((0, 5.008, 12.163), (5.986, 0.926, 0.482), red)
    for s in [-1, 1]:
        f.box((s * 2.912, 4.946, 9.882), (0.33, 0.809, 5.281), wood)
        for z in [8.174, 9.779, 11.561]:
            f.box((s * 2.882, 3.807, z), (0.13, 0.691, 0.997), gold)
            f.box((s * 2.921, 3.811, z), (0.129, 0.551, 0.877), flat, 0x342322)
    f.tube([(0, 2.871, -9.372), (0, 5.167, -18.8)], [0.221, 0.086], wood, n=6)
    f.tube(
        [
            (0, 5.119, -18.783),
            (0, 15.21, -5.569),
            (0, 19.418, 1.313),
            (0, 14.713, 8.561),
            (0, 5.23, 12.391),
        ],
        0.041,
        rope,
        n=4,
    )
    for z, h, length, width in [
        (-5.569, 15.21, 7.879, 10.179),
        (1.313, 19.421, 9.267, 12.996),
        (8.551, 14.741, 6.391, 7.091),
    ]:
        f.tube([(0, 2, z), (0, h + 1.772, z)], [0.285, 0.118], wood, n=7)
        f.tube([(0, h, z), (0, h + 0.831, z)], [0.306, 0.996], wood, n=9)
        for s in [-1, 1]:
            for end in [0] if far else [-1.723, 0, 1.719]:
                w, d, _ = dims((z + end) / 12.411)
                f.tube([(s * w * 0.941, 2.544 + d, z + end), (0, h - 0.261, z)], 0.035, hide, n=4)
        for stage in range(2 if z < 8 else 1):
            size = width * (0.63 if stage else 1)
            height = length * (0.403 if stage else 1)
            ytop = h - 1.195 if stage else h * 0.69
            f.tube([(-size * 0.556, ytop, z - 0.121), (size * 0.556, ytop, z - 0.121)], 0.121, wood, n=6)

            def sail(u, v, off=0):
                x = (u - 0.5) * size
                return (
                    x,
                    ytop - height * (1 - v) + 0.481 * (1 - v) * cos(u * pi * 2),
                    z - 0.212 - off - 1.985 * sin(pi * v) * (0.561 + 0.517 * sin(pi * u)),
                )

            res = 4 if far else 12
            f.grid(
                [[sail(i / res, j / res) for i in range(res + 1)] for j in range(res + 1)],
                linen,
                0xFFF5DE,
            )
            # Crimson compass-rose ensign inlaid on each face of the mainsails.
            if not stage:
                for side in [-1, 1]:
                    for a in range(4):

                        def emblem(u, v):
                            b = a * pi / 2
                            c = (u - 0.5) * (0.068 + 0.093 * v)
                            d = v * 0.278
                            return sail(
                                0.5 + cos(b) * c + sin(b) * d,
                                0.5 + (cos(b) * d - sin(b) * c) * 1.29,
                                side * (0.18 if far else 0.057),
                            )

                        f.grid(
                            [[emblem(i / 2, j / 4) for i in range(3)] for j in range(5)], flat, 0xB32118
                        )
            if not far:
                for i in range(1, 10):
                    f.tube([sail(i / 10, j / 10, 0.025) for j in range(11)], 0.009, rope, n=3)
        f.grid(
            [
                [
                    (j * 0.196, h + 1.797 - v * (0.919 - j * 0.062) + 0.131 * sin(j), z + j * 0.621)
                    for j in range(7)
                ]
                for v in [0, 1]
            ],
            red,
        )
    f.finish("ShipFar" if far else "Ship")


ship(False)
ship(True)
