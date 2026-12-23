"""Small-size (16/32 px) variant: fused bird silhouette, thicker geometric ring arcs, bigger eye."""
import sys, json, subprocess, re
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

d = sys.argv[1]
meta = json.load(open(f'{d}/eye.json'))
m = np.asarray(Image.open(f'{d}/mask.png')) < 128
lab, n = ndi.label(m)
ys, xs = np.nonzero(m)

def fit(px, py):  # Kasa least-squares circle
    A = np.c_[2 * px, 2 * py, np.ones_like(px)]
    c, *_ = np.linalg.lstsq(A, px ** 2 + py ** 2, rcond=None)
    return c[0], c[1], np.sqrt(c[2] + c[0] ** 2 + c[1] ** 2)

cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
R = (xs.max() - xs.min()) / 2
for _ in range(3):
    dist = np.hypot(xs - cx, ys - cy)
    sel = np.abs(dist - R) < 30
    cx, cy, R = fit(xs[sel].astype(float), ys[sel].astype(float))
yy, xx = np.mgrid[0:m.shape[0], 0:m.shape[1]]
ringband = np.abs(np.hypot(xx - cx, yy - cy) - R) < 28
ring_ids, bird_ids = [], []
for i in range(1, n + 1):
    comp = lab == i
    frac = (comp & ringband).sum() / comp.sum()
    (ring_ids if frac > 0.85 else bird_ids).append(i)
ring = np.isin(lab, ring_ids)
bird = np.isin(lab, bird_ids)
# angular coverage of the ring, 1-degree bins, then merge into arcs
ry, rx = np.nonzero(ring)
ang = (np.degrees(np.arctan2(ry - cy, rx - cx)) + 360) % 360
cov = np.zeros(360, bool); cov[ang.astype(int)] = True
cov = ndi.binary_closing(np.r_[cov, cov, cov], iterations=3)[360:720]
arcs, start = [], None
for a in range(360 * 2):
    on = cov[a % 360]
    if on and start is None: start = a
    if not on and start is not None:
        if a - start >= 8: arcs.append((start % 360, (a - start)))
        start = None
        if a >= 360: break
seen, uniq = set(), []
for s, l in arcs:
    if s not in seen: seen.add(s); uniq.append((s, l))
# fuse the bird's stencil gaps into one silhouette
fused = ndi.binary_closing(np.pad(bird, 40), structure=np.ones((3, 3)), iterations=9)[40:-40, 40:-40]
fused = ndi.binary_fill_holes(fused)
fused = ndi.gaussian_filter(fused.astype(float), 3) > 0.5
Image.fromarray(np.where(fused, 0, 255).astype(np.uint8)).convert('1').save(f'{d}/bird_small.pbm')
subprocess.run(['potrace', f'{d}/bird_small.pbm', '-s', '-o', f'{d}/bird_small.svg', '-t', '200', '-a', '1.2', '-O', '1.5'], check=True)
svg = open(f'{d}/bird_small.svg').read()
g = re.search(r'<g transform="([^"]+)"[^>]*>(.*?)</g>', svg, re.S)
paths = re.sub(r'\s+', ' ', ' '.join(re.findall(r'd="([^"]+)"', g.group(2)))).strip()
sw = R * 0.11
def arcpath(s, l):
    a0, a1 = np.radians(s), np.radians(s + l)
    x0, y0 = cx + R * np.cos(a0), cy + R * np.sin(a0)
    x1, y1 = cx + R * np.cos(a1), cy + R * np.sin(a1)
    return f'M{x0:.0f} {y0:.0f}A{R:.0f} {R:.0f} 0 {1 if l > 180 else 0} 1 {x1:.0f} {y1:.0f}'
rings = ''.join(arcpath(s, l) for s, l in uniq)
size = 2 * R + sw * 1.6
vb = f'{cx - size / 2:.0f} {cy - size / 2:.0f} {size:.0f} {size:.0f}'
out = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">'
       f'<path d="{rings}" fill="none" stroke="#2b2d30" stroke-width="{sw:.0f}"/>'
       f'<path fill="#2b2d30" transform="{g.group(1)}" d="{paths}"/>'
       f'<circle cx="{meta["cx"]:.0f}" cy="{meta["cy"]:.0f}" r="{meta["r"] * 1.9:.0f}" fill="#d11a1f"/></svg>')
open(f'{d}/emblem_small.svg', 'w').write(out)
print('ring', cx, cy, R, 'arcs', uniq, 'bytes', len(out))
