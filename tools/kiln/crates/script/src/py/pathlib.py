import os

class PurePath:
    def __init__(self, *parts):
        self._p = os.path.normpath(os.path.join(*[str(p) for p in parts])) if parts else "."
    def __str__(self):
        return self._p
    __fspath__ = as_posix = __str__
    def __repr__(self):
        return f"Path({self._p!r})"
    def __truediv__(self, o):
        return type(self)(self._p, o)
    def __rtruediv__(self, o):
        return type(self)(o, self._p)
    def __eq__(self, o):
        return isinstance(o, PurePath) and self._p == o._p
    def __lt__(self, o):
        return self._p < o._p
    def __hash__(self):
        return hash(self._p)
    @property
    def name(self):
        return os.path.basename(self._p)
    @property
    def stem(self):
        return os.path.splitext(self.name)[0]
    @property
    def suffix(self):
        return os.path.splitext(self.name)[1]
    @property
    def suffixes(self):
        return [] if self.name.endswith(".") else ["." + x for x in self.name.lstrip(".").split(".")[1:]]
    @property
    def parent(self):
        return type(self)(os.path.dirname(self._p) or ".")
    @property
    def parents(self):
        r, p = [], self
        while p.parent != p:
            p = p.parent
            r.append(p)
        return r
    @property
    def parts(self):
        return tuple((["/"] if self._p.startswith("/") else []) + [x for x in self._p.split("/") if x])
    def joinpath(self, *o):
        return type(self)(self._p, *o)
    def is_absolute(self):
        return os.path.isabs(self._p)
    def with_name(self, n):
        return self.parent / n
    def with_suffix(self, s):
        return self.parent / (self.stem + s)
    def with_stem(self, s):
        return self.parent / (s + self.suffix)
    def relative_to(self, o):
        r = os.path.relpath(self._p, str(o))
        if r.startswith(".."):
            raise ValueError(f"{self._p!r} is not in the subpath of {str(o)!r}")
        return type(self)(r)

class Path(PurePath):
    @classmethod
    def cwd(cls):
        return cls(os.getcwd())
    def exists(self):
        return os.path.exists(self._p)
    def is_file(self):
        return os.path.isfile(self._p)
    def is_dir(self):
        return os.path.isdir(self._p)
    def resolve(self):
        return type(self)(os.path.abspath(self._p))
    absolute = resolve
    def open(self, mode="r", encoding=None):
        return open(self._p, mode, encoding=encoding)
    def read_text(self, encoding=None):
        with open(self._p, encoding=encoding) as f:
            return f.read()
    def read_bytes(self):
        with open(self._p, "rb") as f:
            return f.read()
    def write_text(self, text, encoding=None):
        with open(self._p, "w", encoding=encoding) as f:
            return f.write(text)
    def write_bytes(self, data):
        with open(self._p, "wb") as f:
            return f.write(data)
    def mkdir(self, mode=511, parents=False, exist_ok=False):
        if parents or exist_ok and self.is_dir():
            os.makedirs(self._p, exist_ok=exist_ok)
        else:
            os.mkdir(self._p)
    def unlink(self, missing_ok=False):
        if not missing_ok or self.exists():
            os.remove(self._p)
    def rename(self, o):
        os.rename(self._p, str(o))
        return type(self)(o)
    def iterdir(self):
        return iter([self / n for n in os.listdir(self._p)])
    def glob(self, pattern):
        import re
        head, _, rest = pattern.partition("/")
        if head == "**":
            yield from self.glob(rest or "*")
            for p in self.iterdir():
                if p.is_dir():
                    yield from p.glob(pattern)
            return
        rx = re.compile(re.escape(head).replace("\\*", "[^/]*").replace("\\?", "[^/]"))
        for p in self.iterdir():
            if rx.fullmatch(p.name):
                if not rest:
                    yield p
                elif p.is_dir():
                    yield from p.glob(rest)
    def rglob(self, pattern):
        return self.glob("**/" + pattern)
