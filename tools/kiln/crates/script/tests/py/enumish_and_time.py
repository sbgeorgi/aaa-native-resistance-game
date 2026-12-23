import time, sys, typing
from typing import List, Optional, Dict
def f(a: List[int], b: Optional[Dict[str, int]] = None) -> 'List': return a
print(f([1]), isinstance(time.time(), float), time.perf_counter() >= 0, sys.version_info >= (3, 8), typing.Any is not None)
def fake(x: list[int] | None = None, *, y: 'np.ndarray' = 3) -> dict[str, int]: return x, y
print(fake(y=1), fake.__name__, fake.__defaults__ if False else '')
sys.stdout.write('w\n'); print('x', file=sys.stdout); print('e', file=sys.stderr) if False else None
