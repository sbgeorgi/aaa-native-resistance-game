from contextlib import contextmanager, suppress, nullcontext
@contextmanager
def cm(n):
    print('enter', n)
    try: yield n * 2
    except ValueError as e: print('saw', e)
    finally: print('exit', n)
with cm(1) as x: print(x)
with cm(2): raise ValueError('v')
try:
    with cm(3): raise KeyError('k')
except KeyError as e: print('outer', e)
with cm(4) as a, cm(5) as b: print(a, b)
with suppress(ZeroDivisionError, KeyError): 1 / 0
with nullcontext(5) as n: print(n)
def f():
    with cm(6): return 'r'
print(f())
for i in range(2):
    with cm(i): continue
@contextmanager
def noy():
    if False: yield
try:
    with noy(): pass
except RuntimeError as e: print('RE')
