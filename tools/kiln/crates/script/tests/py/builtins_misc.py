print(abs(-2), all([1]), any([0]), bin(5), bool([]), callable(len), chr(65), divmod(7, 3), hex(255), int('7'), isinstance(1, int), isinstance(True, int), isinstance(1.0, (int, float)), issubclass(bool, int), len('abc'), max(1, 2, 3), min('b', 'a'), oct(8), ord('A'), pow(2, 3), repr('a'), round(3.14159, 2), sorted([2, 1]), sum([1, 2]), type(1) is int, type('') == str)
print(isinstance([], list), isinstance((), tuple), isinstance({}, dict), isinstance(None, type(None)), isinstance(len, type(len)), type([]) is list, type(1) == type(2), isinstance('', (str, bytes)), id(1) == id(1), str(3) + 'x', float(3), float('2.5'), int(2.9), list('ab'), tuple([1]), dict(a=1), set([1]), bool('False'), complex(1, 2) if False else '')
print(list(zip(range(3), 'ab')), list(enumerate(['a'], start=5)), list(reversed([1, 2, 3])), list(map(int, '123')), 'x'.join(map(str, [1, 2])), sum(map(len, ['a', 'bb'])), sorted('ba', reverse=True), min([3, 1], key=lambda x: -x), max({'a': 3, 'b': 5}.items(), key=lambda t: t[1]), next(iter([5])), next(iter([]), 'd'))
print(round(1.005, 2), round(2.5), round(-1.5), round(1e16 + 1, 1), round(12345.678, -2), round(0.1 + 0.2, 10), round(7), type(round(2.0)), type(round(2.0, 1)), int(-0.5), 1e3 == 1000, 0.1 + 0.2 == 0.3, 3.0 == 3, 10 ** -2, 2 ** 62)
x = 5; print(eval('x') if False else x, getattr('abc', 'upper')(), hasattr([], 'append'), [].__len__() if False else 0, print(end=''), vars().get('x') if False else '')
def g():
    a = 1; b = 2
    return a + b
print(g()); print('é', '日本', '😀', len('😀')); print(1.0, 1e100, -0.0, 1e-10, [1.0, 2.50], (0.1,), {'a': 1.10}, sep='|')
print(*sorted({'b': 2, 'a': 1}), 'a' 'b' if 1 else 'c', 5 // 2 * 2.0, 7 / 7, 2 ** 0.5 * 2 ** 0.5, 1 / 3)
