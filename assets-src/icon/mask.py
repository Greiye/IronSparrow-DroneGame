"""Extract the main sparrow emblem from the design sheet as a clean 1-bit mask + eye circle."""
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

src, outdir = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
X0, Y0, X1, Y1 = 190, 90, 1220, 1130          # main emblem region on the sheet
a = np.asarray(im.crop((X0, Y0, X1, Y1))).astype(np.int16)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
lum = 0.299 * r + 0.587 * g + 0.114 * b

red = (r > 140) & (g < 90) & (b < 90) & (r - g > 80)
red = ndi.binary_opening(red, iterations=2)
lab, n = ndi.label(red)
sizes = ndi.sum(red, lab, range(1, n + 1))
eye = lab == (int(np.argmax(sizes)) + 1)
ys, xs = np.nonzero(eye)
cy, cx = ys.mean(), xs.mean()
rad = np.sqrt(eye.sum() / np.pi)

ink = (lum < 120) | eye
ink = ndi.median_filter(ink.astype(np.uint8), size=5).astype(bool)
ink = ndi.binary_closing(ink, structure=np.ones((5, 5)), iterations=1)
# fill rivets / scratches inside the body (small holes only; keep the stencil gaps)
holes = ndi.binary_fill_holes(ink) & ~ink
hl, hn = ndi.label(holes)
hs = ndi.sum(holes, hl, range(1, hn + 1))
for i, s in enumerate(hs, 1):
    if s < 1500:
        ink |= hl == i
# drop specks / splatter
lab, n = ndi.label(ink)
sizes = ndi.sum(ink, lab, range(1, n + 1))
keep = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s > 2500])
ink = keep
# punch the eye out of the ink (it becomes its own red circle)
yy, xx = np.mgrid[0:ink.shape[0], 0:ink.shape[1]]
ink &= ((yy - cy) ** 2 + (xx - cx) ** 2) > (rad + 0.5) ** 2

Image.fromarray(np.where(ink, 0, 255).astype(np.uint8)).save(f'{outdir}/mask.pbm')
Image.fromarray(np.where(ink, 0, 255).astype(np.uint8)).save(f'{outdir}/mask.png')
json.dump({'w': ink.shape[1], 'h': ink.shape[0], 'cx': float(cx), 'cy': float(cy), 'r': float(rad),
           'components': int(ndi.label(ink)[1])}, open(f'{outdir}/eye.json', 'w'))
print(open(f'{outdir}/eye.json').read())
