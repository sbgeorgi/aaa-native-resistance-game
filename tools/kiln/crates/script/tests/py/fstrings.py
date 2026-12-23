name, w, v = 'bob', 10, 3.14159
print(f'{name!r:>{w}}|{name:^{w}}|{v:{w}.{2}f}|{v:.{w - 7}f}', f'{name=}', f'{v = :.2f}', f'{ name = }', f'{w=!s}')
print(f'{{}} {{{name}}} {name}}}', f'{"nested " + f"{w}"}', f'{name["b":] if False else name[0]}', f'{ {"a": 1}["a"] }', f'{[x * 2 for x in range(3)]}')
print(f'''multi
{name}
line''', f"{'a' 'b'}", f'{1,}', f'{1, 2}', f'{(lambda x: x + 1)(2)}', f'{w if w > 5 else 0:>4}', f'{w!s:>4}', f'{"q":*<5}', rf'\n{w}', fr'\d{w}', 'a' f'{w}' 'b{}' f'c')
print(f'{name + "x"!r}', f'{w:#x}', f'{w:,}', f'{1234567.891:,.1f}', f'{0.256:.1%}', f'{True}', f'{None}', f'{True:d}', f'{w:>5}{w:<5}|', f'{"é":>3}', f'{name:.2}', f'{name:>5.2}|')
print(f'{"\n".join(["a", "b"])}', f'{'same quotes'}', f'{w:{"0"}{"5"}d}', f'{w != 3}', f'{w == 10}', f'{w >= 3}', f'{(y := 5)} {y}')
class P:
    def __format__(self, s): return f'P<{s}>'
    def __str__(self): return 'Pstr'
    def __repr__(self): return 'Prepr'
print(f'{P()} {P():abc} {P()!r} {P()!s:>6} {P():{w}}', format(P(), 'z'), '{:q} {!r}'.format(P(), P()), str(P()), [P()])
class Q:
    def __repr__(self): return 'Qrepr'
print(f'{Q()}', str(Q()), '%s' % Q(), f'{Q()!s:>7}')
print('{} {}'.format(1, 2), '{1} {0}'.format('a', 'b'), '{a} {b:.2f}'.format(a=1, b=2), '{0[1]} {0[0]}'.format([1, 2]), '{0[k]}'.format({'k': 'v'}), '{:>{w}}'.format('x', w=5), '{{}}'.format(), '{0.real}'.format(5), '{!r:>5}'.format('a'))
def t(f):
    try: print(f())
    except Exception as x: print(type(x).__name__)
t(lambda: '{} {}'.format(1)); t(lambda: '{a}'.format()); t(lambda: '{'.format()); t(lambda: '}'.format()); t(lambda: '{0} {}'.format(1, 2))
print(f'{w:{w}}', f'{"a":{"*"}^{w}}', f"{'it''s'}", f'{v:n}', f'{-w:05d}', f'{w:5}|{name:5}|{v:5}')
