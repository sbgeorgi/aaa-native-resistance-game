"""Cuts the four studio plates (sheet-a..d.png, AI-generated pictures) into what fish.py and the angler's log use:
cut/NAME.png (colour bled past the edge, silhouette in alpha), cut/NAME-h.png (scale relief), cut/NAME.json (the trunk's top and
bottom line and the eye) and public/water/log/NAME.webp. Run once after changing a plate:  python -I source/fish/prepare.py

`top` and `bot` below are the trunk without fins, traced on the plate in its own pixels (snout, back .., tail root), clipped to
the silhouette. The trace is never snapped out to it: where a fin starts that would put a lump of fin on the back."""
import json
import os
import site
import sys

sys.path.append(site.getusersitepackages())  # -I leaves it out
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd
from scipy.interpolate import PchipInterpolator

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'cut')
LOG = os.path.normpath(os.path.join(HERE, '../../../../../../public/water/log'))
W = 1024
CUTS = {'b': (275, 555)}
# sheet, row on it, eye (x, y, radius), top line and bottom line of the trunk from snout to tail root
FISH = {
    'tarpon': ('a', 0, (96, 221, 15), [(24, 224), (60, 204), (110, 188), (180, 165), (260, 155), (350, 152), (440, 172), (530, 192), (600, 200), (616, 205)],
               [(24, 224), (60, 262), (120, 298), (200, 316), (290, 328), (360, 326), (440, 312), (520, 284), (580, 264), (616, 260)]),
    'mahi': ('a', 1, (89, 619, 12), [(27, 646), (40, 590), (62, 548), (95, 523), (150, 520), (240, 532), (340, 552), (450, 580), (550, 603), (604, 612)],
             [(27, 646), (60, 676), (110, 694), (180, 698), (260, 700), (360, 697), (450, 680), (540, 655), (604, 645)]),
    'barracuda': ('a', 2, (130, 974, 14), [(15, 1012), (60, 966), (130, 950), (210, 938), (300, 932), (400, 936), (500, 952), (590, 968), (636, 976)],
                  [(15, 1012), (70, 1032), (140, 1048), (220, 1054), (310, 1058), (410, 1056), (510, 1040), (590, 1024), (636, 1018)]),
    'mutton': ('b', 0, (349, 111, 20), [(249, 158), (290, 115), (350, 70), (420, 42), (490, 31), (580, 34), (680, 48), (770, 88), (850, 112), (906, 120)],
               [(249, 158), (300, 192), (370, 218), (450, 232), (540, 235), (640, 231), (730, 214), (810, 186), (870, 178), (906, 176)]),
    'grouper': ('b', 1, (328, 378, 15), [(235, 428), (280, 380), (340, 345), (410, 320), (480, 309), (580, 314), (680, 330), (770, 358), (850, 385), (905, 382)],
                [(235, 428), (290, 456), (360, 482), (440, 498), (530, 504), (630, 498), (720, 478), (800, 458), (860, 446), (905, 458)]),
    'snook': ('b', 2, (328, 664, 14), [(222, 692), (270, 668), (340, 642), (420, 615), (500, 602), (600, 604), (700, 614), (800, 634), (880, 648), (950, 652)],
              [(222, 692), (270, 716), (340, 738), (420, 752), (510, 757), (620, 755), (720, 746), (820, 728), (890, 714), (950, 716)]),
    'marlin': ('c', 0, (204, 256, 12), [(14, 257), (120, 259), (190, 238), (230, 214), (275, 197), (350, 202), (430, 220), (510, 240), (580, 256), (625, 263)],
               [(14, 260), (120, 270), (190, 304), (240, 322), (310, 333), (390, 336), (460, 330), (530, 310), (590, 296), (625, 292)]),
    'wahoo': ('c', 1, (118, 630, 13), [(22, 664), (60, 628), (120, 604), (180, 584), (240, 575), (330, 576), (430, 586), (520, 604), (600, 622), (648, 630)],
              [(22, 664), (80, 684), (150, 696), (230, 704), (330, 705), (430, 696), (520, 680), (600, 662), (648, 655)]),
    'bonefish': ('c', 2, (124, 991, 17), [(47, 1012), (90, 972), (150, 942), (220, 920), (300, 910), (380, 910), (450, 930), (530, 950), (590, 962), (612, 966)],
                 [(47, 1012), (90, 1042), (150, 1064), (220, 1078), (300, 1084), (380, 1078), (460, 1056), (540, 1030), (590, 1018), (612, 1018)]),
    'yellowtail': ('d', 0, (376, 104, 15), [(307, 122), (350, 86), (410, 62), (480, 46), (560, 42), (640, 46), (720, 64), (790, 86), (850, 92)],
                   [(307, 122), (350, 152), (410, 170), (490, 180), (570, 181), (650, 175), (730, 152), (790, 136), (850, 134)]),
    'permit': ('d', 1, (374, 363, 16), [(322, 390), (340, 335), (385, 296), (440, 272), (510, 260), (590, 262), (670, 290), (740, 326), (800, 342), (832, 342)],
               [(322, 390), (360, 424), (420, 446), (500, 456), (580, 457), (650, 446), (720, 412), (780, 386), (832, 386)]),
    'trigger': ('d', 2, (469, 602, 13), [(352, 668), (400, 620), (450, 582), (500, 562), (560, 555), (620, 560), (690, 590), (750, 628), (800, 632)],
                [(352, 668), (400, 714), (450, 742), (510, 766), (560, 764), (620, 744), (690, 706), (750, 682), (800, 682)]),
}


def smooth(a, s):
    return nd.gaussian_filter1d(a, s, mode='nearest')


def sheet(name):
    im = np.asarray(Image.open(os.path.join(HERE, f'sheet-{name}.png')).convert('RGB')).astype(np.float32)
    ink = nd.gaussian_filter(255 - im.min(2), 0.7)
    mask = nd.binary_fill_holes(nd.binary_closing(ink > 13, iterations=2))
    for y in CUTS.get(name, ()):  # rows whose fins touch
        mask[y - 1:y + 1] = False
    lab, n = nd.label(mask)
    size = nd.sum(mask, lab, range(1, n + 1))
    keep = sorted(np.argsort(size)[-3:] + 1, key=lambda k: nd.center_of_mass(mask, lab, k)[0])
    return im, [lab == k for k in keep]


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(LOG, exist_ok=True)
    sheets = {k: sheet(k) for k in 'abcd'}
    for name, (sh, row, eye, top, bot) in FISH.items():
        im, masks = sheets[sh]
        mask = masks[row]
        ys, xs = np.nonzero(mask)
        x0, x1, y0, y1 = xs.min() - 4, xs.max() + 5, ys.min() - 4, ys.max() + 5
        pad = lambda a, v: np.pad(a, ((max(0, -y0), max(0, y1 - a.shape[0])), (max(0, -x0), max(0, x1 - a.shape[1]))) + ((0, 0),) * (a.ndim - 2), constant_values=v)
        oy, ox = max(0, -y0), max(0, -x0)
        rgb, m = pad(im, 255)[y0 + oy:y1 + oy, x0 + ox:x1 + ox], pad(mask, False)[y0 + oy:y1 + oy, x0 + ox:x1 + ox]
        # studio white caught between fin spines and along fin edges: not part of the fish
        pale = m & ~nd.binary_erosion(m, iterations=4) & (255 - rgb.min(2) < 45)
        # colour bleeds outward from well inside, so no white rim survives filtering or mip maps
        core = nd.binary_erosion(m, iterations=3) & ~(~nd.binary_erosion(m, iterations=6) & (255 - rgb.min(2) < 75))
        idx = nd.distance_transform_edt(~core, return_distances=False, return_indices=True)
        rgb = rgb[idx[0], idx[1]]
        k = W / m.shape[1]
        h = int(round(m.shape[0] * k))
        big = Image.fromarray(rgb.astype(np.uint8)).resize((W, h), Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.6, 70, 2))
        alpha = lambda mk: np.asarray(Image.fromarray((mk * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8)).resize((W, h), Image.BICUBIC))
        a = alpha(m)
        col = np.asarray(big).astype(np.float32)
        # the trunk, snapped to the silhouette
        cols = np.arange(W)
        M = a > 128
        any_ = M.any(0)
        mt = np.where(any_, M.argmax(0), h / 2)
        mb = np.where(any_, h - 1 - M[::-1].argmax(0), h / 2)
        xs = lambda pts: [(x - x0) * k for x, _ in pts]
        line = lambda pts: PchipInterpolator(xs(pts), [(y - y0) * k for _, y in pts])(np.clip(cols, xs(pts)[0], xs(pts)[-1]))
        t, b = np.maximum(line(top), mt), np.minimum(line(bot), mb)
        root = (top[-1][0] - x0) * k
        t, b = smooth(t, 6), smooth(b, 6)
        yy = np.arange(h)[:, None]
        a = np.where((yy < t - 1) | (yy > b + 1) | (cols > root + 6), alpha(m & ~pale), a)  # the fins only: a white belly stays whole
        # the log's picture, before the skin's extra grain
        Image.fromarray(np.dstack([col, a]).astype(np.uint8)).resize((512, round(h / 2)), Image.LANCZOS).save(os.path.join(LOG, name + '.webp'), quality=84, method=6)
        # fins outside the trunk are thin skin the white studio shone through: give them their colour back
        fin = nd.gaussian_filter(((yy < t + 4) | (yy > b - 4) | (cols > root)).astype(np.float32), 3)[..., None]
        col = col * (1 - fin) + 255 * (col / 255) ** 1.3 * fin
        # skin at arm's length: grain finer than the plate holds
        rng = np.random.default_rng(7)
        grain = nd.gaussian_filter(rng.normal(size=(h, W)), 0.6) * 5 + nd.gaussian_filter(rng.normal(size=(h, W)), 1.6) * 7
        col = np.clip(col * (1 + grain[..., None] / 255), 0, 255)
        Image.fromarray(np.dstack([col, a]).astype(np.uint8)).save(os.path.join(OUT, name + '.png'))
        lum = np.asarray(Image.fromarray(col.astype(np.uint8)).convert('L')).astype(np.float32) / 255
        # seen from the side the back and belly edges are stretched: fade the relief there, or it streaks
        edge = np.clip(np.minimum(yy - t, b - yy) / np.maximum(0.16 * (b - t), 1), 0.15, 1)
        relief = (lum - nd.gaussian_filter(lum, 7)) * np.where((cols < root) & (yy > t) & (yy < b), edge, 1)
        Image.fromarray((np.clip(0.5 + relief * 1.5, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, name + '-h.png'))
        at = np.linspace(0, root - 1, 65)
        with open(os.path.join(OUT, name + '.json'), 'w', newline='\n') as f:  # all in image widths, x from the snout
            json.dump(dict(x=[round(v / W, 5) for v in at], top=[round(float(np.interp(v, cols, t)) / W, 5) for v in at],
                           bot=[round(float(np.interp(v, cols, b)) / W, 5) for v in at], aspect=round(h / W, 5),
                           eye=[round(float(v) * k / W, 5) for v in (eye[0] - x0, eye[1] - y0, eye[2])]), f)
        print(name, (W, h), 'root', round(root / W, 3), 'log', os.path.getsize(os.path.join(LOG, name + '.webp')) // 1024, 'KB')


if __name__ == '__main__':
    main()
