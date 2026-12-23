class A:
    def __init__(s, **k): s.__dict__.update(k)
a = A(x=1, y=[2]); a.y.append(3); a.__dict__['z'] = 5; print(a.x, a.y, a.z, a.__dict__, vars(a) == {'x': 1, 'y': [2, 3], 'z': 5}); del a.__dict__['x']; print(hasattr(a, 'x'), a.__dict__.pop('z'), vars(a))
a.__dict__ = {'q': 1}; print(a.q, vars(a)); a.w = 2; print(sorted(a.__dict__.items())); a.__dict__.clear(); print(vars(a))
b = A(**vars(A(k=1))); print(b.k, {**b.__dict__}, len(vars(b)))
print(getattr(a, 'nope', None)); setattr(a, 'x y', 1); print(vars(a))
