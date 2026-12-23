for s in ('1', ' 12 ', '+5', '-7', '1_000', '0x10', '1__0', '_1', '1_', '', ' ', '1.0', '0b1', '00', '1e3', 'abc', '- 1', '9223372036854775807'):
    try: print(repr(s), int(s), end='; ')
    except ValueError: print(repr(s), 'VE', end='; ')
print()
for s in ('1', ' 1.5 ', '.5', '5.', '1e5', '1E-5', '+1.5', 'inf', '-Infinity', 'nan', 'NaN', '1_0.5', '1e', '.', '', '1.5.2', '0x1p3', '1e400', '1e-400', 'infin', '1 2', '0.1e1_0', '123456789012345678901234567890', '4.9e-324', '1.7976931348623157e308'):
    try: print(repr(s), float(s), end='; ')
    except ValueError: print(repr(s), 'VE', end='; ')
print()
for s, b in (('ff', 16), ('0xff', 16), ('0xFF', 0), ('101', 2), ('0b101', 0), ('z', 36), ('8', 8), ('0o17', 0), ('12', 3), ('-ff', 16), ('1', 1), ('1', 37), ('010', 0), ('10', 10)):
    try: print(s, b, int(s, b), end='; ')
    except ValueError: print(s, b, 'VE', end='; ')
print(); print(int(3.99), int(-3.99), int(True), int('5') + float('5'), float(True), float(10 ** 15), int(1e15), int(1e18), float('1' * 20), bool(0.0), bool('0'), bool(-1), int(b'12') if False else '', str(float('1e16')), float(' \n1\t'), (1.5).is_integer(), (2.0).is_integer(), (0.1).as_integer_ratio() == (3602879701896397, 36028797018963968), (255).bit_length(), (5).conjugate() if False else '', float.fromhex('0x1.8p1') if False else '')
