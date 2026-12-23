print(); print('a', 'b', sep='', end='!\n'); print(1, None, True, 1.5, 'x', [1, 'x', None], ('a',), (), {'a': (1,)}, {1}, set(), frozenset([1]), range(3), range(1, 5, 2), b'a', ...); print(repr('a\nb'), str('a\nb'), [('a\n', "b'")], repr(1.0), repr(None), str([1.0, 'q']), sep='\n'); print([[]], [()], [{}], {'a': []}, [None], [[[1]]], '', ' ', sep=',')
class A:
    def __str__(s): return 'str'
    def __repr__(s): return 'rep'
class B(A):
    def __repr__(s): return 'Brep'
a = A(); print(a, [a], {a: a}, (a,), f'{a} {a!r} {a!s:>5} {[a]}', str(a), repr(a), '%s %r' % (a, a), '{} {!r}'.format(a, a), B(), [B()])
class P:
    def __init__(s, x): s.x = x
    def __repr__(s): return f'{type(s).__name__}({s.x!r})'
print(P(1), [P('a')], P(P([1]))); print(1e15, 1e16, 1.5e-5, 0.0001, 123456.789, 1e22, 5e-324, 1.7976931348623157e308, float('nan'), -float('inf'), 100.0, 1 / 3, 2 / 3, 1e5, 12345678901234567.0, 0.1 + 0.2); print(slice(1, 2), type(1), int, ValueError, ValueError('a'), [ValueError('a', 2)], print.__name__, len.__name__, A.__name__); print('a', end=''); print('b', end='\n\n'); print(f"{'a' if 1 else 'b'}", f'{1:>{2 + 2}}', f'{{}}', f'{1}{2}', f"{'n' * 2!r:>6}", f'{3.14159:.{2}f}', f'{1 + 1 = }', f'{a = }', f'{{{5}}}', f'{"x":-^5}', f'''{
    1 + 2}''', f'{[i for i in range(2)]}', f'{dict(a=1)["a"]}', f'{(lambda x: x * 2)(4)}')
