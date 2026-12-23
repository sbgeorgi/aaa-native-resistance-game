import json
d = {'name': 'box', 'pos': [1, 2.5, -0.0], 'on': True, 'none': None, 'n': {'e': [], 'd': {}}, 'u': 'é😀\n"\\/\x01', 'big': 1e100, 'i': -5}
print(json.dumps(d)); print(json.dumps(d, indent=2)); print(json.dumps(d, indent=None, separators=(',', ':'), sort_keys=True, ensure_ascii=False)); print(json.dumps([1, [2, [3]]], indent=1), json.dumps((1, 2)), json.dumps('a'), json.dumps({1: 2, None: 3, True: 4, 1.5: 5}), json.dumps([], indent=2), json.dumps(float('inf')), json.dumps({'a': [1]}, indent='\t'))
print(json.loads(json.dumps(d)) == d, json.loads(' [1, 2.0, "a\\u00e9\\n\\ud83d\\ude00", true, null, 1e3, -0, -0.0] '), json.loads('{"a": {"b": []}, "a": 1}'), type(json.loads('1')), type(json.loads('1.0')))
for s in ('', '[1,]', '{a: 1}', "{'a': 1}", '[1 2]', '01', '1.', 'nul', '"a', '{"a"}', '[1] x', '+1', '.5', '"\\x"', '{"a":1,}'):
    try: print(json.loads(s))
    except json.JSONDecodeError as e: print('JE', isinstance(e, ValueError), end=' ')
print(); print(json.dumps({'k': {1, 2}}, default=lambda o: sorted(o)), json.dumps([0.1, 1 / 3, 1e-7, 1e16, 123456789.123]), json.dumps({'z': 1, 'a': 2}, sort_keys=True))
