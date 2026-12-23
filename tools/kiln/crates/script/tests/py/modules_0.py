import random
for seed in (0, 1, 42, -5, 2 ** 40 + 3, 'abc', 1.5, 'héllo', b'xy', True):
    r = random.Random(seed)
    print(seed, r.random(), r.randint(1, 6), r.randrange(10), r.randrange(5, 100, 7), r.uniform(-1, 1), r.choice('abcdef'), r.gauss(0, 1), r.gauss(1, 2), r.sample(range(100), 5), r.sample([1, 2, 3], 3), r.choices('abc', k=4), r.choices('abc', weights=[1, 2, 3], k=4), r.choices([1, 2], cum_weights=[1, 5], k=3), r.getrandbits(10), r.getrandbits(32), r.getrandbits(50), r.triangular(0, 1, 0.3), r.triangular(), r.normalvariate(0, 1), r.expovariate(2), r.betavariate(2, 3), r.lognormvariate(0, 0.5), r.gammavariate(2, 1), r.gammavariate(0.5, 1), r.vonmisesvariate(0, 4), r.paretovariate(3), r.weibullvariate(1, 2))
    l = list(range(20)); r.shuffle(l); print(l, r.sample(range(1000000), 3), r.sample(list(range(30)), 25), r.randint(0, 2 ** 40), r.randrange(2 ** 33), r.randbytes(3) if seed == 1 else '')
random.seed(7); print(random.random(), random.randint(0, 9), random.choice([1, 2, 3]))
st = random.getstate(); a = random.random(); random.setstate(st); print(a == random.random())
s = random.Random(3); print([s.randrange(3) for _ in range(20)], [round(s.gauss(), 3) for _ in range(5)])
class R(random.Random): pass
print(R(5).random())
