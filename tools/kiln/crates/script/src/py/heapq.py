def _up(h, i, top):
    x = h[i]
    while i > top:
        p = (i - 1) >> 1
        if not x < h[p]:
            break
        h[i] = h[p]
        i = p
    h[i] = x

def _down(h, top):
    # sink to the bottom first, then rise, as CPython: equal items leave in the same order
    n, x, i = len(h), h[top], top
    c = 2 * i + 1
    while c < n:
        r = c + 1
        if r < n and not h[c] < h[r]:
            c = r
        h[i] = h[c]
        i = c
        c = 2 * i + 1
    h[i] = x
    _up(h, i, top)

def heappush(heap, item):
    heap.append(item)
    _up(heap, len(heap) - 1, 0)

def heappop(heap):
    last = heap.pop()
    if not heap:
        return last
    top = heap[0]
    heap[0] = last
    _down(heap, 0)
    return top

def heapify(x):
    for i in reversed(range(len(x) // 2)):
        _down(x, i)

def heapreplace(heap, item):
    top = heap[0]
    heap[0] = item
    _down(heap, 0)
    return top

def heappushpop(heap, item):
    if heap and heap[0] < item:
        return heapreplace(heap, item)
    return item

def nsmallest(n, it, key=None):
    return sorted(it, key=key)[:max(n, 0)]

def nlargest(n, it, key=None):
    return sorted(it, key=key, reverse=True)[:max(n, 0)]

def merge(*its, key=None, reverse=False):
    return iter(sorted([x for it in its for x in it], key=key, reverse=reverse))
