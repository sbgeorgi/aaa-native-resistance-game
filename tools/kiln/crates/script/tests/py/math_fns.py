import math
xs = [0.0, 0.1, 0.5, 1.0, 1.7, -0.3, 2.5, 10.0, 100.123, -7.77, 1e-9, 1e5, 123456.789]
for x in xs:
    print(x, *[getattr(math, f)(x) for f in 'sin cos tan atan sinh cosh tanh asinh exp expm1 exp2 cbrt fabs radians degrees floor ceil trunc'.split() if not (f in ('sinh', 'cosh', 'exp', 'expm1', 'exp2') and x > 700)])
    if abs(x) <= 1: print(math.asin(x), math.acos(x))
    if x > 0: print(math.log(x), math.log2(x), math.log10(x), math.sqrt(x), math.log1p(x), math.log(x, 3), x ** 0.3, x ** -1.7, math.pow(x, 2.2))
    print(math.atan2(x, 1.3), math.hypot(x, 2.2), math.hypot(x, 1, 2), math.dist((x, 1), (2, 5)), math.fmod(x, 0.7), math.copysign(3, x), math.modf(x), math.frexp(x), math.remainder(x, 0.7))
s = 0
for i in range(2000):
    x = i * 0.7331 - 500; s += math.sin(x) * 3 + math.cos(x) + math.exp(x / 200) + math.atan2(x, i + 1) + math.hypot(x, i) + abs(x) ** 0.37 + math.tan(x) + math.log(i + 1) + math.hypot(x, i, 3)
print(s)
print(math.pi, math.e, math.tau, math.inf, math.nan, math.gcd(12, 18), math.gcd(12, 18, 27), math.gcd(), math.lcm(4, 6), math.factorial(20), math.comb(10, 3), math.perm(5, 2), math.isqrt(99), math.fsum([0.1] * 10), math.prod([1, 2, 3]), math.prod([1.5, 2], start=2), math.isclose(1, 1 + 1e-10), math.isclose(0, 1e-10, abs_tol=1e-9), math.isfinite(1), math.isinf(math.inf), math.isnan(math.nan), math.ldexp(1.5, 3), math.floor(-1.5), math.ceil(-1.5), math.trunc(-1.5), math.floor(5), math.trunc(9007199254740993), math.ulp(1.0), math.nextafter(1.0, 2.0))
for f in (lambda: math.sqrt(-1), lambda: math.log(0), lambda: math.log(-1), lambda: math.acos(2), lambda: math.exp(1000), lambda: math.floor(math.inf), lambda: math.floor(math.nan), lambda: math.factorial(-1), lambda: math.fmod(1, 0), lambda: math.sin(math.inf), lambda: math.sqrt('a'), lambda: math.pow(0, -1), lambda: math.pow(-1, 0.5), lambda: math.atanh(1), lambda: 1e200 ** 2, lambda: math.cosh(1000)):
    try: print(f())
    except Exception as e: print(type(e).__name__)
print(1e200 * 1e200, -1e308 * 10, 5e-324 / 2)
