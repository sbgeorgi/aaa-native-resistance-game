for a in (7, -7, 0, 1, -1):
    for b in (2, -2, 3, -3, 7):
        print(a, b, a // b, a % b, divmod(a, b), a / b, a * b, a - b)
for a in (7.5, -7.5, 0.0, -0.0, 1e300):
    for b in (2, -2, 0.3, -0.3, 1e-5):
        print(a, b, a // b, a % b, divmod(a, b))
print(2 ** 10, 2 ** -1, (-2) ** 3, -2 ** 2, 0 ** 0, 2 ** 0.5, (-8) ** -1, 10 ** 18, (-3) ** 39)
print(1 << 10, -1 >> 3, -17 >> 2, 5 & -2, 5 | -8, 5 ^ -1, ~5, ~-1, 1 << 62)
print(pow(3, 4, 5), pow(2, 62), pow(7, -1, 13), pow(-3, 3, 7), pow(2, 3, -5))
for e in ('1 // 0', '1 % 0', '1 / 0', '1.0 // 0', '1.0 % 0', '1.0 / 0', '0.0 ** -1', '0 ** -1', '1 << -1', 'divmod(1, 0)', 'pow(2, -1, 4)', 'int("x")', 'int("")', 'int("1.5")', 'float("x")', 'int(float("nan"))', 'int(float("inf"))'):
    try: print(eval(e) if False else None)
    except Exception as x: print(x)
def t(f):
    try: print(f())
    except Exception as x: print(type(x).__name__, x)
t(lambda: 1 // 0); t(lambda: 1 % 0); t(lambda: 1 / 0); t(lambda: 1.0 // 0); t(lambda: 1.0 % 0); t(lambda: 1.0 / 0)
t(lambda: 0.0 ** -1); t(lambda: 1 << -1); t(lambda: divmod(1, 0)); t(lambda: int('x')); t(lambda: int('')); t(lambda: int('1.5')); t(lambda: float('x'))
t(lambda: int(float('nan'))); t(lambda: int(float('inf'))); t(lambda: pow(2, -1, 4))
print(int('  42 '), int('-0'), int('1_000'), int('ff', 16), int('0xff', 16), int('0b101', 0), int('0o17', 0), int('z', 36), int('-101', 2))
print(int(3.99), int(-3.99), int(True), float('1e5'), float(' -inf '), float('nan'), float('1_0.5'), float('.5'), float('5.'))
print(True + True, True * 3, -True, ~True, True == 1, True is True, True & 1, True | False, True ^ True)
print((5).bit_length(), (-255).bit_length(), (0).bit_length(), (10).bit_count(), (3.0).is_integer(), (3.5).is_integer(), (0.75).as_integer_ratio())
print(abs(-3), abs(-3.5), abs(True), round(2.5), round(3.5), round(-2.5), round(2.675, 2), round(1234, -2), round(1250, -2), round(1350, -2), round(0.5), round(1.5), round(5e-324, 3), round(1e20, 2), round(-0.4), round(2.5, 0), round(15, -1), round(25, -1))
print(0xff, 0b11, 0o17, 1_000_000, 0XFF, 1e3, 1.5e-3, .5, 5., 1_0.0_1)
print(9007199254740993 / 3, 9223372036854775807 / 2, 9007199254740993 == 9007199254740992.0, 9007199254740993 > 9007199254740992.0)
print(sum([0.1] * 10), sum([1, 2.5]), sum([[1], [2]], []), sum(range(101)), sum([], 5), sum([0.1, 0.2, 0.3]), sum([1e16, 1.0, -1e16]))
print(hash(1) == hash(1.0), hash(5), hash(True), hash(-1), hash(2 ** 61 - 1), hash(0.5), hash(None) == hash(None))
print(7 .__add__(3) if False else 10, bin(10), hex(-255), oct(8), bin(-5), chr(97), ord('é'))
print(max(1, 2.0), max(2, 2.0), max(2.0, 2), min(1, 1.0), max([3, 1, 2]), max('b', 'a', key=ord), max([], default=7), min([(2, 'a'), (1, 'z')]), max([1, -5, 3], key=abs))
t(lambda: max([], default=1)); 
