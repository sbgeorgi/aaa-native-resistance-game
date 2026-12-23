def f(n):
    try:
        print('try', n)
        if n == 0: return 'ret'
        if n == 1: raise ValueError('one')
        if n == 2: raise KeyError('two')
        if n == 3: raise TypeError
        print('end')
    except ValueError as e: print('VE', e, e.args); return 'caught'
    except (KeyError, IndexError) as e: print('KE', e, repr(e), str(e), e.args)
    else: print('else')
    finally: print('fin')
    return 'after'
for i in range(5):
    try: print(f(i))
    except TypeError as e: print('outer', repr(e), str(e) == '')
def g():
    for i in range(3):
        try:
            if i == 1: continue
            if i == 2: break
            print('body', i)
        finally: print('f', i)
    else: print('no')
    try: return 1
    finally: print('before return')
print(g())
def h():
    try: raise ValueError('x')
    finally: return 'swallow'
print(h())
try:
    try: raise ValueError('a')
    except ValueError as e: raise RuntimeError('b') from e
except RuntimeError as e: print(repr(e), repr(e.__cause__))
try:
    try: 1 / 0
    except ZeroDivisionError: {}['k']
except KeyError as e: print(repr(e), e.__cause__)
try:
    try: raise ValueError('re')
    except ValueError: raise
except ValueError as e: print('reraised', e)
class MyErr(Exception):
    def __init__(self, code, msg='m'): super().__init__(msg); self.code = code
class Sub(MyErr): pass
try: raise Sub(5)
except MyErr as e: print(type(e).__name__, e.code, e, e.args, isinstance(e, Exception), issubclass(Sub, MyErr), repr(e))
try: assert 1 == 2, f'msg {1}'
except AssertionError as e: print('AE', e)
try: assert False
except AssertionError as e: print('AE', repr(e))
try: raise ValueError('a', 2)
except ValueError as e: print(e, e.args, repr(e))
try: raise ValueError
except Exception as e: print(repr(e), type(e), e.__class__.__name__)
for x in (LookupError, ArithmeticError, OSError, Exception, BaseException):
    for make in (lambda: {}[1], lambda: 1 / 0, lambda: open('/no/such/file')):
        try:
            try: make()
            except x as e: print(x.__name__, type(e).__name__)
        except Exception as e: print('missed', type(e).__name__)
def gen():
    try: yield 1; yield 2
    except GeneratorExit: print('closed'); raise
    finally: print('gen fin')
q = gen(); next(q); q.close()
def w():
    while True:
        try: return 'r'
        finally:
            break
    return 'broke'
print(w())
try: raise 5
except TypeError as e: print('te')
print(ValueError('x') == ValueError('x'), Exception().args, str(KeyError('k')), str(KeyError()), str(OSError(2, 'nf')), StopIteration(3).value)
def nest():
    try:
        try: raise ValueError(1)
        finally: print('i')
    except ValueError as e: print('o', e)
    finally: print('z')
nest()
try: raise SystemExit(3)
except SystemExit as e: print(e.code)
