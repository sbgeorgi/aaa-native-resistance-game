_ATOMS = (int, float, str, bool, bytes, tuple, frozenset, range, type(None))

def _clone(x, f):
    y = object.__new__(type(x))
    for k, v in x.__dict__.items():
        object.__setattr__(y, k, f(v))
    return y

def copy(x):
    if hasattr(x, "__copy__"):
        return x.__copy__()
    if type(x) in _ATOMS or callable(x):
        return x
    if hasattr(x, "copy"):
        return x.copy()
    return _clone(x, lambda v: v) if hasattr(x, "__dict__") else x

def deepcopy(x, memo=None):
    memo = {} if memo is None else memo
    key = id(x)
    if key in memo:
        return memo[key][0]
    t = type(x)
    if t is list:
        r = []
        memo[key] = (r, x)
        for v in x:
            r.append(deepcopy(v, memo))
    elif t is dict:
        r = {}
        memo[key] = (r, x)
        for k, v in x.items():
            r[deepcopy(k, memo)] = deepcopy(v, memo)
    elif t is tuple or t is set or t is frozenset:
        r = t([deepcopy(v, memo) for v in x])
    elif t in _ATOMS or callable(x):
        return x
    elif hasattr(x, "__deepcopy__"):
        r = x.__deepcopy__(memo)
    elif hasattr(x, "copy"):
        r = x.copy()
    elif hasattr(x, "__dict__"):
        r = object.__new__(t)
        memo[key] = (r, x)
        for k, v in x.__dict__.items():
            object.__setattr__(r, k, deepcopy(v, memo))
    else:
        return x
    memo[key] = (r, x)
    return r
