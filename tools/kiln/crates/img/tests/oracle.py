"""Pillow and zlib as the second opinion for tests/oracle.rs.

gen DIR    writes files (foreign writers) plus NAME.raw with the pixels kiln must read
check DIR  reads the files kiln wrote (k_*) and compares them with NAME.raw; recomputes its resize and ssim results
A .raw file is a line "w h ch depth" followed by the samples (16-bit little-endian).
"""
import io, os, struct, sys, zlib
import numpy as np
from PIL import Image

rng = np.random.default_rng(1)


def picture(w, h, ch, kind):
    y, x = np.mgrid[0:h, 0:w]
    c = np.arange(ch)
    x, y = x[..., None], y[..., None]
    if kind == "noise":
        a = rng.integers(0, 256, (h, w, ch))
    elif kind == "flat":
        a = np.broadcast_to(40 + 60 * c, (h, w, ch))
    elif kind == "gradient":
        a = (x * 3 + y * 2 + 50 * c) % 256
    else:  # photo-like: smooth shading, a hard edge, grain
        a = 110 + 70 * np.sin(x / 9 + c) * np.cos(y / 7) + 40 * ((x + y) % 64 < 32) + rng.normal(0, 4, (h, w, ch))
    return np.clip(a, 0, 255).astype(np.uint8)


def raw(path, a, depth=8):
    h, w, ch = a.shape
    with open(path, "wb") as f:
        f.write(f"{w} {h} {ch} {depth}\n".encode())
        f.write(a.astype("<u2" if depth == 16 else np.uint8).tobytes())


def read_raw(path):
    with open(path, "rb") as f:
        w, h, ch, depth = map(int, f.readline().split())
        return np.frombuffer(f.read(), "<u2" if depth == 16 else np.uint8).reshape(h, w, ch)


def arr(im):
    a = np.asarray(im)
    return a[..., None] if a.ndim == 2 else a


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def png(w, h, depth, colour, interlace, samples, extra=()):
    """a PNG from raw samples (h, w, n) with a different filter on every row"""
    n = samples.shape[2]
    bpp = max(1, n * depth // 8)
    passes = [(0, 0, 1, 1)] if not interlace else [(0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2), (0, 1, 1, 2)]
    out, kind = bytearray(), 0
    for x0, y0, dx, dy in passes:
        sub = samples[y0::dy, x0::dx]
        if sub.size == 0:
            continue
        up = None
        for row in sub:
            flat = row.reshape(-1)
            if depth == 16:
                line = flat.astype(">u2").tobytes()
            elif depth == 8:
                line = flat.astype(np.uint8).tobytes()
            else:
                bits = ((flat[:, None] >> np.arange(depth - 1, -1, -1)) & 1).astype(np.uint8)
                line = np.packbits(bits.reshape(-1)).tobytes()
            cur = np.frombuffer(line, np.uint8).astype(int)
            prior = np.zeros_like(cur) if up is None else up
            a = np.concatenate([np.zeros(bpp, int), cur[:-bpp]])[: len(cur)]
            c = np.concatenate([np.zeros(bpp, int), prior[:-bpp]])[: len(cur)]
            p = a + prior - c
            pa, pb, pc = abs(p - a), abs(p - prior), abs(p - c)
            paeth = np.where((pa <= pb) & (pa <= pc), a, np.where(pb <= pc, prior, c))
            guess = [0, a, prior, (a + prior) // 2, paeth][kind % 5]
            out.append(kind % 5)
            out += ((cur - guess) & 255).astype(np.uint8).tobytes()
            kind, up = kind + 1, cur
    z = zlib.compress(bytes(out))
    body = chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, depth, colour, 0, 0, interlace))
    body += b"".join(chunk(k, v) for k, v in extra)
    # split IDAT, as large writers do
    body += chunk(b"IDAT", z[:7]) + chunk(b"IDAT", z[7:])
    return b"\x89PNG\r\n\x1a\n" + body + chunk(b"IEND", b"")


def gen_png(d):
    def put(name, data, want, depth=8):
        open(f"{d}/{name}.png", "wb").write(data)
        raw(f"{d}/{name}.raw", want, depth)

    sizes = [(1, 1), (3, 2), (5, 7), (9, 11), (33, 17), (2, 40)]
    n = 0
    for colour, depths in [(0, (1, 2, 4, 8, 16)), (2, (8, 16)), (3, (1, 2, 4, 8)), (4, (8, 16)), (6, (8, 16))]:
        ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[colour]
        for depth in depths:
            for interlace in (0, 1):
                for keyed in (False, True):
                    if keyed and colour in (4, 6):
                        continue
                    w, h = sizes[n % len(sizes)]
                    n += 1
                    top = (1 << depth) - 1
                    s = rng.integers(0, top + 1, (h, w, ch))
                    s[h // 2 :, :] = s[0, 0]  # flat rows, and pixels that match the key
                    wide = 16 if depth == 16 else 8
                    scale = 1 if depth >= 8 else 255 // top
                    extra = []
                    if colour == 3:
                        pal = rng.integers(0, 256, (top + 1, 3)).astype(np.uint8)
                        extra.append((b"PLTE", pal.tobytes()))
                        want = pal[s[..., 0]]
                        if keyed:
                            alpha = rng.integers(0, 256, max(1, top // 2)).astype(np.uint8)
                            extra.append((b"tRNS", alpha.tobytes()))
                            full = np.full(top + 1, 255, np.uint8)
                            full[: len(alpha)] = alpha
                            want = np.dstack([want, full[s[..., 0]]])
                    else:
                        want = s * scale
                        if keyed:
                            key = s[0, 0]
                            extra.append((b"tRNS", key.astype(">u2").tobytes()))
                            a = np.where((s == key).all(axis=2), 0, (1 << wide) - 1)
                            want = np.dstack([want, a])
                    data = png(w, h, depth, colour, interlace, s, extra)
                    if wide == 8 and not (keyed and colour != 3):
                        # the writer above must agree with Pillow before it can judge kiln
                        im = Image.open(io.BytesIO(data))
                        mode = {1: "L", 2: "LA", 3: "RGB", 4: "RGBA"}[want.shape[2]]
                        assert np.array_equal(arr(im.convert(mode)), want), (colour, depth, interlace, keyed)
                    put(f"hand_c{colour}_d{depth}_i{interlace}_k{int(keyed)}", data, want, wide)

    # Pillow's own writer, in every mode it can save
    kinds = ["noise", "flat", "gradient", "photo"]
    for i, (w, h) in enumerate([(1, 1), (13, 5), (64, 48), (301, 3), (127, 129)]):
        for j, mode in enumerate(["1", "L", "LA", "P", "RGB", "RGBA", "I;16"]):
            kind, level = kinds[(i + j) % 4], (0, 1, 6, 9)[(i + 2 * j) % 4]
            ch = {"LA": 2, "RGB": 3, "RGBA": 4}.get(mode, 1)
            a = picture(w, h, ch, kind)
            depth = 8
            if mode == "1":
                im = Image.fromarray(a[..., 0] > 127)
                want = arr(im.convert("L"))
            elif mode == "P":
                im = Image.fromarray(picture(w, h, 3, kind)).quantize((2, 4, 16, 200, 256)[i])
                want = arr(im.convert("RGB"))
            elif mode == "I;16":
                v = a[..., 0].astype(np.uint16) * 257 + rng.integers(0, 200, (h, w)).astype(np.uint16)
                im, want, depth = Image.fromarray(v), v[..., None], 16
            else:
                im = Image.fromarray(a[..., 0] if ch == 1 else a, mode)
                want = a
            b = io.BytesIO()
            im.save(b, "PNG", compress_level=level)
            put(f"pil_{mode.replace(';', '')}_{w}x{h}", b.getvalue(), want, depth)


def gen_jpeg(d):
    sizes = [(1, 1), (2, 2), (3, 5), (5, 3), (4, 16), (16, 4), (8, 8), (9, 9), (15, 17), (16, 16), (17, 15), (33, 31), (1, 40), (40, 1), (100, 75)]
    kinds = ["noise", "flat", "gradient", "photo"]
    n = 0
    for i, (w, h) in enumerate(sizes):
        for sub in (0, 1, 2):
            for progressive in (False, True):
                n += 1
                q = (10, 50, 75, 90, 95, 100)[n % 6]
                kw = dict(quality=q, subsampling=sub, progressive=progressive, optimize=n % 3 == 0)
                if n % 4 == 0:
                    kw["restart_marker_blocks"] = 1 + n % 5
                if n % 7 == 0:
                    kw["restart_marker_rows"] = 1
                jpeg(d, f"j_{w}x{h}_s{sub}_p{int(progressive)}", Image.fromarray(picture(w, h, 3, kinds[n % 4])), kw)
        for progressive in (False, True):
            jpeg(d, f"jg_{w}x{h}_p{int(progressive)}", Image.fromarray(picture(w, h, 1, kinds[i % 4])[..., 0]), dict(quality=85, progressive=progressive))
    a = picture(23, 19, 4, "photo")
    jpeg(d, "j_cmyk", Image.frombytes("CMYK", (23, 19), a.tobytes()), dict(quality=92))
    jpeg(d, "j_keeprgb", Image.fromarray(a[..., :3].copy()), dict(quality=92, keep_rgb=True))
    jpeg(d, "j_exif", Image.fromarray(picture(40, 24, 3, "photo")), dict(quality=90, exif=exif(8), comment=b"hi", icc_profile=bytes(70000)))


def jpeg_by_hand(w, h, factors, restart=0, interleaved=True):
    """a baseline JPEG with any sampling factors, which Pillow's writer cannot choose (flat Huffman tables)"""
    hmax, vmax = max(f[0] for f in factors), max(f[1] for f in factors)
    src = picture(w, h, 3, "photo").astype(float)
    x = (np.arange(8)[:, None] * 2 + 1) * np.arange(8) * np.pi / 16
    basis = np.cos(x) / 2
    basis[:, 0] /= np.sqrt(2)
    zz = sorted(range(64), key=lambda i: (i // 8 + i % 8, (i // 8 if (i // 8 + i % 8) % 2 else i % 8)))
    ac = [0, 0xF0] + [r << 4 | n for r in range(16) for n in range(1, 11)]
    mx, my = -(-w // (8 * hmax)), -(-h // (8 * vmax))
    planes = []
    for c, (ch, cv) in enumerate(factors):
        cw, chh = -(-w * ch // hmax), -(-h * cv // vmax)
        xs = (np.arange(mx * ch * 8).clip(0, cw - 1) * hmax // ch).clip(0, w - 1)
        ys = (np.arange(my * cv * 8).clip(0, chh - 1) * vmax // cv).clip(0, h - 1)
        planes.append((src[ys][:, xs][..., c], -(-cw // 8), -(-chh // 8)))

    bits, pred = [], [0, 0, 0]

    def magnitude(v):
        n = int(abs(v)).bit_length()
        return n, "" if n == 0 else format(v if v > 0 else v + (1 << n) - 1, f"0{n}b")

    def block(c, bx, by):
        f = basis.T @ (planes[c][0][by * 8 : by * 8 + 8, bx * 8 : bx * 8 + 8] - 128) @ basis
        q = np.round(f / 3).astype(int).reshape(-1)[zz]
        n, extra = magnitude(q[0] - pred[c])
        pred[c] = q[0]
        bits.append(format(n, "04b") + extra)
        run = 0
        for v in q[1:]:
            if v == 0:
                run += 1
                continue
            while run > 15:
                bits.append(format(ac.index(0xF0), "08b"))
                run -= 16
            n, extra = magnitude(v)
            bits.append(format(ac.index(run << 4 | n), "08b") + extra)
            run = 0
        if run:
            bits.append(format(0, "08b"))

    def seg(marker, body):
        return bytes([0xFF, marker]) + struct.pack(">H", len(body) + 2) + body

    def entropy(mcus):
        out = bytearray()
        for m, blocks in enumerate(mcus):
            if restart and m and m % restart == 0:
                flush(out)
                out += bytes([0xFF, 0xD0 + (m // restart - 1) % 8])
                pred[:] = [0, 0, 0]
            for b in blocks:
                block(*b)
        flush(out)
        return bytes(out)

    def flush(out):
        s = "".join(bits)
        bits.clear()
        s += "1" * (-len(s) % 8)
        out += bytes(int(s[i : i + 8], 2) for i in range(0, len(s), 8)).replace(b"\xff", b"\xff\0")

    d = b"\xff\xd8" + seg(0xDB, b"\x10" + struct.pack(">64H", *[3] * 64))  # 16-bit table
    d += seg(0xC1, struct.pack(">BHHB", 8, h, w, 3) + b"".join(bytes([c + 1, a << 4 | b, 0]) for c, (a, b) in enumerate(factors)))
    d += seg(0xC4, b"\x00" + bytes([0, 0, 0, 12] + [0] * 12) + bytes(range(12)) + b"\x10" + bytes([0] * 7 + [len(ac)] + [0] * 8) + bytes(ac))
    if restart:
        d += seg(0xDD, struct.pack(">H", restart))
    if interleaved:
        mcus = [
            [(c, m % mx * a + u, m // mx * b + v) for c, (a, b) in enumerate(factors) for v in range(b) for u in range(a)] for m in range(mx * my)
        ]
        d += seg(0xDA, b"\x03\x01\0\x02\0\x03\0\0\x3f\0") + entropy(mcus)
    else:
        for c, (_, bw, bh) in enumerate(planes):
            pred[:] = [0, 0, 0]
            d += seg(0xDA, bytes([1, c + 1, 0, 0, 63, 0])) + entropy([[(c, m % bw, m // bw)] for m in range(bw * bh)])
    return d + b"\xff\xd9"


def gen_sampling(d):
    one = (1, 1)
    layouts = [
        [(1, 2), one, one], [(2, 1), one, one], [(2, 2), one, one], [(4, 1), one, one], [(4, 2), one, one], [(2, 4), one, one],
        [(3, 1), one, one], [(1, 3), one, one], [(1, 4), one, one], [one, (2, 2), (2, 2)], [(2, 2), (2, 1), (1, 2)], [(4, 4), (2, 2), one],
    ]
    sizes = [(33, 31), (4, 9), (3, 3), (17, 1), (1, 17), (40, 24)]
    for i, f in enumerate(layouts):
        for k, (w, h) in enumerate([sizes[i % 6], sizes[(i + 3) % 6]]):
            name = f"{d}/js_{i}_{k}"
            open(f"{name}.jpg", "wb").write(jpeg_by_hand(w, h, f, restart=(0, 3)[(i + k) % 2], interleaved=(i + k) % 3 != 0 and sum(a * b for a, b in f) <= 10))  # T.81 allows ten blocks an MCU
            im = Image.open(f"{name}.jpg")
            raw(f"{name}.raw", arr(im))


def exif(orientation):
    e = Image.Exif()
    e[0x112] = orientation
    return e


def jpeg(d, name, im, kw):
    im.save(f"{d}/{name}.jpg", "JPEG", **kw)
    got = Image.open(f"{d}/{name}.jpg")
    if got.mode == "CMYK":
        c = np.asarray(got).astype(int)  # Pillow already undoes Adobe's inversion
        want = ((255 - c[..., :3]) * (255 - c[..., 3:]) + 127) // 255
    else:
        want = arr(got)
    raw(f"{d}/{name}.raw", want)


def gen_zlib(d):
    text = b"".join(b"vertex %d is at %d; " % (i, i * i % 977) for i in range(9000))
    datas = [b"", b"a", bytes(100000), rng.integers(0, 256, 70000).astype(np.uint8).tobytes(), text,
             rng.integers(0, 4, 300000).astype(np.uint8).tobytes(), (bytes(range(256)) * 200 + text[:40000]) * 3]
    n = 0
    for i, data in enumerate(datas):
        for level in range(10) if i in (4, 5) else (i % 10, 9):
            n += 1
            strategy = [zlib.Z_DEFAULT_STRATEGY, zlib.Z_FILTERED, zlib.Z_HUFFMAN_ONLY, zlib.Z_RLE, zlib.Z_FIXED][n % 5]
            c = zlib.compressobj(level, zlib.DEFLATED, 9 + n % 7, 1 + n % 9, strategy)
            step = max(1, len(data) // 3)
            out = b""
            for k in range(0, len(data), step):
                out += c.compress(data[k : k + step])
                out += c.flush([zlib.Z_NO_FLUSH, zlib.Z_SYNC_FLUSH, zlib.Z_FULL_FLUSH, zlib.Z_PARTIAL_FLUSH][(n + k // step) % 4])
            open(f"{d}/z{i}_{level}.zz", "wb").write(out + c.flush())
            open(f"{d}/z{i}_{level}.bin", "wb").write(data)


def check_resize(path):
    with open(path, "rb") as f:
        head = f.readline().split()
        w, h, ow, oh = map(int, head[:4])
        data = np.frombuffer(f.read(), "<f4")
    src, got = data[: w * h].reshape(h, w), data[w * h :].reshape(oh, ow)
    name = head[4].decode()
    want = np.asarray(Image.fromarray(src.copy()).resize((ow, oh), getattr(Image.Resampling, name)))
    radius = {"NEAREST": 0, "BOX": 0.5, "BILINEAR": 1, "BICUBIC": 2, "LANCZOS": 3}[name]

    def inside(n, out):
        # Pillow cuts the kernel off at the border where kiln repeats the edge: compare where neither happens
        scale = n / out
        c = (np.arange(out) + 0.5) * scale - 0.5
        r = radius * max(scale, 1)
        return np.ones(out, bool) if n == 1 else (c - r >= -0.5) & (c + r <= n - 0.5)

    mask = np.outer(inside(h, oh), inside(w, ow))
    assert mask.any()
    worst = np.abs(got - want)[mask].max()
    assert worst < 1e-4, f"differs from Pillow by {worst}"


def check_ssim(path):
    with open(path, "rb") as f:
        head = f.readline().split()
        w, h, ch = map(int, head[:3])
        a, b = np.frombuffer(f.read(), np.uint8).astype(float).reshape(2, h, w, ch)
    n = (min(w, h, 11) - 1) | 1
    g = np.exp(-((np.arange(n) - n // 2) ** 2) / 4.5)
    g /= g.sum()

    def blur(v):
        v = np.lib.stride_tricks.sliding_window_view(v, n, 0) @ g
        return np.lib.stride_tricks.sliding_window_view(v, n, 1) @ g

    p, q = blur(a), blur(b)
    vp, vq, cov = blur(a * a) - p * p, blur(b * b) - q * q, blur(a * b) - p * q
    c1, c2 = 2.55**2, 7.65**2
    want = ((2 * p * q + c1) * (2 * cov + c2) / ((p * p + q * q + c1) * (vp + vq + c2))).mean()
    assert abs(want - float(head[3])) < 1e-4, f"ssim {float(head[3])}, numpy says {want}"


def check(d):
    bad, seen = [], 0
    for f in sorted(os.listdir(d)):
        stem, ext = os.path.splitext(f)
        if not stem.startswith("k_") or ext not in (".png", ".jpg", ".zz", ".resize", ".ssim"):
            continue
        seen += 1
        try:
            if ext in (".resize", ".ssim"):
                (check_resize if ext == ".resize" else check_ssim)(f"{d}/{f}")
                continue
            if ext == ".zz":
                data = open(f"{d}/{f}", "rb").read()
                assert zlib.decompress(data) == open(f"{d}/{stem}.bin", "rb").read(), "bytes differ"
                continue
            im = Image.open(f"{d}/{f}")
            im.load()
            want = read_raw(f"{d}/{stem}.raw")
            depth16 = want.dtype.itemsize == 2
            if ext == ".png":
                got = arr(im)
                # Pillow reads colour at 16 bits as the high byte
                if depth16 and got.dtype == np.uint8:
                    want = want >> 8
                if depth16 and want.shape[2] == 2 and got.shape[2] == 4:
                    got = got[..., [0, 3]]
                assert got.shape == want.shape and np.array_equal(got, want), f"pixels differ {got.shape} {want.shape}"
            else:
                got = arr(im).astype(int)
                assert got.shape == want.shape, f"shape {got.shape} {want.shape}"
                worst = np.abs(got - want).max()
                assert worst <= 6, f"libjpeg and kiln decode it {worst} levels apart"
        except Exception as e:
            bad.append(f"{f}: {type(e).__name__} {e}")
    assert seen, "kiln wrote nothing"
    if bad:
        sys.exit("\n".join(bad[:20]) + f"\n{len(bad)} of {seen} files failed")
    print(f"Pillow, zlib and numpy agree with all {seen} files kiln wrote")


if __name__ == "__main__":
    mode, d = sys.argv[1:]
    if mode == "gen":
        gen_png(d)
        gen_jpeg(d)
        gen_sampling(d)
        gen_zlib(d)
    else:
        check(d)
