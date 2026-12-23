s = {3, 1, 2}
print(sorted(s), len(s), 2 in s, s == {1, 2, 3}, set(), frozenset(), frozenset([1]), {1}, {'a'}, {(1, 2)}, set('a'), type(s).__name__)
s.add(4); s.discard(9); s.discard(1); s.remove(2); print(sorted(s))
try: s.remove(99)
except KeyError as e: print('KeyError', e, e.args)
a, b = {1, 2, 3, 4}, {3, 4, 5}
print(sorted(a | b), sorted(a & b), sorted(a - b), sorted(a ^ b), a.issubset({1, 2, 3, 4, 5}), a.issuperset([1]), a.isdisjoint([9]), sorted(a.union([7], [8])), sorted(a.difference([1], [2])), sorted(a.intersection([1, 2, 9], [2])), sorted(a.symmetric_difference([1, 77])))
c = a; c |= {10}; print(sorted(a), c is a); c &= {1, 10}; print(sorted(a)); c -= {1}; print(a); c ^= {10, 11}; print(a, a is c); c.update([1, 2], [3]); print(sorted(a)); a.clear(); print(c)
f = frozenset([1, 2]); g = f; f |= {3}; print(sorted(f), sorted(g), hash(frozenset([1, 2])) == hash(frozenset([2, 1])), {frozenset([1, 2]): 1}[frozenset([2, 1])], type(f).__name__, type(f | {1}).__name__, type({1} | f).__name__)
print(sorted({x % 3 for x in range(10)}), sorted(set([1, 1.0, True, 2])), sorted(set('hello')), min({3, 1}), sum({1, 2, 3}), len({1, 1, 1}))
p = {5}; print(p.pop(), p); x, = {7}; print(x)
def t(f):
    try: print(f())
    except Exception as x: print(type(x).__name__)
t(lambda: set().pop()); t(lambda: {[1]}); t(lambda: {1} | [2]); t(lambda: {1}[0]); t(lambda: {1} + {2}); t(lambda: set(5)); t(lambda: hash({1})); t(lambda: hash([1]))
print({0, 1, 2, 3}, set(range(5)), {i for i in range(8)}, list({1, 2, 3}))
