"""Light-bearing fantasy focus objects, anchored to the palm by the runtime."""

# The tide spiral is a band of weathered gold around an aquamarine core.
f = Form()
for i in range(4):

    def spiral(t):
        r = 0.031 + t * 0.142
        a = t * 2.8 * pi + i * pi / 2
        return (r * cos(a), r * sin(a), 0.023 * sin(2 * a))

    f.tube([spiral(j / 18) for j in range(19)], [0.016 - j * 0.00057 for j in range(19)], gold, n=6)
    f.ball(spiral(0.945), 0.018, flat, 0x53EEE7, n=8, k=5)
f.ball((0, 0, 0), (0.067, 0.067, 0.047), flat, 0x29DEEB, 10, 6)
f.finish("TideFocus")
# Sun medallion: tessellated petals around a central amber bead.
f = Form()
f.ball((0, 0, 0), (0.143, 0.143, 0.034), gold, n=14, k=7)
for j in range(16):
    a = j * T / 16
    direction = V((cos(a), sin(a), 0))
    f.tube(
        [direction * 0.104, direction * 0.159, direction * (0.186 if j % 2 else 0.23)],
        [0.024, 0.024, 0.004],
        gold,
        n=5,
    )
    f.ball((0.11 * cos(a), 0.11 * sin(a), 0.028), 0.012, flat, 0xA63C13, 6, 4)
f.ball((0, 0, 0), (0.08, 0.08, 0.049), flat, 0xFF8833, n=12, k=7)
f.finish("SolarFocus")
# Floating stormstones and offset bands.
f = Form()
for s in [-1, 1]:

    def point(a):
        return (0.166 * cos(a), 0.166 * sin(a), s * 0.065 * sin(a))

    f.tube([point(i * T / 26) for i in range(27)], 0.008, gold, n=5)
    for j in range(5):
        a = j * T / 5 + s * 0.13
        f.ball(point(a), 0.021, flat, 0xC6B1FF, 6, 4)
f.lathe(
    [(-0.261, 0.001), (-0.065, 0.081), (0.051, 0.072), (0.251, 0.005)], flat, 0x9767E0, n=6, soft=False
)
f.ring((0, -0.014, 0), 0.089, 0.009, gold, n=10)
f.finish("StormFocus")

# Optional captain crests attach at head height. Each class has a distinct silhouette.
f = Form()
for i in range(9):
    a = (i / 8 - 0.5) * 3.194
    f.tube(
        [
            (0.132 * sin(a), 0.164, -0.14 * cos(a)),
            (0.175 * sin(a), 0.221, -0.162 * cos(a)),
            (0.222 * sin(a), 0.281 + 0.057 * cos(a * 3), -0.149 * cos(a)),
        ],
        [0.022, 0.016, 0.001],
        gold,
        n=7,
    )
f.ring((0, 0.182, -0.01), 0.131, 0.023, gold, n=16, ratio=1.135)
f.ball((0, 0.182, -0.164), 0.033, flat, 0xFFCC59, n=9, k=6)
f.finish("SolarCrest")
f = Form()
for s in [-1, 1]:
    for i in range(3):
        f.tube(
            [
                (s * 0.109, 0.141, -0.031),
                (s * 0.173, 0.16, -0.062),
                (s * 0.217, 0.212 - 0.035 * i, 0.014 * i),
                (s * 0.295, 0.248 - 0.033 * i, 0.056),
            ],
            [0.02, 0.031, 0.019, 0.003],
            blue,
            n=8,
        )
f.ball((0, 0.121, -0.123), (0.101, 0.121, 0.039), gold, n=9, k=6)
for s in [-1, 1]:
    f.ball((s * 0.042, 0.094, -0.158), (0.031, 0.014, 0.013), flat, 0x241E32, 8, 5)
f.finish("StormCrest")
f = Form()
for i in range(6):
    x = i * 0.046 - 0.114
    f.tube(
        [
            (x, 0.126, 0.018),
            (x, 0.231, -0.104),
            (x + 0.14, 0.349, -0.01),
            (x + 0.241, 0.334, 0.072),
            (x + 0.267, 0.299, 0.208),
        ],
        [0.008, 0.026, 0.031, 0.024, 0.001],
        plume,
        n=8,
    )
f.ring((0, 0.156, -0.01), 0.132, 0.016, red, n=16, ratio=1.212)
f.finish("CoralCrest")
