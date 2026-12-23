import json
d = {'a': 1, 'b': [1, 2.5, None, True, 'é"\\\n\x01\u2028😀'], 'c': {}, 'd': [], 3: 'k', 1.5: 1, None: 0, True: 2, 'n': float('nan'), 'i': float('-inf'), 't': (1, 2), 'e': 1e20, 'f': 1e-7}
print(json.dumps(d)); print(json.dumps(d, indent=2)); print(json.dumps(d, indent=0)[:20], json.dumps(d, indent='\t', ensure_ascii=False)); print(json.dumps({'b': 1, 'a': [1, {'z': 1, 'y': 2}]}, sort_keys=True, separators=(',', ':')))
print(json.dumps([[], {}, [[]], [{}]], indent=1), json.dumps('a'), json.dumps(5), json.dumps(None), json.dumps([1, 2], separators=(', ', ': ')), json.dumps({1, 2} if False else [object], default=lambda o: 'D'))
print(json.loads('{"a": [1, 2.0, -3e2, 1E3, true, false, null, "\\u00e9\\n\\ud83d\\ude00"], "b": {"c": {}}, "a2": NaN, "x": -Infinity}'), json.loads(' [1 , 2 ] '), json.loads('"x"'), json.loads('1'), json.loads('{"a": 1, "a": 2}'), json.loads(b'[1]'))
for t in ('', '{', '{"a" 1}', '{a: 1}', "{'a': 1}", '[1 2]', 'nul', '[1]x', 'nope'):
    try: print(json.loads(t))
    except json.JSONDecodeError as e: print(repr(t), e)
for o in ():
    try: json.dumps(o)
    except TypeError as e: print(e)
a = []; a.append(a)
try: json.dumps(a)
except ValueError as e: print('ve')
