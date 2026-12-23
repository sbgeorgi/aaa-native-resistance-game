class OrderedDict(dict):
    def move_to_end(self, key, last=True):
        v = self.pop(key)
        if last:
            self[key] = v
            return
        rest = list(self.items())
        self.clear()
        self[key] = v
        self.update(rest)
    def __repr__(self):
        return f"OrderedDict({dict(self)!r})"

class defaultdict(dict):
    def __init__(self, default_factory=None, *a, **k):
        super().__init__(*a, **k)
        self.default_factory = default_factory
    def __missing__(self, key):
        if self.default_factory is None:
            raise KeyError(key)
        v = self[key] = self.default_factory()
        return v
    def copy(self):
        return defaultdict(self.default_factory, self)
    def __repr__(self):
        return f"defaultdict({self.default_factory!r}, {dict(self)!r})"

class Counter(dict):
    def __init__(self, it=None, **k):
        super().__init__()
        self.update(it, **k)
    def __missing__(self, key):
        return 0
    def update(self, it=None, **k):
        if isinstance(it, dict):
            for x, n in it.items():
                self[x] = self.get(x, 0) + n
        elif it is not None:
            for x in it:
                self[x] = self.get(x, 0) + 1
        for x, n in k.items():
            self[x] = self.get(x, 0) + n
    def subtract(self, it):
        for x, n in Counter(it).items():
            self[x] = self.get(x, 0) - n
    def most_common(self, n=None):
        v = sorted(self.items(), key=lambda p: p[1], reverse=True)
        return v if n is None else v[:n]
    def elements(self):
        for x, n in self.items():
            for _ in range(n):
                yield x
    def total(self):
        return sum(self.values())
    def copy(self):
        return Counter(self)
    def _merge(self, other, f):
        r = Counter()
        for x in list(self) + [x for x in other if x not in self]:
            n = f(self[x], other[x])
            if n > 0:
                r[x] = n
        return r
    def __add__(self, o):
        return self._merge(o, lambda a, b: a + b)
    def __sub__(self, o):
        return self._merge(o, lambda a, b: a - b)
    def __and__(self, o):
        return self._merge(o, min)
    def __or__(self, o):
        return self._merge(o, max)
    def __repr__(self):
        return f"Counter({dict(self.most_common())!r})" if self else "Counter()"

class deque:
    # a list with a moving start, so popping on the left is cheap too
    def __init__(self, it=(), maxlen=None):
        self._v, self._i, self.maxlen = [], 0, maxlen
        self.extend(it)
    def append(self, x):
        self._v.append(x)
        if self.maxlen is not None and len(self) > self.maxlen:
            self.popleft()
    def appendleft(self, x):
        if self._i == 0:
            pad = len(self._v) + 8
            self._v[:0] = [None] * pad
            self._i = pad
        self._i -= 1
        self._v[self._i] = x
        if self.maxlen is not None and len(self) > self.maxlen:
            self.pop()
    def extend(self, it):
        for x in it:
            self.append(x)
    def extendleft(self, it):
        for x in it:
            self.appendleft(x)
    def pop(self):
        if not len(self):
            raise IndexError("pop from an empty deque")
        return self._v.pop()
    def popleft(self):
        i = self._i
        if i == len(self._v):
            raise IndexError("pop from an empty deque")
        x = self._v[i]
        self._v[i] = None
        self._i = i = i + 1
        if i > 32 and i * 2 > len(self._v):
            del self._v[:i]
            self._i = 0
        return x
    def clear(self):
        self._v, self._i = [], 0
    def copy(self):
        return deque(self, self.maxlen)
    def insert(self, i, x):
        if self.maxlen is not None and len(self) >= self.maxlen:
            raise IndexError("deque already at its maximum size")
        v = list(self)
        v.insert(i, x)
        self._v, self._i = v, 0
    def rotate(self, n=1):
        v = list(self)
        if v:
            n %= len(v)
            self._v, self._i = v[len(v) - n:] + v[:len(v) - n], 0
    def reverse(self):
        self._v, self._i = list(self)[::-1], 0
    def remove(self, x):
        v = list(self)
        v.remove(x)
        self._v, self._i = v, 0
    def index(self, x):
        return list(self).index(x)
    def count(self, x):
        return list(self).count(x)
    def _at(self, i):
        n = len(self)
        if not -n <= i < n:
            raise IndexError("deque index out of range")
        return self._i + (i + n if i < 0 else i)
    def __len__(self):
        return len(self._v) - self._i
    def __getitem__(self, i):
        return self._v[self._at(i)]
    def __setitem__(self, i, x):
        self._v[self._at(i)] = x
    def __iter__(self):
        return iter(self._v[self._i:])
    def __reversed__(self):
        return reversed(self._v[self._i:])
    def __contains__(self, x):
        return x in self._v[self._i:]
    def __eq__(self, o):
        return isinstance(o, deque) and list(self) == list(o)
    def __repr__(self):
        return f"deque({list(self)!r})" if self.maxlen is None else f"deque({list(self)!r}, maxlen={self.maxlen})"

def namedtuple(typename, field_names, *, defaults=(), rename=False, module=None):
    if isinstance(field_names, str):
        field_names = field_names.replace(",", " ").split()
    fields = tuple(field_names)
    for f in fields:
        if not f.isidentifier() or f.startswith("_") or fields.count(f) > 1:
            raise ValueError(f"field names must be unique identifiers without a leading underscore: {f!r}")
    defaults = dict(zip(fields[len(fields) - len(defaults):], defaults))
    class T(tuple):
        def __new__(cls, *a, **k):
            if len(a) > len(fields):
                raise TypeError(f"{typename}() takes {len(fields)} values ({', '.join(fields)}), got {len(a)}")
            v = list(a)
            for f in fields[len(a):]:
                if f in k:
                    v.append(k.pop(f))
                elif f in defaults:
                    v.append(defaults[f])
                else:
                    raise TypeError(f"{typename}() is missing '{f}'")
            if k:
                raise TypeError(f"{typename}() got an unexpected keyword argument '{next(iter(k))}'; fields are {', '.join(fields)}")
            return tuple.__new__(cls, v)
        def _asdict(self):
            return dict(zip(fields, self))
        def _replace(self, **k):
            return type(self)(**{**self._asdict(), **k})
        @classmethod
        def _make(cls, it):
            return cls(*it)
        def __repr__(self):
            return typename + "(" + ", ".join([f"{f}={x!r}" for f, x in zip(fields, self)]) + ")"
    T.__name__ = typename
    T._fields = fields
    for i, f in enumerate(fields):
        setattr(T, f, property(lambda self, i=i: self[i]))
    return T
