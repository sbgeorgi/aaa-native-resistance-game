"""Pack the curated temple library into public/depths (SPEC contract 7).

  python -I tools/pack-depths.py [asset-manifest.json]

Surfaces: <id>-{c,n,m}.webp at 1024 and -512, m = R AO, G roughness, B height; normals OpenGL (+Y up).
Source bytes are only read and decoded, never executed.
"""
import json, shutil, site, sys
from pathlib import Path

sys.path.append(site.getusersitepackages())  # -I hides user site, where Pillow and numpy live
import numpy as np
from PIL import Image

T = Path(__file__).resolve().parent.parent
OUT = T / 'public' / 'depths'
MANIFEST = Path(sys.argv[1]) if len(sys.argv) > 1 else T / '.scratch' / 'world' / 'reports' / 'asset-manifest.json'
BUDGET = 32e6
N = 1024
Q = {'c': (78, 80), 'n': (88, 86), 'm': (76, 76), 'e': (80, 80)}  # (1024, 512)


def load(path, mode='RGB'):
    im = Image.open(path).convert(mode)
    return im if im.size == (N, N) else im.resize((N, N), Image.LANCZOS)


def arr(im):
    return np.asarray(im, np.float32) / 255


def img(a):
    return Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + .5))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, r, passes=2):
    """Wrapped box blur, so results keep tiling."""
    for _ in range(passes):
        for axis in (0, 1):
            pad = [(r + 1, r) if i == axis else (0, 0) for i in range(2)]
            s = np.cumsum(np.pad(a, pad, 'wrap'), axis, np.float64)
            a = ((np.take(s, range(2 * r + 1, 2 * r + 1 + N), axis) - np.take(s, range(N), axis)) / (2 * r + 1)).astype(np.float32)
    return a


def sobel(h):
    """(gx, gy) with x to the right and y DOWN the image."""
    v = lambda dx, dy: np.roll(h, (-dy, -dx), (0, 1))
    gx = v(1, -1) + 2 * v(1, 0) + v(1, 1) - v(-1, -1) - 2 * v(-1, 0) - v(-1, 1)
    gy = v(-1, 1) + 2 * v(0, 1) + v(1, 1) - v(-1, -1) - 2 * v(0, -1) - v(1, -1)
    return gx, gy


def normal_from(h, strength):
    gx, gy = sobel(h)
    n = np.dstack([-gx * strength, gy * strength, np.ones_like(h)])  # +gy: green up (OpenGL)
    return n / np.linalg.norm(n, axis=2, keepdims=True) * .5 + .5


def height_from_normal(n):
    """Periodic Frankot-Chellappa integration of an OpenGL normal map, stretched to 0..1."""
    v = n * 2 - 1
    z = np.maximum(v[..., 2], .2)
    p, q = -v[..., 0] / z, v[..., 1] / z  # dh/dx, dh/dy(down)
    u = 2j * np.pi * np.fft.fftfreq(N)[None, :]
    w = 2j * np.pi * np.fft.fftfreq(N)[:, None]
    den = np.abs(u) ** 2 + np.abs(w) ** 2
    den[0, 0] = 1
    h = np.real(np.fft.ifft2((np.conj(u) * np.fft.fft2(p) + np.conj(w) * np.fft.fft2(q)) / den)).astype(np.float32)
    h -= blur(h, 96)  # integration drifts at low frequency
    lo, hi = np.percentile(h, (.5, 99.5))
    return np.clip((h - lo) / (hi - lo), 0, 1)


def green_corr(n, h):
    """Correlation of the normal's x, y with the slope of the height map: both positive for OpenGL."""
    h = blur(h, 2)
    dx = np.roll(h, 1, 1) - np.roll(h, -1, 1)
    dy = np.roll(h, -1, 0) - np.roll(h, 1, 0)  # below minus above
    c = lambda a, b: float(np.corrcoef(a.ravel(), b.ravel())[0, 1])
    return c(n[..., 0], dx), c(n[..., 1], dy)


def seam(a):
    """Step across the wrap edge relative to a typical step inside (1 = tiles cleanly)."""
    g = a.mean(2)
    return tuple(float(np.abs(g.take(0, i) - g.take(-1, i)).mean() / max(1e-4, np.abs(np.diff(g, axis=i)).mean())) for i in (1, 0))


def bake(src, rough, contrast, bump, metal=0, flecks=False):
    """Albedo-only photo -> seamless de-lit albedo, normal, arm (port of the run's bake-depth-pbr)."""
    rgb = arr(load(src))
    for axis in (1, 0):  # cross blend with the half-offset picture hides the edge
        u = np.arange(N) / N
        w = smooth(0, .42, np.minimum(u, 1 - u) * 2).astype(np.float32)
        w = w[None, :, None] if axis == 1 else w[:, None, None]
        rgb = rgb * w + np.roll(rgb, N // 2, axis) * (1 - w)
    weights = np.float32([.299, .587, .114])
    low = blur(rgb @ weights, 96)
    k = np.clip((low.mean() / np.maximum(.04, low)) ** .7, .6, 1.6)
    lum = np.clip((rgb @ weights) * k, 0, 1)
    rgb = np.clip(rgb * k[..., None], 0, 1)
    height = blur(lum, 1, 1) * .45 + blur(lum, 4) * .35 + blur(lum, 14) * .2
    ao = np.clip(1 - np.maximum(0, blur(height, 10) - height) * 5.5, 0, 1) * np.clip(.55 + lum * 1.1, 0, 1)
    ro = np.clip(rough - (lum - low.mean()) * contrast + (1 - ao) * .25, .08, 1)
    if flecks:
        f = smooth(1.2, 1.9, (rgb[..., 0] + rgb[..., 1]) / np.maximum(.06, 2 * rgb[..., 2])) * smooth(.25, .5, lum)
        ro = np.clip(ro - f * .2, .08, 1)
    lo, hi = np.percentile(height, (.5, 99.5))
    h = np.clip((height - lo) / (hi - lo), 0, 1)
    return rgb, normal_from(height, bump), np.dstack([ao, ro, h])


def surface(a):
    """-> albedo, normal, arm, emissive|None, report line"""
    s, sid, note = a['src'], a['id'], []
    e = None
    if sid in ('star-slate', 'salt-crust'):
        args = dict(rough=.34, contrast=.45, bump=2.0, flecks=True) if sid == 'star-slate' else dict(rough=.42, contrast=.5, bump=2.8)
        c, n, m = bake(s['c'], **args)
        note.append('baked')
        if sid == 'star-slate':  # the gold veins alone glow
            gold = smooth(.02, .2, c[..., 0] - c[..., 2])  # warm on night blue
            e = c * gold[..., None]
    else:
        c = arr(load(s['c']))
        if 'orm' in s:  # AO/rough/metal -> AO/rough/height
            n, orm = arr(load(s['n'])), arr(load(s['orm']))
            m = np.dstack([orm[..., 0], orm[..., 1], height_from_normal(n)])
            note.append(f'height from normal, mean metal {orm[..., 2].mean():.2f}')
            if 'glow' in s:
                e = arr(load(s['glow']))  # already orange on black
        else:
            m = arr(load(s['arm']))
            if 'n' in s:
                n = arr(load(s['n']))
            else:
                n = normal_from(blur(m[..., 2], 1, 1), 2.6)
                note.append('normal from height')
    cx, cy = green_corr(n, m[..., 2])
    if cy < -.1:
        n = n.copy()
        n[..., 1] = 1 - n[..., 1]
        note.append('GREEN FLIPPED')
        cy = -cy
    sx, sy = seam(c)
    note.append(f'green x{cx:+.2f} y{cy:+.2f} seam {sx:.1f}/{sy:.1f}')
    return c, n, m, e, f'{sid:22} ' + ', '.join(note)


def save(a, sid, key):
    big = img(a)
    small = big.reduce(2)
    if key == 'n':  # averaging shortens normals
        v = arr(small) * 2 - 1
        small = img(v / np.linalg.norm(v, axis=2, keepdims=True) * .5 + .5)
    for im, tail, q in ((big, '', Q[key][0]), (small, '-512', Q[key][1])):
        im.save(OUT / 'tex' / f'{sid}-{key}{tail}.webp', quality=q, method=6)


def main():
    items = json.loads(MANIFEST.read_text(encoding='utf-8'))
    for d in ('tex', 'props', 'art'):
        (OUT / d).mkdir(parents=True, exist_ok=True)
    for a in items:
        sid = a['id']
        if a['kind'] == 'surface':
            c, n, m, e, line = surface(a)
            for a_, key in ((c, 'c'), (n, 'n'), (m, 'm'), (e, 'e')):
                if a_ is not None:
                    save(a_, sid, key)
            print(line)
        elif a['kind'] == 'prop':
            shutil.copyfile(a['src'], OUT / 'props' / f'{sid}.glb')
        else:
            im = Image.open(a['src']).convert('RGB')
            mural = sid.startswith('mural')
            if mural:  # the bottom strip shows Greek temples
                im = im.crop((0, 0, im.width, round(im.height * .62)))
            im.thumbnail((2048, 2048) if mural else (1600, 1600), Image.LANCZOS)
            im.save(OUT / 'art' / f'{sid}.webp', quality=84 if sid.endswith('normal') else 78, method=6)
    credits(items)

    total = 0
    for d in ('tex', 'props', 'art'):
        files = list((OUT / d).iterdir())
        size = sum(f.stat().st_size for f in files)
        total += size
        print(f'{d}: {len(files)} files, {size / 1e6:.2f} MB')
    small = sum(f.stat().st_size for f in (OUT / 'tex').glob('*-512.webp'))
    print(f'512 maps: {small / 1e6:.2f} MB; total {total / 1e6:.2f} MB of {BUDGET / 1e6:.0f}')
    count = {k: sum(a['kind'] == k for a in items) for k in ('surface', 'prop', 'art')}
    assert count == {'surface': 18, 'prop': 36, 'art': 12}, count
    for a in items:
        if a['kind'] == 'surface':
            for k in 'cnm':
                assert (OUT / 'tex' / f"{a['id']}-{k}.webp").is_file() and (OUT / 'tex' / f"{a['id']}-{k}-512.webp").is_file(), a['id']
    assert total <= BUDGET, 'over budget'


def credits(items):
    groups = {}
    for a in items:
        groups.setdefault(a['lic'], []).append(a['id'])
    text = ['# Temple library credits', '', 'Built by `tools/pack-depths.py`. Licences as stated by the source work; not re-checked per asset on the source site.', '']
    for lic, ids in groups.items():
        text += [f'## {lic}', '', ', '.join(ids), '']
    text += [
        '## Notes',
        '',
        '- Poly Haven: https://polyhaven.com (textures and every prop model), CC0 1.0.',
        '- Pexels photographs behind the coral, slate and basalt walls: 39085487 Francesco Paggiaro, 18926804 Alfo Medeiros,',
        '  7599171 Eva Bronzini, 7104018 Tim Mossholder, 15040811 Detlef Hansmann, 5202470 Karola G, 15190147 Kris Møklebust,',
        '  35372274 Jordan Coleman (https://www.pexels.com/license/).',
        '- AI-generated: the paintings, the mural, the glyph band, the sun seal, the lava floor, the gold spirals, the star slate and the salt crust.',
        '- Derived at pack time: barnacle coral normals (from height), lava and gold height (from normals), star slate and salt crust normal and AO/roughness/height.',
        '',
    ]
    (OUT / 'CREDITS.md').write_text('\n'.join(text), encoding='utf-8')


if __name__ == '__main__':
    main()
