a = []
for i in range(-20, 21):
    for j in (-7, -3, -1, 1, 2, 5, 9): a.append((i // j, i % j, i / j, i * 0.1 // (j * 0.3), i * 0.1 % (j * 0.3), round(i / j, 3), round(i / j * 100, -1), i ** 2 % j, i << 3 >> 1, i & j, i | j, i ^ j))
print(a); s = 0.0; h = 0
for i in range(5000): s = s * 0.999 + (i % 7) ** 1.3 / (i + 1); h = (h * 31 + i) & 0xFFFFFFFF; h ^= h >> 7
print(s, h); x = 0x9E3779B9; y = 1
for i in range(300): x = (x * 1664525 + 1013904223) % 2 ** 32; y = (y ^ (x >> 5)) * 7 & 0xFFFFFFF
print(x, y, x / 2 ** 32, '%.6f' % (x / 2 ** 32), f'{y / 3:.3e}', [round(x / 10 ** k, 2) for k in range(12)], [float(f'{x / 7:.{k}g}') for k in range(1, 18)])
print([str(v / 8) for v in range(20)], [v / 10 for v in range(30)], [1.1 ** k for k in range(-40, 40)], [10.0 ** k for k in range(-20, 25)])
