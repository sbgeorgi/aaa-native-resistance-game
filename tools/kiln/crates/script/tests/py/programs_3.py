import json
print(json.dumps([0.1, 1e-7, 1e16, 123456789.123, -0.0, 1e300, 5e-324, 1.0, 100.0]), json.dumps({'k': [1, [2, {'z': []}]]}, indent=4), json.dumps('/</é\x7f'), json.dumps({'a': 1}, separators=(',', ':')), json.dumps([1, 2], indent=2, separators=(',', ': ')), json.dumps({1: 2, True: 3, None: 4, 2.5: 5}))
s = json.dumps({'mesh': {'v': [[0.5, -1.25, 3], [1, 2, 3]], 'name': 'a"b\\'}, 'ok': True}, sort_keys=True); print(s, json.loads(s) == {'mesh': {'v': [[0.5, -1.25, 3], [1, 2, 3]], 'name': 'a"b\\'}, 'ok': True})
print(json.loads('[1E5, 1.5e+3, -0, -0.0, 12345678901234567, 0.1e-2]'), type(json.loads('1.0')), json.loads('"\\/\\b\\f\\t"').encode(), json.loads('\t\n {"a" : [ ] , "b":{ } }'))
print(json.dumps(['a', {'b': None}], default=str), json.dumps(float('inf')), json.dumps({'x': (1, 2), 'y': {'z': 1.50}}, indent=1))
