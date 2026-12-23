def reduce(f, it, *initial):
    it = iter(it)
    if initial:
        acc = initial[0]
    else:
        for acc in it:
            break
        else:
            raise TypeError("reduce() of empty iterable with no initial value")
    for x in it:
        acc = f(acc, x)
    return acc

class partial:
    def __init__(self, func, /, *args, **keywords):
        self.func, self.args, self.keywords = func, args, keywords
    def __call__(self, /, *a, **k):
        return self.func(*self.args, *a, **{**self.keywords, **k})

def update_wrapper(wrapper, wrapped, *_a, **_k):
    wrapper.__name__ = getattr(wrapped, "__name__", "?")
    wrapper.__doc__ = getattr(wrapped, "__doc__", None)
    wrapper.__wrapped__ = wrapped
    return wrapper

def wraps(wrapped, *_a, **_k):
    return lambda wrapper: update_wrapper(wrapper, wrapped)

def lru_cache(maxsize=128, typed=False):
    if callable(maxsize):
        return lru_cache(128)(maxsize)
    def deco(f):
        memo = {}
        hits = misses = 0
        def cached(*a, **k):
            nonlocal hits, misses
            key = (a, tuple(k.items())) if k else a
            if key in memo:
                hits += 1
                r = memo[key]
                if maxsize is not None:
                    del memo[key]
                    memo[key] = r
                return r
            misses += 1
            r = f(*a, **k)
            if maxsize is not None and len(memo) >= maxsize:
                if not maxsize:
                    return r
                del memo[next(iter(memo))]
            memo[key] = r
            return r
        cached.cache_clear = memo.clear
        cached.cache_info = lambda: (hits, misses, maxsize, len(memo))
        return update_wrapper(cached, f)
    return deco

def cache(f):
    return lru_cache(None)(f)

class cached_property:
    def __init__(self, func):
        self.func = func
    def __set_name__(self, owner, name):
        func, key = self.func, "_cached_" + name
        def get(obj):
            if key not in obj.__dict__:
                setattr(obj, key, func(obj))
            return getattr(obj, key)
        setattr(owner, name, property(get))

def total_ordering(cls):
    has = lambda n: n in cls.__dict__
    if has("__lt__"):
        lt = cls.__lt__
        ops = {"__gt__": lambda a, b: not (lt(a, b) or a == b), "__le__": lambda a, b: lt(a, b) or a == b, "__ge__": lambda a, b: not lt(a, b)}
    elif has("__gt__"):
        gt = cls.__gt__
        ops = {"__lt__": lambda a, b: not (gt(a, b) or a == b), "__ge__": lambda a, b: gt(a, b) or a == b, "__le__": lambda a, b: not gt(a, b)}
    elif has("__le__"):
        le = cls.__le__
        ops = {"__ge__": lambda a, b: not le(a, b) or a == b, "__lt__": lambda a, b: le(a, b) and a != b, "__gt__": lambda a, b: not le(a, b)}
    elif has("__ge__"):
        ge = cls.__ge__
        ops = {"__le__": lambda a, b: not ge(a, b) or a == b, "__gt__": lambda a, b: ge(a, b) and a != b, "__lt__": lambda a, b: not ge(a, b)}
    else:
        raise ValueError("must define at least one ordering operation: < > <= >=")
    for n, f in ops.items():
        if not has(n):
            setattr(cls, n, f)
    return cls

def cmp_to_key(cmp):
    class K:
        def __init__(self, obj):
            self.obj = obj
        def __lt__(self, other):
            return cmp(self.obj, other.obj) < 0
        def __eq__(self, other):
            return cmp(self.obj, other.obj) == 0
    return K
