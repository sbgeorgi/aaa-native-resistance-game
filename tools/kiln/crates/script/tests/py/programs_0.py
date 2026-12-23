class A:
    __n = 0
    def __init__(self): self.__x = 1; self.__dunder__ = 2; self._y = 3
    def get(self): return self.__x, f'{self.__x}', [self.__x for _ in 'a'], A.__n
    def __hid(self): return 'A'
    def call(self): return self.__hid()
class B(A):
    def __init__(self): super().__init__(); self.__x = 'b'
    def __hid(self): return 'B'
    def getb(self): return self.__x
b = B(); print(b.get(), b.getb(), b.call(), sorted(b.__dict__), hasattr(b, '__x'))
class _U:
    def f(self): self.__q = 1; return self._U__q
print(_U().f())
