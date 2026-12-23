for n in (0, 5, -5, 42, 1234567, -1234567, 2**62):
    print('|'.join(format(n, s) for s in ['', 'd', '5', '<5', '^5', '>5', '05', '+', ' ', ',', '_', 'x', 'X', '#x', 'o', '#o', 'b', '#b', '08b', '#010x', '+,d', '=+8', '*^9d', '>+8', '.2f', 'e', 'g', '%', '012,', '_x', '_b', '-', 'n', '<05', '010_d']))
print(format(97, 'c'), format(True), format(True, 'd'), format(True, '5'), format(False, 's') if False else '', format(None), format([1, 2]), format((1,), ''))
def t(v, s):
    try: print(format(v, s))
    except Exception as e: print(type(e).__name__)
t(1.5, 'd'); t('a', 'd'); t(5, 's'); t(5, '.2d'); t([1], '5'); t('x', '+'); t('x', '=5'); t(5, 'q'); t(None, '5'); t('a', ','); t(5, ',x')
print('%d' % 3.9, '%5s|%-5s|%.2s' % ('a', 'b', 'cde'), '%s %s' % ('a', [1]), '%(a)s-%(b)03d' % {'a': 1, 'b': 2}, '%*d' % (5, 3), '%.*f' % (2, 3.14159), '%r' % 'q', '%a' % 'é', '%5.1f%%' % 99.55)
def p(f, v):
    try: print(f % v)
    except Exception as e: print(type(e).__name__)
p('%d', 'x'); p('%d %d', (1,)); p('%d', (1, 2)); p('%q', 1); p('%', 1); p('%(a)s', {'b': 1}); p('%s', ()); p('%s', (1, 2)); p('%s', [1, 2]); p('%x', 1.5); p('%(a)s', 5)
print('%#x %#o % d %+d %+.1e' % (255, 8, 5, 5, 12345.678))
