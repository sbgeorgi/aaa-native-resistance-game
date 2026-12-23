import copy, heapq, operator
a = [1, [2, 3], {'k': [4]}]; b = copy.copy(a); c = copy.deepcopy(a); a[1].append(9); a[2]['k'].append(5); print(b, c, b[1] is a[1])
class N:
    def __init__(s): s.v = [1]; s.me = s
n = N(); m = copy.deepcopy(n); m.v.append(2); print(n.v, m.v, m.me is m); k = copy.copy(n); print(k.v is n.v)
h = []; [heapq.heappush(h, x) for x in [5, 1, 4, 2]]; print(h, heapq.heappop(h), h, heapq.nsmallest(2, [3, 1, 2]), heapq.nlargest(2, [3, 1, 2]), heapq.nsmallest(1, ['aa', 'b'], key=len)); l = [9, 3, 7, 1]; heapq.heapify(l); print(l, heapq.heappushpop(l, 0), heapq.heapreplace(l, 8), l)
h = []; heapq.heappush(h, (2, 'b')); heapq.heappush(h, (1, 'z')); print(heapq.heappop(h))
print(operator.add(1, 2), operator.mul(3, 4), operator.itemgetter(1)([5, 6]), operator.attrgetter('v')(n), operator.neg(3), operator.lt(1, 2), operator.or_(1, 2), operator.xor(3, 1), operator.truediv(1, 2), operator.contains([1], 1), operator.getitem([7], 0), operator.methodcaller('upper')('a'))
