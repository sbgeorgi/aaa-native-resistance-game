a = [1,
     2, # comment
     3,
]; b = (1 +
  2); c = {'a': 1, 'b': 2,}; d = 1 + \
  2
print(a, b, c, d, 0b1010, 0o777, 0xDEAD_beef, 1_000, 1e-3, 1E5, .5e1, 10., 0, 00, 1if 1else 2)
print('a' "b" '''c''', "it's", 'say "hi"', '\\', r'\d', '\'', "\"", '\x41', '\u0041', '\101', '\0' == chr(0), 'a\
b', '\q' == '\\q' if False else '', len('\n'), """a
b""", b'\x01a', rb'\x', '\a\b\f\v' == '\x07\x08\x0c\x0b', u'u', F'{1}', R'\n')
if True:
	t = 'tab'
	print(t)
x = 5; y = -x ** 2; print(y, -2 ** -1, 2 ** 3 ** 2, not 1 == 2, 1 - -1, 1 - - - 1, ~-3, -7 // 2, -7 % 3, 7 % -3, 2 * 3 % 4, 1 + 2 << 1, 5 & 3 == 3, 1 | 2 ^ 3, 'a' < 'b' == True, 1 < 2 and 2 < 3 or 0, (1), (1,), 3 .real)
def f(): """doc"""; return ...
print(f.__doc__, f(), Ellipsis is ..., __name__, type(None).__name__, type(1.0), type(f).__name__, type(print).__name__, int, [int, str]); a: int = 5; b: 'str'; print(a)
print(f(
)); lst = [i
 for i in range(2)
 if i]; print(lst); assert (1, 'x'); assert True, 'no'
def α(ñ): return ñ * 2
print(α(2)); print(1,2,sep="") ; print("a;b") # trailing
