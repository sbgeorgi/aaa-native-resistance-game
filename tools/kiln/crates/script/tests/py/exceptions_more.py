class E(Exception):
    def __init__(s, code, msg='m'): super().__init__(msg); s.code = code
class F(E): pass
try: raise F(3)
except E as e: print(e.code, e, e.args, repr(e), isinstance(e, Exception), type(e).__mro__[1].__name__)
try:
    try: 1 / 0
    except ZeroDivisionError as e: raise ValueError('wrapped') from e
except ValueError as e: print(e, repr(e.__cause__))
for x in (ValueError, ValueError(), ValueError('a', 1), KeyError('k'), OSError('o'), IndexError, StopIteration, RuntimeError('r'), NotImplementedError, AssertionError('z'), KeyboardInterrupt, SystemExit(2)):
    try: raise x
    except BaseException as e: print(type(e).__name__, str(e), repr(e), e.args)
def t(f, *a):
    try: return f(*a)
    except (ArithmeticError, LookupError) as e: return type(e).__name__ + '/' + type(e).__mro__[1].__name__
    except Exception as e: return type(e).__name__
print(t(lambda: 1 // 0), t(lambda: 1.0 / 0), t(lambda: 1 % 0), t(lambda: 1.0 % 0), t(lambda: 0 ** -1), t(lambda: [][1]), t(lambda: {}['a']), t(int, 'x'), t(float, 'x'), t(lambda: undefined), t(lambda: None.x), t(lambda: 'a' + 1), t(lambda: 1 + 'a'), t(lambda: [1] < ['a']), t(lambda: sorted([1, 'a'])), t(lambda: open('/no/such')), t(lambda: 'a'.index('b')), t(lambda: int(None)), t(lambda: __import__('nope_x')) if False else '', t(lambda: next(iter([]))), t(chr, -1), t(lambda: int(float('inf'))), t(lambda: int(float('nan'))), t(lambda: [1, 2].remove(3)), t(lambda: 'abc'[5]), t(lambda: (lambda x: x)()), t(lambda: (lambda: 0)(1)), t(lambda: max([])), t(lambda: 5()), t(lambda: len(3)), t(lambda: '{}'.format()), t(lambda: '%d' % 'a'))
try: import nope_x
except ImportError as e: print('IE', type(e).__name__)
try:
    a, b = [1, 2, 3]
except ValueError as e: print('many')
try: a, b, *c = [1]
except ValueError as e: print('few')
try: {}['key']
except KeyError as e: print(e, e.args[0])
