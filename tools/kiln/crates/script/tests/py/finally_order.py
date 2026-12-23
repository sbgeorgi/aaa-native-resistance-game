def f(k):
    log = []
    try:
        for i in range(3):
            try:
                log.append(i)
                if k == 0 and i == 1: break
                if k == 1 and i == 1: continue
                if k == 2 and i == 1: raise ValueError
                if k == 3 and i == 1: return log
            except ValueError: log.append('exc'); 
            else: log.append('else')
            finally: log.append('fin')
        else: log.append('forelse')
    finally: log.append('outer')
    return log
for k in range(5): print(k, f(k))
def g():
    x = 1
    try: return x
    finally: x = 2
print(g())
def h():
    for _ in range(2):
        try: return 'a'
        finally: continue
    return 'b'
print(h())
def nested():
    out = []
    try:
        try: raise ValueError('1')
        except ValueError:
            try: raise KeyError('2')
            except KeyError as e: out.append(repr(e))
            raise
    except ValueError as e: out.append(repr(e))
    return out
print(nested())
def gen():
    try: yield 1
    finally: print('g fin')
for v in gen(): print(v)
def ex():
    try: raise ValueError('in try')
    finally: raise KeyError('in finally')
try: ex()
except KeyError as e: print(e)
e = 'keep'
try: raise ValueError('q')
except (ValueError, TypeError) as err: msg = str(err)
print(msg, e)
def reraise():
    try: raise ValueError('orig')
    except Exception as e: err = e
    raise err
try: reraise()
except ValueError as e: print(e)
