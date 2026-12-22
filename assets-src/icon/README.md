# Sparrow emblem icon

Traced from the main emblem on Mike's Iron Sparrow emblem sheet (the sheet itself is not in the repo).

- `public/icons/emblem.svg`: full-detail trace (stencil gaps kept), dark ink, red eye, transparent.
- `public/favicon.svg`: small-size cut (fused silhouette, thicker ring, bigger eye). Switches to light ink under `prefers-color-scheme: dark`.
- `public/favicon.ico` (16+32), `icons/icon-16.png`, `icons/icon-32.png`: small cut with a 1 px light halo so it reads on dark tab bars.
- `icons/icon-180.png`, `icon-192.png`, `icon-512.png`: full emblem on the sheet's pale plate (#e4dfd3), opaque for home screens.

Regenerate (needs Python with numpy, scipy, Pillow, plus potrace, rsvg-convert and ImageMagick):

```
python3 assets-src/icon/mask.py <sheet.webp> out
python3 assets-src/icon/build.py out
python3 assets-src/icon/small.py out
```
Then render the PNG and ICO sizes from `out/*.svg` with rsvg-convert.
