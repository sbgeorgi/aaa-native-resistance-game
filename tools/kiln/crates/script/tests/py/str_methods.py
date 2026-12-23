s = '  Hello World  '
print(repr(s.strip()), repr(s.lstrip()), repr(s.rstrip()), 'xxaxx'.strip('x'), 'abcba'.strip('ab'), 'xxa'.lstrip('x'), 'axx'.rstrip('x'))
print('a,b,,c'.split(','), 'a b  c'.split(), ' a b '.split(' '), 'a,b,c'.split(',', 1), 'a,b,c'.rsplit(',', 1), ''.split(), ''.split(','), 'a b c'.split(maxsplit=1), ' a  b c '.split(None, 1), 'a  b c '.rsplit(None, 1), 'aXXb'.split('XX'))
print('a\nb\r\nc\n'.splitlines(), 'a\nb'.splitlines(True), 'a\n\nb'.splitlines(), ''.splitlines(), 'k=v=w'.partition('='), 'k=v=w'.rpartition('='), 'kv'.partition('='), 'kv'.rpartition('='))
print('hello'.find('l'), 'hello'.rfind('l'), 'hello'.find('z'), 'hello'.index('e'), 'hello'.count('l'), 'aaa'.count('aa'), 'hello'.find('l', 3), 'hello'.find('l', -2), 'hello'.find('', 2), 'hello'.count(''), 'hello'.find('h', 1, 3))
print('hello'.replace('l', 'L'), 'hello'.replace('l', 'L', 1), 'abc'.replace('', '-'), 'x'.replace('y', 'z'), 'hello'.startswith('he'), 'hello'.startswith(('x', 'h')), 'hello'.endswith('lo'), 'hello'.startswith('l', 2), 'hello'.endswith(('a', 'lo')))
print('hELLO wORLD'.capitalize(), 'hello world-foo it\'s'.title(), 'Hello'.swapcase(), 'ß'.upper(), 'ÀÉ'.lower(), 'HeLLo'.casefold(), 'ab'.upper())
print('ab'.center(5), 'ab'.center(5, '*'), 'abc'.center(6, '*'), 'ab'.ljust(4, '.'), 'ab'.rjust(4, '.'), '42'.zfill(5), '-42'.zfill(5), '+4'.zfill(4), 'abc'.zfill(2), 'a'.center(4, '*'))
print('123'.isdigit(), ''.isdigit(), '1.2'.isdigit(), 'abc'.isalpha(), 'ab1'.isalnum(), ' \t'.isspace(), 'AB'.isupper(), 'Ab'.isupper(), 'ab1'.islower(), '1'.islower(), 'a_1'.isidentifier(), '1a'.isidentifier())
print('-'.join(['a', 'b']), ''.join([]), ','.join('abc'), 'a\tb'.expandtabs(4), 'prefix_x'.removeprefix('prefix_'), 'x.py'.removesuffix('.py'), 'x.py'.removesuffix('.js'), 'hello'.translate(str.maketrans('el', 'ip')), 'abc'.translate(str.maketrans({'a': None, 'b': 'BB'})), 'abc'.translate(str.maketrans('a', 'x', 'c')))
print('a' in 'abc', '' in 'abc', 'abc' * 2, 'abc' * -1, 'a' 'b', 'abc'[1], [c for c in 'héy'], len('héy'), ord('a'), chr(0x1F600), 'é'.encode(), b'\xc3\xa9'.decode(), 'a'.encode('ascii'), 'é'.encode('utf-8').hex())
print(repr('a\'b'), repr("a'b\"c"), repr('\n\t\\\x00\x7f'), repr('é\u200b'), '\x41\u00e9\101', r'\n', 'a\
b', """q"q""", '''x
y''')
print('b' > 'a', 'a' < 'B', max('hello'), sorted('hello'), ''.join(reversed('abc')), 'abc'.index('c'), str(b'x'), str(12), str(None), str([1, 'a']), str(1.0), ascii('é'), repr(b"it's"), bytes([65, 66]), b'ab'[0], b'a' + b'b', list(b'ab'))
def t(f):
    try: print(f())
    except Exception as x: print(type(x).__name__)
t(lambda: 'a'.index('z')); t(lambda: ','.join([1])); t(lambda: 'a'.split('')); t(lambda: 'é'.encode('ascii')); t(lambda: ord('ab')); t(lambda: chr(-1)); t(lambda: 'a'.nope()); t(lambda: b'\xff'.decode()); print(b'\xff'.decode('utf-8', 'replace') == '\ufffd', 'é'.encode('ascii', 'ignore'))
