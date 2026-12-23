def f(n, memo={}):
    if n in memo: return memo[n]
    r = n if n < 2 else f(n - 1) + f(n - 2)
    memo[n] = r
    return r
print(f(80))
def deep(n): return 0 if n == 0 else 1 + deep(n - 1)
print(deep(900))
try:
    def inf(n): return inf(n + 1)
    inf(0)
except RecursionError as e: print('rec')
def outer(a):
    b = a * 2
    class K:
        c = b
        def m(self): return a + b + self.c
    def inner(x=b, *y, z=a, **w):
        def most(): return x + z + a + b + sum(y) + sum(w.values())
        return most
    return K().m(), inner()(), inner(1, 2, 3, z=4, q=5)()
print(outer(3))
x = 'g'
def u():
    r = []
    for i in range(3):
        def g(i=i): return i
        r.append(g); r.append(lambda: i)
    return [q() for q in r]
print(u())
counter = 0
def inc():
    global counter; counter += 1; return counter
print(inc() + inc() * 10, [inc() for _ in range(2)], counter)
def order(x): print(x, end=' '); return x
order(1) + order(2) * order(3); print(); {order('k'): order('v')}; print(); [order(0), 1][order(1) - 1] = order(5); print(); (lambda a, b: 0)(b=order(1), a=order(2)); print(); order(1) < order(3) < order(2) < order(9); print(); d = {}; d[order('i')] = order('val'); print()
a = [1, 2, 3]; a[0], a[a[0]] = 1, 9; print(a); i = 1; a[i] += order(4) or 0; print(a)
