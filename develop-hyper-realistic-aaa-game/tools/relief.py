"""Bake eight elevation patches into the game. Mapzen terrain tiles, SRTM/GMTED.
No tile requests during gameplay. Distances and vertical relief are intentionally
compressed and harbors and outlying keys are fictional. Needs Pillow and numpy.
"""
from urllib.request import urlopen
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from math import pi, log, tan, radians, floor, cos
from io import BytesIO
from base64 import b64encode
import json
import numpy as np
from PIL import Image

areas = [
    ('Roatán · Honduras', 16.346, -86.476, 10.5),
    ('Guanaja · Honduras', 16.477, -85.905, 9),
    ('Isla Bastimentos · Panama', 9.302, -82.166, 10.8),
    ('Turrialba valley · Costa Rica', 9.952, -83.72, 10.5),
    ('Ambergris Caye · Belize', 18.011, -87.93, 12),
    ('Maya Mountains · Belize', 16.697, -88.61, 15.1),
    ('Concepción, Ometepe · Nicaragua', 11.539, -85.622, 13),
    ('Isla Colón · Panama', 9.407, -82.284, 8),
]
cache=Path('/tmp/tbtiles')
cache.mkdir(exist_ok=True)
Z=11

def tile(p):
    x,y=p
    dest=cache / f'{Z}-{x}-{y}.png'
    if not dest.exists():
        for host in ['s3.amazonaws.com/elevation-tiles-prod','elevation-tiles-prod.s3.amazonaws.com']:
            try:
                dest.write_bytes(urlopen(f'https://{host}/terrarium/{Z}/{x}/{y}.png',timeout=15).read());break
            except Exception as e:
                print(e)
    arr=np.array(Image.open(BytesIO(dest.read_bytes())).convert('RGB'),np.float32)
    return arr[:,:,0]*256+arr[:,:,1]+arr[:,:,2]/256-32768

def sample(area):
    name,lat,lon,km=area
    n=2**Z
    cx=(lon+180)/360*n
    cy=(1-log(tan(pi/4+radians(lat)/2))/pi)/2*n
    r=km/(2*40075*cos(radians(lat)))*n
    px=floor(cx-r);py=floor(cy-r)
    buf=np.vstack([np.hstack([tile((x,y)) for x in range(px,floor(cx+r)+1)]) for y in range(py,floor(cy+r)+1)])
    box=(round((cx-r-px)*256), round((cy-r-py)*256),round((cx+r-px)*256),round((cy+r-py)*256))
    cropped = np.array(Image.fromarray(buf).crop(box).resize((96,96),Image.Resampling.BICUBIC))
    lo,hi=np.percentile(cropped,[2,99.9]);lo=max(0,lo)
    data = np.clip(255*(cropped-lo)/(hi-lo),0,255).astype('uint8')
    print(name, round(lo),round(hi),'m')
    return dict(source=name,lat=lat,lon=lon,width=km,dem=b64encode(data.tobytes()).decode())

if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=5) as pool:
        rows=list(pool.map(sample,areas))
    Path('src/game/relief.json').write_text(json.dumps(rows,indent=2,ensure_ascii=False))
