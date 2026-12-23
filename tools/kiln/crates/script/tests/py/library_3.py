import copy
class N:
    def __init__(s, v): s.v = v; s.kids = []
    def __repr__(s): return f'N({s.v}, {s.kids})'
n = N([1]); n.kids.append(N(2)); a = copy.copy(n); b = copy.deepcopy(n); n.v.append(9); n.kids[0].v = 7; print(n, a, b, copy.deepcopy({'a': [1, (2, [3])], 's': {1}}), copy.copy({'a': 1}))
import heapq
h = []; [heapq.heappush(h, (v % 7, v)) for v in range(20, 0, -3)]; print(h, [heapq.heappop(h) for _ in range(len(h))]); h = [5, 3, 8, 1, 9, 2]; heapq.heapify(h); print(h, heapq.heappushpop(h, 0), heapq.heapreplace(h, 10), h, heapq.nsmallest(3, h), heapq.nlargest(9, h), list(heapq.merge([1, 4], [2, 3])))
import operator as op
print(op.itemgetter('a')({'a': 1}), op.attrgetter('v')(N(3)), op.methodcaller('upper')('a'), op.sub(5, 2), op.truediv(1, 2), op.neg(3), op.eq(1, 1), op.lt(1, 2), op.not_(0), op.floordiv(7, 2), op.mod(7, 4), op.pow(2, 3), op.and_(6, 3), op.getitem([1, 2], 1), op.contains([1], 1))
