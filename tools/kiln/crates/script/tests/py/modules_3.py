import os, sys, time, math, operator, heapq, copy
print(os.path.join('a', 'b/', 'd').replace('\\', '/'), os.path.basename('a/b.c'), os.path.dirname('a/b/c'), os.path.splitext('a/b.tar.gz'), os.path.splitext('.bashrc'), os.path.split('a/b/'), os.path.exists('zzz'), os.path.isabs('a'), os.path.normpath('a/../b/./c').replace('\\', '/'), os.environ.get('NOPE_X', 'd'), os.path.basename(__file__) != '')
h = [5, 1, 4]; heapq.heapify(h); heapq.heappush(h, 0); print([heapq.heappop(h) for _ in range(4)], heapq.nsmallest(2, [3, 1, 2]), heapq.nlargest(2, [3, 1, 2], key=lambda v: -v))
print(operator.itemgetter(1)([5, 6]), operator.itemgetter(0, 2)('abc'), operator.attrgetter('real')(5), operator.add(1, 2), operator.mul(2, 3), sorted([(1, 2), (0, 5)], key=operator.itemgetter(1)))
print(sys.version_info >= (3, 8), sys.maxsize, isinstance(sys.argv, list), len(sys.argv), sys.platform, os.sep in '/\\', time.time() >= 0, time.perf_counter() >= 0)
sys.stdout.write('w\n'); print('a', 'b', sep='', end=''); print(); print(1, 2, sep='\n'); print(*[], sep=','); print(None, flush=True)
import collections.abc, typing
from typing import Optional, List, Dict, Any, Callable, Union, Tuple
def f(a: Optional[int] = None, b: List[int] = (), c: 'x' = 1) -> Dict[str, Any]: return {}
x: int = 5; y: Tuple[int, ...]
print(x, f(), '')
