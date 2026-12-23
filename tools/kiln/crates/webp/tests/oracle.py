"""libwebp (through PIL) as the judge for tests/libwebp.rs. Records are u32 fields and raw bytes, little endian.
make F:  writes files libwebp made or accepts, damaged ones included: [size, w, h, ch, file, pixels]*
check F: reads what kiln made: [size, w, h, ch, out_ch, lossless, quality, file, source, kiln's own decode]* and compares"""
import io, struct, sys, warnings
import numpy as np
from PIL import Image
warnings.simplefilter('ignore')


def pic(rng, w, h, ch, kind):
    y, x = np.mgrid[0:h, 0:w]
    if kind == 0: a = np.stack([127 + 100 * np.sin(x * .11 + c) * np.cos(y * .07 * (c + 1)) for c in range(ch)], -1) + rng.normal(0, 6, (h, w, ch))
    elif kind == 1: a = rng.integers(0, 256, (h, w, ch))
    elif kind == 2: a = np.broadcast_to(rng.integers(0, 256, ch), (h, w, ch))
    else: a = rng.integers(0, 256, (int(rng.integers(2, 40)), ch))[(x // 5 * 3 + y // 7) % 2]
    return np.clip(a, 0, 255).astype(np.uint8)


def save(im, **kw):
    f = io.BytesIO()
    Image.fromarray(im).save(f, 'WEBP', **kw)
    return f.getvalue()


def load(b):
    try: return np.array(Image.open(io.BytesIO(b)))
    except Exception: return None


def make(path):
    rng = np.random.default_rng(5)
    files = []
    for w, h in [(1, 1), (1, 7), (2, 2), (15, 16), (16, 17), (17, 33), (31, 2), (97, 70), (300, 3), (3, 300)]:
        for kind in range(4):
            for ch in (3, 4):
                im = pic(rng, w, h, ch, kind)
                for m in (0, 4, 6): files.append(save(im, quality=int(rng.integers(0, 101)), method=m, alpha_quality=int(rng.choice([100, 60, 0]))))
                for q, m in ((0, 0), (75, 4), (100, 6)): files.append(save(im, lossless=True, quality=q, method=m, exact=True))
    big = [f for f in files if len(f) > 60]
    out = open(path, 'wb')
    def put(b, ref): out.write(struct.pack('<4I', len(b), ref.shape[1], ref.shape[0], ref.shape[2]) + b + ref.tobytes())
    for b in files: put(b, load(b))
    # damage the settings part: that is where legal streams no encoder writes come from (simple filter, sharpness, deltas ...)
    for _ in range(2500):
        g = bytearray(big[rng.integers(len(big))])
        at = g.find(b'VP8 ')
        lo = at + 18 if at >= 0 else g.find(b'VP8L') + 13
        for _ in range(int(rng.integers(1, 4))): g[int(rng.integers(lo, min(len(g), lo + (14 if rng.random() < .6 else 4000))))] = int(rng.integers(256))
        ref = load(bytes(g))
        if ref is not None: put(bytes(g), ref)


def psnr(a, b): return 10 * np.log10(65025 / max(1e-9, np.mean((a.astype(np.float32) - b) ** 2)))


def check(path):
    d = open(path, 'rb').read()
    at = n = bad = 0
    gain = []
    while at < len(d):
        size, w, h, ch, oc, lossless, quality = struct.unpack_from('<7I', d, at)
        at += 28
        f = d[at:at + size]
        at += size
        src = np.frombuffer(d, np.uint8, w * h * ch, at).reshape(h, w, ch)
        at += w * h * ch
        own = np.frombuffer(d, np.uint8, w * h * oc, at).reshape(h, w, oc)
        at += w * h * oc
        ref = load(f)
        n += 1
        ok = ref is not None and ref.shape == own.shape and (ref == own).all()
        if ok and lossless: ok = (ref == src[..., :oc]).all()
        if ok and oc == 4: ok = (ref[..., 3] == src[..., 3]).all()
        if not ok:
            bad += 1
            print(f'{w}x{h}x{ch} lossless {lossless} quality {quality}: libwebp disagrees' + (' and refuses the file' if ref is None else ''))
        if quality and oc == 3 and w >= 200 and h >= 200:
            pts = [save(src, quality=q, method=4) for q in range(max(quality - 24, 0), min(quality + 25, 101), 6)]
            x = [np.log(len(p)) for p in pts]
            gain.append(psnr(own, src) - np.interp(np.log(size), x, [psnr(load(p), src) for p in pts]))
    print(f'{n} files, {bad} wrong; dB over libwebp method 4 at equal bytes:', ' '.join(f'{g:+.2f}' for g in gain))
    sys.exit(int(bad > 0 or min(gain) < -0.3))


{'make': make, 'check': check}[sys.argv[1]](sys.argv[2])
