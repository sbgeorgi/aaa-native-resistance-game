s = {1, 2, 3}; t = {2, 3, 4}
print(sorted(s | t), sorted(s & t), sorted(s - t), sorted(s ^ t), s <= t, {2} < s, s.isdisjoint({9}), s >= {1}, sorted(s.union([7], [8])), sorted(s.intersection([1])), 1 in s, len(s), set(), frozenset(), frozenset([1]), {1}, sorted(s.symmetric_difference(t)))
s.add(9); s.discard(100); s.remove(1); s |= {5}; s -= {2}; s &= {5, 9, 3}; print(sorted(s), s == {3, 5, 9}, sorted({x % 3 for x in range(9)}), {frozenset([1]): 2}[frozenset([1])])
try: s.remove(77)
except KeyError as e: print(e)
print(sorted(set('hello')), sorted(set([1, 2, 2])), set([1]) == {1}, {1, 2} == frozenset([2, 1]), {1, 1.0, True})
print({10, 5, 7}, set(range(5)), {'a'}, set([8, 0]), {33, 1})
