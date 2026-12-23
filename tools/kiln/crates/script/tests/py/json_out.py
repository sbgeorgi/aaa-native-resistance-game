import json
v = {'a': [1, 2.5, None, True, False, 'x"y\\\n\t\u00e9\u2028\x01\x7f'], 'b': {}, 'c': [], 'd': {'e': [[], {}], 'f': 1e100, 'g': 1e-7, 'h': -0.0, 'i': 1e16}, 'tup': (1, 2), 3: 'int key', 1.5: 'fk', True: 'tk', None: 'nk', '😀': '😀'}
print(json.dumps(v)); print(json.dumps(v, indent=2)); print(json.dumps(v, indent=1, ensure_ascii=False)); print(json.dumps(v, separators=(',', ':'))); print(json.dumps(v, indent='\t', separators=(', ', ' : ')))
print(json.dumps({'b': 1, 'a': 2}, sort_keys=True), json.dumps([]), json.dumps({}, indent=2), json.dumps('é', ensure_ascii=False), json.dumps(5), json.dumps(None), json.dumps([1, [2]], indent=0), json.dumps(float('inf')), json.dumps([float('nan'), -float('inf')]))
print(json.loads('{"a": [1, 2.0, -3e2, true, false, null, "\\u00e9\\n\\ud83d\\ude00\\/"], "b": {"c": {}}}'), json.loads(' [1 , 2 ] '), json.loads('"x"'), json.loads('1E3'), json.loads('-0'), json.loads('-0.0'), json.loads('NaN'), json.loads('[Infinity, -Infinity]'), json.loads(b'[1]'))
for bad in ('', '{', '[1,]', '{"a" 1}', "{'a': 1}", '01', '1 2', '"abc', 'nul', '[1', '{"a":1,}', '"\\x"', '-', '"\n"'):
    try: print(json.loads(bad))
    except json.JSONDecodeError as e: print('JDE', isinstance(e, ValueError))
class O: x = 1
for bad in (O(), {1, 2}, {(1, 2): 3}):
    try: json.dumps(bad)
    except TypeError as e: print('TE')
print(json.dumps({'o': O()}, default=lambda o: {'x': o.x}), json.loads('{"a": 1, "a": 2}'))
l = []; l.append(l)
try: json.dumps(l)
except (ValueError, RecursionError): print('circular')
