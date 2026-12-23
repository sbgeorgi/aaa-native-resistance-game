def count(start=0, step=1):
    while True:
        yield start
        start += step

def cycle(it):
    seen = []
    for x in it:
        yield x
        seen.append(x)
    while seen:
        for x in seen:
            yield x

def repeat(x, times=None):
    if times is None:
        while True:
            yield x
    for _ in range(times):
        yield x

class chain:
    def __init__(self, *its):
        self._g = chain._run(its)
    def __iter__(self):
        return self
    def __next__(self):
        return next(self._g)
    @staticmethod
    def _run(its):
        for it in its:
            yield from it
    @classmethod
    def from_iterable(cls, its):
        c = cls()
        c._g = cls._run(its)
        return c

def islice(it, *a):
    s = slice(*a)
    start, stop, step = s.start or 0, s.stop, s.step or 1
    if start < 0 or step < 1 or stop is not None and stop < 0:
        raise ValueError("islice() indices must be None or non-negative, and the step positive")
    if stop is not None and stop <= start:
        for _ in zip(range(start), it):
            pass
        return
    i, want = 0, start
    for x in it:
        if i == want:
            yield x
            want += step
        i += 1
        if stop is not None and i >= stop:
            return

def takewhile(f, it):
    for x in it:
        if not f(x):
            return
        yield x

def dropwhile(f, it):
    it = iter(it)
    for x in it:
        if not f(x):
            yield x
            break
    yield from it

def filterfalse(f, it):
    for x in it:
        if not (f(x) if f is not None else x):
            yield x

def compress(data, selectors):
    return (d for d, s in zip(data, selectors) if s)

def starmap(f, it):
    for a in it:
        yield f(*a)

def accumulate(it, func=None, *, initial=None):
    it = iter(it)
    acc = initial
    if initial is None:
        for acc in it:
            break
        else:
            return
    yield acc
    for x in it:
        acc = acc + x if func is None else func(acc, x)
        yield acc

def pairwise(it):
    it = iter(it)
    a = next(it, None)
    for b in it:
        yield a, b
        a = b

def batched(it, n):
    if n < 1:
        raise ValueError("n must be at least one")
    b = []
    for x in it:
        b.append(x)
        if len(b) == n:
            yield tuple(b)
            b = []
    if b:
        yield tuple(b)

def zip_longest(*its, fillvalue=None):
    its = [iter(i) for i in its]
    end = object()
    live = len(its)
    while live:
        row = []
        for i, it in enumerate(its):
            x = next(it, end) if it is not None else end
            if x is end:
                if it is not None:
                    live -= 1
                    its[i] = None
                x = fillvalue
            row.append(x)
        if live:
            yield tuple(row)

def tee(it, n=2):
    it = iter(it)
    queues = [[] for _ in range(n)]
    def run(q):
        while True:
            if not q:
                try:
                    x = next(it)
                except StopIteration:
                    return
                for p in queues:
                    p.append(x)
            yield q.pop(0)
    return tuple([run(q) for q in queues])

def groupby(it, key=None):
    group, last, some = [], None, False
    for x in it:
        k = x if key is None else key(x)
        if some and k != last:
            yield last, iter(group)
            group = []
        group.append(x)
        last, some = k, True
    if some:
        yield last, iter(group)

def product(*its, repeat=1):
    pools = [tuple(i) for i in its] * repeat
    if not all(pools):
        return
    n = len(pools)
    at = [0] * n
    head = [p[0] for p in pools]
    while True:
        yield tuple(head)
        i = n - 1
        while i >= 0 and at[i] == len(pools[i]) - 1:
            at[i] = 0
            head[i] = pools[i][0]
            i -= 1
        if i < 0:
            return
        at[i] += 1
        head[i] = pools[i][at[i]]

def permutations(it, r=None):
    pool = tuple(it)
    n = len(pool)
    r = n if r is None else r
    if r > n:
        return
    left = list(range(n))
    turns = list(range(n, n - r, -1))
    while True:
        yield tuple([pool[i] for i in left[:r]])
        i = r - 1
        while i >= 0:
            turns[i] -= 1
            if turns[i]:
                j = n - turns[i]
                left[i], left[j] = left[j], left[i]
                break
            left[i:] = left[i + 1:] + left[i:i + 1]
            turns[i] = n - i
            i -= 1
        if i < 0:
            return

def _combine(it, r, again):
    pool = tuple(it)
    n = len(pool)
    if r > n and not (again and n):
        return
    at = [0] * r if again else list(range(r))
    while True:
        yield tuple([pool[i] for i in at])
        i = r - 1
        while i >= 0 and at[i] == (n - 1 if again else i + n - r):
            i -= 1
        if i < 0:
            return
        x = at[i] + 1
        at[i:] = [x] * (r - i) if again else range(x, x + r - i)

def combinations(it, r):
    return _combine(it, r, False)

def combinations_with_replacement(it, r):
    return _combine(it, r, True)
