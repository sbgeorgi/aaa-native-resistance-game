# Next's basePath does not touch public/ paths written as string literals: prefix them in the built page.
import pathlib, re, sys
out, public, base = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
folders = '|'.join(sorted(re.escape(p.name) for p in public.iterdir() if p.is_dir()))
assert folders, 'no public/ folders found'
assert re.fullmatch(r'/[\w-]+', base), f'base path mangled: {base}'
rx = re.compile(r'''(["'`(])/((?:''' + folders + r''')(?=[/"'`)?])|(?:sun|tideborn)\.svg)''')
total = 0
for f in out.rglob('*'):
    if f.suffix not in ('.js', '.css', '.html', '.json', '.txt') or not f.is_file():
        continue
    s = f.read_text('utf-8')
    late = re.search(r'`/\$\{[^`]*\.(?:glb|webp|jpg|png)`', s)
    assert not late, f'asset path built at run time, cannot be prefixed: {f} {late and late[0]}'
    s, n = rx.subn(lambda m: m[1] + base + '/' + m[2], s)
    if n:
        f.write_text(s, 'utf-8', newline='')
        total += n
print('prefixed', total)
