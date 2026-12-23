def a(x): print('ev', x); return x
print(a(1) < a(2) < a(3)); print(a(3) < a(2) < a(1)); print(1 < 3 > 2 != 5 == 5)
print(1 == 1.0 == True, 1 in [1] == True, (1 in [1]) == True, not 1 == 2, 1 < 2 in [2], 3 is not None is not True)
print([1, 2] < [1, 2, 3], [1, 3] > [1, 2, 9], (1, 'a') < (1, 'b'), [] < [0], (1, 2) == (1.0, 2.0), 'abc' < 'abd', 'Z' < 'a', '' < 'a', 'é' > 'z')
nan = float('nan')
print(nan == nan, nan != nan, nan < 1, max(1, nan), max(nan, 1), min(nan, 1), sorted([3, 1, 2]))
print({1: 2, 3: 4} == {3: 4, 1: 2}, {1, 2} == {2, 1}, {1} < {1, 2}, {1, 2} <= {1, 2}, {1, 3} < {1, 2}, frozenset([1]) == {1}, [1] == (1,), None == 0, '1' == 1)
def t(f):
    try: print(f())
    except Exception as x: print(type(x).__name__)
t(lambda: 1 < 'a'); t(lambda: [1] < (1,)); t(lambda: None < 1); t(lambda: {} < {}); t(lambda: sorted([1, 'a'])); t(lambda: [1, 'a'] < [1, 2]); t(lambda: 1 + 'a'); t(lambda: 'a' + 1); t(lambda: [1] + (1,)); t(lambda: 'a' * 'b'); t(lambda: -'a'); t(lambda: 3 in 5); t(lambda: 1 in 'abc'); t(lambda: None + 1); t(lambda: len(5)); t(lambda: 5()); t(lambda: 5[0]); t(lambda: {}[1]); t(lambda: {}['k']); t(lambda: [][0]); t(lambda: ()[1]); t(lambda: ''[0]); t(lambda: {[]: 1}); t(lambda: (5).x); t(lambda: None.foo); t(lambda: iter(5)); t(lambda: next(iter([])))
print(0 or 'x', 1 and 'y', 0 and 1 / 0, 1 or 1 / 0, '' or [] or None, not [], not 0 and 1, (1, 2) and [])
print(True if [] else False, 1 if 0 else 2 if 0 else 3)
