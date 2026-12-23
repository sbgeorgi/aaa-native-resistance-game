import random
for seed in (0, 1, 42, 123456789012, -5, 2**40 + 7):
    r = random.Random(seed)
    print(seed, r.random(), r.uniform(-2, 5), r.randint(1, 6), r.randrange(100), r.randrange(5, 50, 7), r.choice('abcdef'), r.getrandbits(20), r.getrandbits(50))
    print(r.gauss(0, 1), r.gauss(5, 2), r.normalvariate(0, 1), r.expovariate(1.5), r.triangular(0, 1, 0.3), r.triangular(), r.lognormvariate(0, 0.5), r.betavariate(2, 3), r.gammavariate(2.5, 1), r.gammavariate(0.5, 2), r.gammavariate(1, 2), r.vonmisesvariate(1, 2), r.paretovariate(3), r.weibullvariate(1, 2))
    l = list(range(12)); r.shuffle(l); print(l, r.sample(range(100), 5), r.sample(list('abcdefghij'), 8), r.choices([1, 2, 3], k=5), r.choices('abc', weights=[1, 5, 2], k=6), r.choices('ab', cum_weights=[1, 4], k=3), r.randbytes(3))
r = random.Random('text'); print(r.random(), r.randint(0, 10 ** 12)); r = random.Random(b'by'); print(r.random()); r = random.Random(2.5); print(r.random())
random.seed(7); a = [random.random() for _ in range(3)]; random.seed(7); print(a == [random.random() for _ in range(3)], random.random(), random.randint(0, 9), random.choice([1, 2, 3]))
r = random.Random(3); s = r.getstate(); x = r.random(); r.setstate(s); print(x == r.random(), r.sample(range(10 ** 6), 30)[:4])
r = random.Random(9); print([r.random() for _ in range(700)][-1], sum(r.gauss(0, 1) for _ in range(500)), sum(r.normalvariate() for _ in range(500)), r.randrange(2 ** 40), r.randint(-5, 5), r.random())
r = random.Random(1, ) ; print(r.randint(3, 3), r.uniform(2, 2), r.randrange(1), r.binomialvariate(10, 0.3) if hasattr(r, 'binomialvariate') and False else '')
for f in (lambda: r.randint(5, 1), lambda: r.choice([]), lambda: r.sample([1], 2), lambda: r.randrange(0)):
    try: f()
    except (ValueError, IndexError) as e: print(type(e).__name__)
