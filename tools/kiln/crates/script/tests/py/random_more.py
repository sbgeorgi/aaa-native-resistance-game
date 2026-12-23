import random
r = random.Random(42); print(r.random(), r.randint(1, 100), r.uniform(-1, 1), r.choice('abcdef'), r.randrange(0, 100, 7), r.gauss(0, 1), r.sample(range(100), 5), r.choices('abc', k=5), r.choices([1, 2, 3], weights=[5, 1, 1], k=6)); l = list(range(10)); r.shuffle(l); print(l, r.getrandbits(16), r.triangular(0, 10, 3), r.expovariate(2), r.normalvariate(1, 2))
for s in (0, 1, -5, 2 ** 40, 'seed', 'kiln-é', 3.7, True): r = random.Random(s); print(s, r.random(), r.randint(0, 10 ** 12))
random.seed(7); a = random.random(); random.seed(7); print(a == random.random(), random.randint(1, 6), random.sample('abcdefgh', 3), random.sample(list(range(1000)), 30)[-3:]); r = random.Random(1); st = r.getstate(); a = [r.random() for _ in range(700)]; r.setstate(st); print(a == [r.random() for _ in range(700)], a[-1], sum(a))
class R(random.Random): pass
for f in (lambda: r.choice([]), lambda: r.randint(5, 1), lambda: r.sample([1], 2), lambda: r.randrange(0)):
    try: f()
    except (IndexError, ValueError) as e: print(type(e).__name__)
