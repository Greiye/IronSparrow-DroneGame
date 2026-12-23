"""Smooth the mask, trace with potrace, and write the icon SVGs."""
import sys, json, subprocess, re
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

d = sys.argv[1]
meta = json.load(open(f'{d}/eye.json'))
m = np.asarray(Image.open(f'{d}/mask.png')) < 128
sm = ndi.gaussian_filter(m.astype(float), 2.5) > 0.5
ys, xs = np.nonzero(sm)
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
Image.fromarray(np.where(sm, 0, 255).astype(np.uint8)).convert('1').save(f'{d}/smooth.pbm')
subprocess.run(['potrace', f'{d}/smooth.pbm', '-s', '-o', f'{d}/trace.svg', '-t', '120', '-a', '1.1',
                '-O', '0.8', '-u', '1'], check=True)
svg = open(f'{d}/trace.svg').read()
g = re.search(r'<g transform="([^"]+)"[^>]*>(.*?)</g>', svg, re.S)
transform, body = g.group(1), g.group(2)
paths = ' '.join(re.findall(r'd="([^"]+)"', body))
paths = re.sub(r'\s+', ' ', paths).strip()

# square canvas around the emblem, 4% margin
size = max(x1 - x0, y1 - y0) * 1.08
cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
vb = f'{cx - size / 2:.0f} {cy - size / 2:.0f} {size:.0f} {size:.0f}'
eye = f'<circle cx="{meta["cx"]:.1f}" cy="{meta["cy"]:.1f}" r="{meta["r"] * 1.05:.1f}" fill="#c4161c"/>'
ink = f'<path transform="{transform}" d="{paths}"/>'

# transparent, colour-scheme-aware favicon (light ink on dark browser chrome)
fav = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">'
       '<style>path{fill:#2b2d30}@media(prefers-color-scheme:dark){path{fill:#e8e4da}}</style>'
       f'{ink}{eye}</svg>')
open(f'{d}/favicon.svg', 'w').write(fav)
# fixed dark ink, transparent: master for PNG/ICO renders
open(f'{d}/emblem.svg', 'w').write(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"><g fill="#2b2d30">{ink}</g>{eye}</svg>')
# app icon: emblem on the sheet's pale plate, full bleed (OS applies its own mask)
s2 = size * 1.22
vb2 = f'{cx - s2 / 2:.0f} {cy - s2 / 2:.0f} {s2:.0f} {s2:.0f}'
open(f'{d}/app.svg', 'w').write(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb2}">'
    f'<rect x="{cx - s2 / 2:.0f}" y="{cy - s2 / 2:.0f}" width="{s2:.0f}" height="{s2:.0f}" fill="#e4dfd3"/>'
    f'<g fill="#2b2d30">{ink}</g>{eye}</svg>')
print('viewBox', vb, 'path chars', len(paths))
