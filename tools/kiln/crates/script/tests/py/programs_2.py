def f():
    try:
        for i in range(3):
            try: yield i
            finally: print('f', i)
    except GeneratorExit: print('ge'); raise
    finally: print('end')
g = f(); next(g); next(g); g.close()
def h():
    r = []
    for i in range(4):
        try:
            if i % 2: raise ValueError(i)
            r.append(i)
        except ValueError as e:
            r.append(-e.args[0]); continue
        finally: r.append('f')
        r.append('n')
    return r
print(h())
def nest():
    try:
        try: 1 / 0
        except ZeroDivisionError: raise KeyError('k') from None
        finally: print('i')
    except KeyError as e: return repr(e), e.__cause__
    finally: print('o')
print(nest())
def lp():
    while True:
        try:
            try: return 'x'
            finally: break
        finally: print('p')
    return 'y'
print(lp())
class R:
    def __enter__(s): return s
    def __exit__(s, *a): raise RuntimeError('exit')
try:
    with R(): raise ValueError('body')
except Exception as e: print(repr(e))
try: [].x
except (KeyError, AttributeError) as e: print('attr')
def co():
    t = 0
    while True:
        v = yield t
        if v is None: return t
        t += v
c = co(); next(c); c.send(3); print(c.send(4))
try: c.send(None)
except StopIteration as e: print(e.value)
try: next(c)
except StopIteration as e: print(e.value)
def d():
    x = yield from co(); print('sub', x)
c = d(); next(c); c.send(5); print(next(c, 'end'))
try: (lambda: (yield))().send(1)
except TypeError as e: print(e)
def ex():
    try: yield 1
    except KeyError: yield 'k'
c = ex(); next(c); print(c.throw(KeyError)); print(list(c))
c = ex(); next(c)
try: c.throw(ValueError('v'))
except ValueError as e: print('v', list(c))
print([*(i for i in range(3) if (lambda j: j)(i))], sum(1 for _ in range(5)), [a for a, in [(1,), (2,)]], {a: b for a in 'ab' for b in range(2)}, [[i, j] for i in range(2) for j in range(i, 2)], [i for i in range(10) if i % 2 if i % 3])
