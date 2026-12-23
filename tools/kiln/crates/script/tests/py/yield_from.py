def inner():
    got = []
    while True:
        try:
            x = yield len(got)
            if x is None: return got
            got.append(x)
        except ValueError as e: got.append('E' + str(e))
        finally: got.append('f') if len(got) > 3 else 0
def mid(): r = yield from inner(); print('mid', r); return r + ['m']
def top():
    r = yield from mid(); print('top', r)
    try: yield from inner()
    except KeyError as e: print('key', e); yield 'k'
    r = yield from [7, 8]; print(r); yield from ()
g = top(); print(next(g), g.send('a'), g.throw(ValueError('v')), g.send('b'), g.send(None), g.throw(KeyError('q')), list(g))
def res():
    try: yield 1; yield 2
    finally: print('released')
def wrap(): yield from res()
w = wrap(); print(next(w)); w.close(); print(list(w))
def nest(n):
    if n: yield from nest(n - 1)
    yield n
print(list(nest(60))[-3:])
def swallow():
    try: yield from res()
    except RuntimeError as e: yield str(e)
s = swallow(); next(s); print(s.throw(RuntimeError('boom')), list(s))
