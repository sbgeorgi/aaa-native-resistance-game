"""Blender is not there: whatever a script asks of it answers with itself, so material graphs build nothing."""


class Anything:
    def __getattr__(self, name): return self
    def __call__(self, *a, **k): return self
    def __getitem__(self, i): return self
    def __setitem__(self, i, v): pass
    def __iter__(self): return iter(())


class types:
    NodeSocket = Anything


data = context = ops = Anything()
