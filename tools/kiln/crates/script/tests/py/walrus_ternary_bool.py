if (n := len('abc')) > 2: print(n)
print([y := 1, y ** 2], (a := 1) + a, [t for x in range(4) if (t := x * 2) > 2], t); print(None or 0 or 'x', 1 and [] and 2, not None, not [1], 0 or None, '' and 1, 1 if [] else 2 if () else 3, (1 or 1 / 0), True + True, True == 1, True is True, False * 5, ~True if False else '', bool(None), None is None, None == 0, 1 < 2 < 3 < 3, 1 < 3 > 2, 1 == 1.0 == True, 'a' in 'abc' in ['abc'])
def side(x): print('s', x, end=' '); return x
print(side(1) < side(5) < side(3) < side(9)); print(side(0) and side(1), side(0) or side(2), not side(0)); print(side(1) if side(0) else side(2)); print([side(1), side(2)][side(0)], {side('k'): side('v')}, side(3) - side(1)); f = lambda x, *a, k=1, **kw: (x, a, k, kw); print(f(1), f(1, 2, k=3, z=4)); x = 3; x = x if x > 5 else -x; print(x, x == -3 != 4, 3 & 1 or 2, 5 if 0 else 6 or 7)
b = [1, 2]; b[side(0)] += side(10); print(b)
def dflt(a=side('d')): return a
print(dflt(), dflt(1)); while_ = 3
while (while_ := while_ - 1) >= 0: print(while_, end=' ')
print(); print(1 if 1 else 0, *(1, 2) if 1 else (3,), 2 if False else 3)
