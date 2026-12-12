"""Rebuild runtime texture maps and the common UV sheet from original artwork."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps, ImageEnhance
from scipy.ndimage import gaussian_filter, zoom
import numpy as np

ASSETS = Path('public/textures')
ART = Path('public/art')
rng = np.random.default_rng(13)


def get(name):
    return Image.open('tools/source/' + name + '.jpg').convert('RGB')


def cell(image, slot):
    half = image.width // 2
    x, y = slot % 2 * half, slot // 2 * half
    return image.crop((x + 6, y + 6, x + half - 6, y + half - 6))


def tile(texture):
    # Crossfade the mirrored boundaries, leaving most of the scan untouched.
    a = np.array(texture, dtype=np.float32)
    for axis in [0, 1]:
        d = a.shape[axis]
        t = np.linspace(-1, 1, d)
        weight = np.maximum(0, (abs(t)-.84)/.16)**2*.5
        a += (np.flip(a, axis) - a) * (weight[None, :, None] if axis else weight[:, None, None])
    return Image.fromarray(a.astype(np.uint8))


ground, mat, carvings = map(get, ['ground', 'materials', 'carvings'])
for i, name in enumerate(['sand', 'grass', 'rock']):
    im = tile(cell(ground, i).resize((768, 768)))
    im.save(ASSETS / (name + '.jpg'), quality=88)

sky = get('horizon').crop((0,0,3456,979)).resize((2960,840))
a = np.array(sky, dtype=np.float32)
t = np.linspace(-1,1,sky.width)
a += (a[:,::-1] - a) * (np.maximum(0, (abs(t)-.82)/.18)**2*.5)[None, :, None]
Image.fromarray(a.astype(np.uint8)).save(ASSETS/'sky.jpg', quality=91)

for i, name in enumerate(['tree','banana','fern','grassTuft','frond']):
    cut = get('frond') if i==4 else cell(get('flora'), i)
    a = np.array(cut, dtype=np.float32)
    mask = np.clip((a.max(axis=-1) - 9) / 26,0,1)
    a /= np.maximum(.35,mask[:,:,None])
    im = Image.fromarray(np.clip(a,0,255).astype(np.uint8))
    im.putalpha(Image.fromarray((mask*255).astype(np.uint8)))
    im = im.crop(im.getchannel('A').point(lambda v: 255 if v>160 else 0).getbbox())
    im.thumbnail((768,1536) if i==4 else (768,768) if i==0 else (512,512))
    im.save(ASSETS/(name+'.webp'), quality=89)

# The 16 cells are shared by every glTF part, including the hulls and sails.
atlas = Image.new('RGB',(2048,2048))
def swatch(i, tex):
    arr = np.array(tex.resize((496,496),Image.Resampling.LANCZOS))
    im = Image.fromarray(np.pad(arr,((8,8),(8,8),(0,0)),mode='edge'))
    atlas.paste(im,(i%4*512,i//4*512))

canvas = cell(mat,2)
swatch(0,ImageOps.colorize(ImageOps.grayscale(canvas), '#999999','#ffffff'))
swatch(1,cell(mat,3))
swatch(2,canvas)
cross = canvas.resize((1024,1024))
draw = ImageDraw.Draw(cross, 'RGBA')
pts = [(344,113),(680,113),(633,169),(567,455),(855,392),(911,344), (911,680), (855,633),(567,569),(633,855),(680,911),(344,911),(393,855),(457,569),(169,633),(113,680),(113,344),(169,392),(457,455),(393,169)]
draw.polygon(pts,(139,27,17,241))
cross = ImageEnhance.Contrast(cross).enhance(1.08)
swatch(3,cross)
swatch(4,cell(mat,1))
swatch(5,cell(mat,0))
swatch(6,cell(ground,3))
swatch(7,cell(ground,2))
swatch(8,cell(carvings,0))
swatch(9,cell(carvings,1))
swatch(10,cell(carvings,2))
swatch(11,cell(carvings,3))
swatch(12,cell(mat,0).crop((0,0,1000,185)).resize((512,512)))
swatch(13,cell(mat,1).rotate(90))
swatch(14,ImageOps.grayscale(cell(carvings,0)).convert('RGB'))
y,x = np.mgrid[-1:1:512j, -1:1:512j]
v = np.sin((y+np.abs(x)*.35)*345)*.045+rng.normal(0,.035,x.shape)
feather = np.dstack([35+v*130,169-y*50+v*230,201-y*5+v*255])
feather[np.abs(x)<.02]=[243,199,116]
swatch(15,Image.fromarray(np.clip(feather,0,255).astype('uint8')))
atlas.save(ASSETS/'woven.jpg',quality=92)

# Tileable normal field, with broad waves plus small ripples.
def cloud(size, d=512):
    return zoom(rng.random((size,size))-.5,d/size,order=3,mode='grid-wrap',grid_mode=True)

h = sum(cloud(2**octave) * 1.73**(7-octave) for octave in range(3,9))
h = gaussian_filter(h,1.25,mode='wrap')
dx = np.roll(h,-2,axis=1)-np.roll(h,2,axis=1)
dy = np.roll(h,-2,axis=0)-np.roll(h,2,axis=0)
channels = np.dstack((dx*48+128,dy*48+128,128+h*8))
Image.fromarray(np.clip(channels,0,255).astype('uint8')).save(ASSETS/'sea.jpg',quality=95,subsampling=0)

# Scuffed gold leaf and a dry-brush mask for title lettering and menu focus.
y,x = np.mgrid[0:1:512j,0:1:512j]
specks = cloud(256)+cloud(100)*.55+cloud(32)*.5 + rng.normal(0,.21,x.shape)
scuff = np.maximum(0,(-specks-.54)*1.55)
brightness = 242 + specks*14 - y*61 + np.sin(y*4)*8 + cloud(21)*10 - scuff*150
gold = np.dstack([brightness+22, brightness+7, brightness-20-y*20])
Image.fromarray(np.clip(gold,0,255).astype('uint8')).save(ART/'leaf.jpg',quality=91)
w,h = 960,152
pic = Image.new('L',(w,h),0)
draw = ImageDraw.Draw(pic)
for i in range(1800):
    y = rng.uniform(13,143)
    start = rng.normal(85 - y*.31,17)
    end = rng.normal(828-y*.40,61)
    if rng.random()<.04:
        y += rng.uniform(-11,11)
        start,end = rng.uniform(60,440),rng.uniform(545,846)
    draw.line([(start,y),(412,y+rng.uniform(-6,1)),(end,y+rng.uniform(-10,-1))],int(rng.uniform(165,255)),int(rng.uniform(1,4)))
noise = rng.random((h,w))
base = gaussian_filter(np.array(pic,dtype=np.float32),(.5,1))
base *= 1.29 - (noise**12)*.17
base[noise<.005] *= .3
base *= np.minimum(1,np.linspace(3,0,w)[None,:]**1.16)
brush = Image.new('RGB',(w,h),'#ffffff')
brush.putalpha(Image.fromarray(np.clip(base,0,255).astype('uint8')))
brush.save(ART/'brush.webp',quality=88)