import sys
def hanoi(n, a, b, c): return 0 if n == 0 else hanoi(n - 1, a, c, b) + 1 + hanoi(n - 1, c, b, a)
def ack(m, n): return n + 1 if m == 0 else ack(m - 1, 1) if n == 0 else ack(m - 1, ack(m, n - 1))
def perms(l): return [l] if len(l) < 2 else [[x] + p for i, x in enumerate(l) for p in perms(l[:i] + l[i + 1:])]
def qs(l): return l if len(l) < 2 else qs([x for x in l[1:] if x < l[0]]) + [l[0]] + qs([x for x in l[1:] if x >= l[0]])
print(hanoi(10, 0, 1, 2), ack(2, 3), perms([1, 2, 3]), qs([3, 6, 1, 8, 2, 9, 2]))
def depth(n): return 0 if n == 0 else 1 + depth(n - 1)
print(depth(900))
def inf(): return inf()
try: inf()
except RecursionError: print('RecursionError')
def ev(n): return True if n == 0 else od(n - 1)
def od(n): return False if n == 0 else ev(n - 1)
print(ev(100), od(100)); memo = {}
def f(n):
    if n in memo: return memo[n]
    memo[n] = n if n < 2 else f(n - 1) + f(n - 2); return memo[n]
print(f(90)); sieve = [True] * 200
for i in range(2, 15):
    if sieve[i]: sieve[i * i::i] = [False] * len(sieve[i * i::i])
print([i for i in range(2, 200) if sieve[i]]); grid = ['..#', '#..', '...']; seen = set(); q = [(0, 0, 0)]
while q:
    x, y, n = q.pop(0)
    if (x, y) in seen or not (0 <= x < 3 and 0 <= y < 3) or grid[y][x] == '#': continue
    seen.add((x, y))
    if (x, y) == (2, 2): print('dist', n)
    q += [(x + dx, y + dy, n + 1) for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1))]
