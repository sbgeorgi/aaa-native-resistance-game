"""Prepare the source-art atlas crops and normal maps consumed by the Blender material pass."""
from pathlib import Path
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parent.parent / 'public'
im = Image.open(root / 'art/coastal-materials.jpg')
w, h = im.size
for i, name in enumerate(['thatch', 'cane', 'palm-bark', 'boards']):
    x, y = i % 2 * w // 2, i // 2 * h // 2
    tile = im.crop((x, y, x + w // 2, y + h // 2)).resize((768, 768))
    tile.save(root / 'textures' / (name + '.jpg'), quality=89)
    dy, dx = np.gradient(np.array(tile.convert('L'), dtype=float) / 255)
    vectors = np.dstack((-dx * 2.3, -dy * 2.3, np.ones_like(dx)))
    vectors /= np.linalg.norm(vectors, axis=2, keepdims=True)
    Image.fromarray(((vectors * .5 + .5) * 255).astype(np.uint8)).save(root / 'textures' / (name + '-normal.jpg'), quality=87)

im = Image.open(root / 'art/equipment.jpg')
w, h = im.size
for i, name in enumerate(['bow', 'charm', 'club', 'guava', 'cord', 'sunstone']):
    x, y, size = i % 3 * w // 3, int(h * (.14 if i < 3 else .55)), w // 3
    im.crop((x, y, x + size, y + size)).resize((480, 480)).save(root / 'art' / (name + '.webp'), quality=88)
for name in ['aroa-harbor', 'eastern-cliffs', 'sun-court']:
    im = Image.open(root / 'art' / (name + '.jpg'))
    im.thumbnail((360, 220)); im.save(root / 'art' / (name + '-thumb.webp'), quality=85)