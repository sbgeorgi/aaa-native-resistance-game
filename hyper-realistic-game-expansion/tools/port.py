"""Expansion pieces: garden mounds, coastal warehouses, signal house and trade goods."""


# Carved timber-and-coral-stone buildings of the fleet's occupied ports.
def adobe():
    f = Form()
    f.box((0, 1.841, 0), (7.783, 6.219, 5.45), stone, 0xF4E0AD)
    for x in [-2.61, 0, 2.61]:
        for h in [1.214, 3.689]:
            for s in [-1, 1]:
                z = s * 2.762
                f.box((x, h, z), (1.38, 1.603, 0.15), wood)
                f.box((x, h, z + 0.072 * s), (1.12, 1.4, 0.069), flat, 0x231E1A)
                f.box((x, h + 0.79, z + 0.096 * s), (1.671, 0.203, 0.291), hide)
                if h > 2:
                    f.box((x, h - 0.837, z + 0.172 * s), (1.76, 0.223, 0.442), stone)
                    for a in [-0.37, 0, 0.37]:
                        f.box((x + a, h, z + 0.138 * s), (0.052, 1.48, 0.077), wood)
    f.box((0, 1.191, 2.996), (1.899, 2.47, 0.19), hide)
    for j in range(8):
        f.box(
            (-0.802 + j * 0.235, 1.21, 3.102), (0.216, 2.365, 0.165), wood, shade(white, rnd(0.76, 1.12))
        )
    for j in [0.214, 1.67, 2.148]:
        f.box((0, j, 3.195), (1.992, 0.097, 0.095), flat, 0x4E3D34)
    for s in [1, -1]:
        f.grid(
            [
                [(-4.48, 4.791, s * 3.296), (4.48, 4.791, s * 3.296)],
                [(-2.78, 6.731, 0), (2.78, 6.731, 0)],
            ],
            wood,
            0xFFB290,
        )
        f.grid(
            [
                [(s * 4.48, 4.791, 3.296), (s * 4.48, 4.791, -3.296)],
                [(s * 2.78, 6.731, 0.06), (s * 2.78, 6.731, -0.06)],
            ],
            wood,
            0xFFB290,
        )
        f.box((0, 4.823, 3.274 * s), (8.961, 0.195, 0.174), hide)
        f.box((4.401 * s, 4.824, 0), (0.16, 0.195, 6.522), hide)
    f.box((0, 2.681, 3.16), (8.203, 0.217, 1.744), wood)
    for x in [-3.911, -1.561, 1.561, 3.911]:
        f.box((x, 1.296, 3.959), (0.126, 3.201, 0.126), bark)
    for i in range(18):
        f.box((-3.94 + i * 0.46, 3.074, 3.977), (0.083, 0.78, 0.083), wood)
    f.box((0, 3.474, 3.96), (8.176, 0.099, 0.18), wood)
    f.finish("Customs")


adobe()
f = Form()
for k in range(3):
    h = 3.48 * k
    f.box((0, h + 0.89, 0), (4.147, 4.98, 4.147), stone)
    f.box((0, h + 2.979, 0), (4.42, 0.301, 4.42), hide)
    for q in range(4):
        a = q * pi / 2
        f.box((2.072 * sin(a), h + 1.394, 2.072 * cos(a)), (0.861, 1.695, 0.096), flat, 0x34221E, a)
        f.box((2.117 * sin(a), h + 2.216, 2.117 * cos(a)), (1.04, 0.183, 0.274), wood, turn=a)
        f.box((2.122 * sin(a), h + 0.576, 2.122 * cos(a)), (1.04, 0.182, 0.266), wood, turn=a)
f.box((0, 10.494, 0), (5.124, 0.463, 5.124), wood)
for q in range(4):
    a = q * pi / 2
    f.box((2.016 * sin(a), 11.232, 2.016 * cos(a)), (4.663, 1.248, 0.626), stone, turn=a)
    for j in [-1.99, 0, 1.99]:
        f.box(
            (2.054 * sin(a) + j * cos(a), 12.103, 2.054 * cos(a) - j * sin(a)),
            (0.822, 0.536, 0.616),
            stone,
            turn=a,
        )
f.tube([(0, 10, 0), (0, 17.284, 0)], 0.082, bark, n=7)
f.grid(
    [[(0.879 * i, 15.481 + v + 0.182 * sin(i), 0.372 * sin(i)) for i in range(6)] for v in [0, 1.721]],
    red,
)
f.finish("Signal")

f = Form()
for k in range(7):
    x = k * 1.401 - 4.237
    f.box((x, 1.244, 0), (1.42, 5.12, 0.652), stone, shade(white, rnd(0.84, 1.08)))
    f.box((x, 4.006, 0), (0.612, 0.857, 0.662), stone)
f.box((0, 3.589, 0), (9.82, 0.33, 0.782), stone, 0xD9CB9E)
f.finish("Rampart")

# Raised soil and palmate yuca leaves; several staggered seedlings per mound.
f = Form()
for j in range(3):
    x = -1.26 + j * 1.26
    f.ball((x, 0, 0), (0.78, 0.372, 0.836), bark, 0xD6B890, n=8, k=5)
    f.tube([(x, 0.1, 0), (x + 0.118, 0.991, 0)], [0.039, 0.024], bark, n=6)
    for k in range(6):
        a = k * 2.426
        tip = (x + 0.104 + 0.359 * sin(a), 0.683 + 0.084 * k, 0.359 * cos(a))
        f.tube([(x + 0.081, tip[1] - 0.21, 0), tip], [0.014, 0.007], flat, 0x99A94F, n=4)
        for i in range(-2, 3):
            b = a + 0.466 * i
            c = cos(b)
            s = sin(b)
            v = V(tip)
            f.grid(
                [
                    [v, v + V((0.011, 0, 0))],
                    [
                        v + V((s * 0.124 + c * 0.043, 0.022, c * 0.124 - s * 0.043)),
                        v + V((s * 0.124 - c * 0.043, 0.052, c * 0.124 + s * 0.043)),
                    ],
                    [v + V((s * 0.271, -0.041, c * 0.271)), v + V((s * 0.271, -0.042, c * 0.27))],
                ],
                flat,
                random.choice([0x759931, 0x426B23, 0x96BD48]),
            )
f.finish("Garden")
f = Form()
for s in [-1, 1]:
    f.tube([(s * 2.022, -0.46, 0), (s * 2.287, 2.113, 0)], 0.118, bark, n=7)
f.grid(
    [
        [
            (
                (i / 7 - 1) * 2.175,
                0.663 + (i / 7 - 1) ** 2 + 0.123 * (j / 3 - 1) ** 2,
                (j / 3 - 1) * (0.033 + 0.54 * sin(pi * i / 14)),
            )
            for j in range(7)
        ]
        for i in range(15)
    ],
    blue,
)
for s in [-1, 1]:
    f.tube([(s * 2.177, 1.681, 0), (s * 2.179, 1.935, 0)], 0.157, rope)
f.finish("Hammock")

f = Form()
for x, y, z in [(-0.82, 0, 0), (0.252, 0, 0.27), (-0.296, 0.914, 0)]:
    f.lathe(
        [(y + h, r, r, x, z) for h, r in [(0, 0.409), (0.526, 0.475), (1.04, 0.405), (1.04, 0.001)]],
        wood,
        n=12,
        soft=False,
    )
    for h in [0.128, 0.823]:
        f.ring((x, y + h, z), 0.431, 0.037, flat, 0x524938, n=10)
f.box((0.907, 0.389, -0.662), (0.92, 0.876, 0.967), wood)
f.finish("Freight")

# Independent harvest meshes all use the existing atlas.
f = Form()
f.ball((0, 0.098, 0), (0.152, 0.169, 0.144), flat, 0xF39B40, 9, 6)
f.ball((0.092, 0.289, 0), (0.132, 0.037, 0.063), flat, 0x80B839, 8, 4)
f.tube([(0, 0.206, 0), (0.034, 0.321, 0)], 0.017, bark, n=4)
f.finish("guava")
f = Form()
for k in range(3):
    x = 0.13 * (k - 1)
    f.tube(
        [(x, 0.08, -0.208), (x, 0.104, -0.116), (x, 0.116, 0.157), (x, 0.146, 0.237)],
        [0.012, 0.078, 0.069, 0.016],
        bark,
        0xFFDDA2,
        7,
    )
f.ring((0, 0.157, 0), 0.176, 0.019, rope, n=9)
f.finish("cassava")
f = Form()
for k in range(8):
    f.ball((rnd(-0.088, 0.088), rnd(0.086, 0.209), rnd(-0.062, 0.064)), 0.108, linen, n=7, k=4)
f.finish("fiber")
f = Form()
for k in range(7):
    a = T * k / 7
    v = V((sin(a), 0, cos(a)))
    q = V((cos(a), 0, -sin(a)))
    f.grid(
        [
            [(0, 0, 0), (0.012, 0, 0)],
            [v * 0.17 + q * 0.062 + V((0, 0.188, 0)), v * 0.17 - q * 0.062 + V((0, 0.211, 0))],
            [v * 0.26 + V((0, 0.386, 0)), v * 0.259 + V((0, 0.383, 0))],
        ],
        flat,
        0x95D759,
    )
f.finish("herb")
f = Form()
f.tube(
    [
        (-0.208, 0.081, 0.139),
        (-0.116, 0.088, 0.062),
        (0.046, 0.139, 0),
        (0.164, 0.218, -0.061),
        (0.238, 0.346, -0.116),
    ],
    [0.023, 0.065, 0.171, 0.096, 0.004],
    linen,
    0xFFC8B3,
    n=10,
)
for j in range(10):
    a = T * j / 10
    f.tube(
        [(0.05 + 0.136 * cos(a), 0.174, 0.136 * sin(a)), (0.05 + 0.183 * cos(a), 0.264, 0.184 * sin(a))],
        [0.049, 0.003],
        linen,
        0xF8C287,
        n=5,
    )
f.finish("shell")
f = Form()
f.lathe([(0, 0.042), (0.123, 0.173), (0.329, 0.129), (0.45, 0.027)], flat, 0x28D6A9, 6, soft=False)
f.finish("jade")
