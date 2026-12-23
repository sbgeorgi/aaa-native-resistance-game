class _Any:
    def __init__(self, name):
        self._name = name
    def __getitem__(self, k):
        return self
    def __or__(self, o):
        return self
    __ror__ = __or__
    def __repr__(self):
        return "typing." + self._name

Any, Optional, Union, List, Dict, Tuple, Set, Callable, Iterable, Iterator, Sequence, Mapping, Generator, Literal, Final, ClassVar, Type = [
    _Any(n) for n in "Any Optional Union List Dict Tuple Set Callable Iterable Iterator Sequence Mapping Generator Literal Final ClassVar Type".split()]
TYPE_CHECKING = False

class Protocol:
    pass

def TypeVar(name, *a, **k):
    return _Any(name)

def cast(t, x):
    return x
