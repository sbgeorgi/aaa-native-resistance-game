"""Cut the painted UI kit out of the alternate runs' source sheets into public/ui.
python tools/uikit/cut.py RUNS_DIR   (RUNS_DIR holds the unpacked runs r06, r10, r12, r13)"""
import sys, os
import numpy as np, cv2
from PIL import Image
R, OUT = sys.argv[1] + '/', os.path.join(os.path.dirname(__file__), '../../public/ui/')

def load(p): return np.asarray(Image.open(R + p).convert('RGB')).copy()

def matte(rgb, seeds, thr=26, soft=1.2):
    """Black that touches the border or a seed point becomes clear; dark metal inside the object stays solid."""
    dark = (rgb.max(2) < thr).astype(np.uint8)
    dark = cv2.morphologyEx(dark, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab = cv2.connectedComponents(dark, connectivity=4)
    keep = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    h, w = dark.shape
    keep |= {lab[int(y * h), int(x * w)] for x, y in seeds}
    keep.discard(0)
    solid = 1 - np.isin(lab, list(keep)).astype(np.float32)
    solid = cv2.erode(solid, np.ones((3, 3), np.uint8))
    return np.dstack([rgb, (np.clip(cv2.GaussianBlur(solid, (0, 0), soft), 0, 1) * 255).astype(np.uint8)])

def trim(a, pad=2):
    ys, xs = np.where(a[..., 3] > 24)
    return a[max(0, ys.min() - pad):ys.max() + pad + 1, max(0, xs.min() - pad):xs.max() + pad + 1]

def save(a, name, size=None, q=88):
    im = Image.fromarray(a)
    if size:
        im = im.convert('RGBa') if im.mode == 'RGBA' else im
        im = im.resize(size if isinstance(size, tuple) else (size, round(im.height * size / im.width)), Image.LANCZOS)
        im = im.convert('RGBA') if im.mode == 'RGBa' else im
    im.save(OUT + name, quality=q, method=6)
    print(name, im.size, os.path.getsize(OUT + name) // 1024, 'KB')

def box(a, x0, y0, x1, y1):
    h, w = a.shape[:2]
    return a[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)]

# panel frame (9-slice): the leather centre is cut away so a panel keeps its own stone
f = load('r13/art-src/frame.png')
f = f[8:-20, 12:-12]                                   # drop shadow margin
h, w = f.shape[:2]
fr = np.dstack([f, np.full((h, w), 255, np.uint8)])
g = cv2.GaussianBlur(f, (0, 0), 1.2).astype(int)        # leather is a neutral blue-black; bronze is warm and jade is green
metal = ((g[..., 0] - g[..., 2] > 5) | (g[..., 1] - g[..., 0] > 7) | (g.max(2) > 74)).astype(np.uint8)
metal = cv2.morphologyEx(cv2.morphologyEx(metal, cv2.MORPH_CLOSE, np.ones((11, 11), np.uint8)), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
inner = np.zeros((h, w), np.uint8); m = int(.072 * w); inner[m:h - m, m:w - m] = 1
hole = ((metal == 0) & (inner > 0)).astype(np.uint8)
n, lab = cv2.connectedComponents(hole, connectivity=4)
clear = (lab == lab[h // 2, w // 2]).astype(np.float32)
fr[..., 3] = (np.clip(1 - cv2.GaussianBlur(clear, (0, 0), 1.6), 0, 1) * 255).astype(np.uint8)
save(fr, 'kit/frame.webp')

o = load('r12/art-src/ornaments.webp')
save(trim(matte(box(o, .02, .04, .98, .32), [])), 'kit/crest.webp', 900)
save(trim(matte(box(o, .12, .34, .46, .66), [(.7, .7)])), 'kit/corner.webp', 300)
save(trim(matte(box(o, .58, .34, .90, .64), [(.5, .5)])), 'kit/slot.webp', 256)
save(trim(matte(box(o, .04, .66, .96, .79), [])), 'kit/divider.webp', 900)
save(trim(matte(box(o, .04, .79, .96, .96), [])), 'kit/base.webp', 900)
k = load('r13/art-src/ornaments.png')
save(trim(matte(box(k, .50, .02, 1, .5), [(.5, .5)], 10)), 'kit/slot-worn.webp', 320)
save(trim(matte(box(k, 0, .54, .54, .92), [])), 'kit/sun.webp', 480)
save(trim(matte(load('r12/art-src/orb.webp'), [(.5, .5)], 12)), 'kit/orb.webp', 512)

st = np.asarray(Image.open(R + 'r08/public/art/ui/stone.webp').convert('RGB'))
save(st, 'kit/stone.webp', 768, 80)
save(load('r10/art-src/alcove.png'), 'kit/alcove.webp', None, 84)
save(load('r06/art-src/title_keyart.png'), 'kit/title-staff.webp', 1920, 82)
save(load('r12/art-src/keyart.webp'), 'kit/title-macana.webp', 1920, 82)
for nm, crop in (('staff', (1060, 40, 1870, 1080)), ('macana', (940, 90, 1880, 1080))):  # phone crops: the hero, 900 px high
    a = np.asarray(Image.open(OUT + f'kit/title-{nm}.webp').convert('RGB').crop(crop))
    save(a, f'kit/title-{nm}-tall.webp', (round(a.shape[1] * 900 / a.shape[0]), 900), 80)

# skill icons: two 4x4 sheets in one painted style
A = 'wave sun eye conch dash vortex ward whirl club spear arrow blade prow anchor gather bolt'.split()
B = 'surge flare spirit call stride fork clash aegis eddy claws run sunder chain wreck maw dusk'.split()
for sheet, names in (('r10/art-src/sheet-skills.png', A), ('r13/art-src/skills.png', B)):
    s = load(sheet); H, W = s.shape[:2]
    for i, nm in enumerate(names):
        y, x = divmod(i, 4); t = .022 * W / 4
        save(s[int(y * H / 4 + t * 1.6):int((y + 1) * H / 4 - t * 1.6), int(x * W / 4 + t * 1.6):int((x + 1) * W / 4 - t * 1.6)], f'skills/{nm}.webp', (160, 160), 84)

# supply icons, by catalog id (goods.webp is a 5x5 sheet; None = not used: a corked bottle, gold dust and loose gems)
G = 'reef_fish guava bread leaf salve - yuca cord wood shard jade conch shell pearl part sail charm knot sunbird - - - - - -'.split()
s = load('r12/art-src/goods.webp'); H, W = s.shape[:2]
for i, nm in enumerate(G):
    if nm == '-': continue
    y, x = divmod(i, 5)
    a = trim(matte(s[int(y * H / 5):int((y + 1) * H / 5), int(x * W / 5):int((x + 1) * W / 5)], [], 90 if nm == 'pearl' else 20))
    n = max(a.shape[:2]); sq = np.zeros((n, n, 4), np.uint8)
    oy, ox = (n - a.shape[0]) // 2, (n - a.shape[1]) // 2
    sq[oy:oy + a.shape[0], ox:ox + a.shape[1]] = a
    save(sq, f'../items/icons/{nm}.webp', (160, 160), 86)
