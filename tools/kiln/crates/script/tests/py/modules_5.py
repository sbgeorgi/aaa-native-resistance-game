match_ = 5; print(match_)
match = 3; print(match)
type = 5; print(type)
_ = 3; print(_)
print(1 if 0 else 2 if 0 else 3, (lambda *a, **k: (a, k))(1, z=2), [*range(3)], {*[1]}, not 1 == 2, 1 or 1 / 0, 0 and 1 / 0, '' or 'd', 1 and 2)
if 1:
    pass; print('a'); print('b')
x = 5 if True else \
    6
print(x); y = (1 +
  2); print(y)
def f(): ...
print(f(), ...); global zz; zz = 1; print(zz)
print("a" if 1 else "b", end=""); print(""" "q" """)
del x
try: x
except NameError as e: print('ne')
print(__name__)
class A: "doc"; a: int = 1
print(A.__doc__, A.__annotations__ if False else '', A.a)
for x in []: pass
else: print('e')
for x in range(5):
    if x == 3: break
print(x)
x = [1, 2, 3]
for i in x:
    if i < 5: x.append(i + 3)
print(x)
while x: x.pop()
print(x); a = 1; a += 2; a **= 3; a //= 2; a %= 5; a <<= 3; a |= 1; a ^= 2; a >>= 1; a -= 1; a *= 1.5; a /= 2; print(a)
