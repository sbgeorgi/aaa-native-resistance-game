class _Missing:
    def __repr__(self):
        return "MISSING"
MISSING = _Missing()

class FrozenInstanceError(AttributeError):
    pass

class Field:
    def __init__(self, default, default_factory, init, repr, compare):
        self.name, self.default, self.default_factory, self.init, self.repr, self.compare = None, default, default_factory, init, repr, compare

def field(*, default=MISSING, default_factory=MISSING, init=True, repr=True, compare=True, hash=None, metadata=None, kw_only=False):
    if default is not MISSING and default_factory is not MISSING:
        raise ValueError("cannot specify both default and default_factory")
    return Field(default, default_factory, init, repr, compare)

def dataclass(cls=None, *, init=True, repr=True, eq=True, order=False, frozen=False, slots=False, unsafe_hash=False, kw_only=False):
    def deco(cls):
        fs = {}
        for b in cls.__mro__[::-1]:
            fs.update(b.__dict__.get("__dataclass_fields__", {}))
        for n in cls.__dict__.get("__annotations__", {}):
            d = cls.__dict__.get(n, MISSING)
            f = d if isinstance(d, Field) else Field(d, MISSING, True, True, True)
            if isinstance(f.default, (list, dict, set)):
                raise ValueError(f"mutable default {type(f.default)} for field {n} is not allowed: use default_factory")
            f.name = n
            fs[n] = f
            if f.default is not MISSING:
                setattr(cls, n, f.default)
            elif d is not MISSING:
                delattr(cls, n)
        cls.__dataclass_fields__ = fs
        all_f = list(fs.values())
        names = [f.name for f in all_f if f.init]
        seen = None
        for f in all_f:
            if f.init and (f.default is not MISSING or f.default_factory is not MISSING):
                seen = f.name
            elif f.init and seen:
                raise TypeError(f"non-default argument '{f.name}' follows default argument '{seen}'")
        post = hasattr(cls, "__post_init__")
        shown = [f.name for f in all_f if f.repr]
        compared = [f.name for f in all_f if f.compare]
        key = lambda o: tuple([getattr(o, n) for n in compared])
        store = object.__setattr__ if frozen else setattr

        def __init__(self, *a, **k):
            if len(a) > len(names):
                raise TypeError(f"{cls.__name__}({', '.join(names)}) takes {len(names)} positional arguments but {len(a)} were given")
            for n, x in zip(names, a):
                if n in k:
                    raise TypeError(f"{cls.__name__}() got multiple values for argument '{n}'")
                k[n] = x
            for f in all_f:
                n = f.name
                if f.init and n in k:
                    x = k.pop(n)
                elif f.default_factory is not MISSING:
                    x = f.default_factory()
                elif f.default is not MISSING:
                    x = f.default
                elif f.init:
                    raise TypeError(f"{cls.__name__}({', '.join(names)}) is missing '{n}'")
                else:
                    continue
                store(self, n, x)
            if k:
                raise TypeError(f"{cls.__name__}({', '.join(names)}) got an unexpected keyword argument '{next(iter(k))}'")
            if post:
                self.__post_init__()
        def __repr__(self):
            return type(self).__name__ + "(" + ", ".join([f"{n}={getattr(self, n)!r}" for n in shown]) + ")"
        def __eq__(self, o):
            return key(self) == key(o) if type(o) is type(self) else NotImplemented
        def locked(self, name, value=None):
            raise FrozenInstanceError(f"cannot assign to field '{name}'")
        for want, n, f in ((init, "__init__", __init__), (repr, "__repr__", __repr__), (eq, "__eq__", __eq__)):
            if want and n not in cls.__dict__:
                setattr(cls, n, f)
        if order:
            cls.__lt__ = lambda a, b: key(a) < key(b)
            cls.__le__ = lambda a, b: key(a) <= key(b)
            cls.__gt__ = lambda a, b: key(a) > key(b)
            cls.__ge__ = lambda a, b: key(a) >= key(b)
        if frozen:
            cls.__setattr__ = locked
        if frozen or unsafe_hash:
            cls.__hash__ = lambda self: hash(key(self))
        return cls
    return deco if cls is None else deco(cls)

def is_dataclass(x):
    return hasattr(x, "__dataclass_fields__")

def fields(x):
    if not is_dataclass(x):
        raise TypeError("must be called with a dataclass type or instance")
    return tuple(x.__dataclass_fields__.values())

def _plain(x, pack):
    if is_dataclass(x) and not isinstance(x, type):
        return pack([(f.name, _plain(getattr(x, f.name), pack)) for f in fields(x)])
    if isinstance(x, dict):
        return {k: _plain(v, pack) for k, v in x.items()}
    if type(x) in (list, tuple):
        return type(x)([_plain(v, pack) for v in x])
    return x

def asdict(x):
    fields(x)
    return _plain(x, dict)

def astuple(x):
    fields(x)
    return _plain(x, lambda p: tuple([v for _, v in p]))

def replace(x, /, **k):
    return type(x)(**{**{f.name: getattr(x, f.name) for f in fields(x) if f.init}, **k})
