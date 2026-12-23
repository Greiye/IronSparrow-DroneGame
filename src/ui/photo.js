/* In-game photos (docs/BACKLOG.md, planned item 6, phase 1). The frame is copied off the WebGL
   canvas in the same frame it was drawn (so no preserveDrawingBuffer cost), a footer is stamped
   in, and the debug bundle is embedded in the PNG (src/core/pngText.js). Clean by default; the
   "HUD in photos" option redraws the visible HUD text and bars onto the picture. */
import { addTextChunk, BUNDLE_KEY } from '../core/pngText.js';
import { footerText } from '../core/bundle.js';

/** Copy the WebGL canvas (call right after it rendered) into a 2D canvas with the footer.
    hud: the element whose visible overlay is redrawn on top (main passes document.body). */
export function snapshot(gl, bundle, { hud = null } = {}) {
  const w = gl.width, h = gl.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(gl, 0, 0);
  const sx = w / gl.clientWidth, sy = h / gl.clientHeight;
  if (hud) drawHud(ctx, hud, gl.getBoundingClientRect(), sx, sy, gl);
  // Footer: a dark strip with the ward, seed, build and time, readable at any resolution.
  drawFooter(ctx, w, h, footerText(bundle));
  return c;
}

/** The footer strip along the bottom, from { left, right } (also stamped on clips). */
export function drawFooter(ctx, w, h, f) {
  const fh = Math.max(16, Math.round(h * 0.03));
  ctx.fillStyle = 'rgba(8,10,12,.72)'; ctx.fillRect(0, h - fh, w, fh);
  ctx.font = `${Math.round(fh * 0.62)}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.textBaseline = 'middle'; ctx.fillStyle = '#d8e2d0';
  ctx.textAlign = 'left'; ctx.fillText(f.left, fh * 0.4, h - fh / 2);
  ctx.textAlign = 'right'; ctx.fillText(f.right, w - fh * 0.4, h - fh / 2);
}

// The DOM HUD can't be read as pixels, so redraw what is showing over the game: panel backgrounds,
// each element's own text at its place in its colour and size, bars as outline plus fill, and HUD
// canvases (compass, minimap) copied as they are. SVG and CSS effects are left out.
const SKIP = new Set(['menu', 'loading', 'photo-flash', 'dead', 'mission-end']);
export function drawHud(ctx, root, box, sx, sy, gl) {
  ctx.save();
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const X = (v) => (v - box.left) * sx, Y = (v) => (v - box.top) * sy;
  const walk = (el) => {
    if (el.hidden || SKIP.has(el.id) || el === gl || el.tagName === 'SCRIPT' || el.tagName === 'svg') return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return;
    const r = el.getBoundingClientRect();
    const sized = r.width > 0 && r.height > 0;
    if (sized) {
      const x = X(r.left), y = Y(r.top), w = r.width * sx, h = r.height * sy;
      ctx.globalAlpha = +cs.opacity || 1;
      const bg = cs.backgroundColor;
      if (bg && !/rgba\(.*, 0\)$|transparent/.test(bg) && el !== document.body && el !== root) { ctx.fillStyle = bg; ctx.fillRect(x, y, w, h); }
      if (el.tagName === 'CANVAS') { try { ctx.drawImage(el, x, y, w, h); } catch { /* tainted or WebGL */ } ctx.globalAlpha = 1; return; }
      if (el.classList.contains('bar')) {
        const fill = el.querySelector('i');
        const pct = fill ? (parseFloat(fill.style.width) || 0) / 100 : 0;
        ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = sx; ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = fill ? getComputedStyle(fill).backgroundColor : '#ccc'; ctx.fillRect(x, y, w * pct, h);
        ctx.globalAlpha = 1; return;
      }
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
      if (own) {
        ctx.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * sy}px ${cs.fontFamily}`;
        ctx.fillStyle = cs.color; ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 2 * sx;
        // Text sits where the element's first text run does (padding in), centred when the box centres it.
        const pl = (parseFloat(cs.paddingLeft) || 0) * sx, pt = (parseFloat(cs.paddingTop) || 0) * sy;
        const center = cs.textAlign === 'center';
        ctx.textAlign = center ? 'center' : cs.textAlign === 'right' || cs.textAlign === 'end' ? 'right' : 'left';
        const tx = center ? x + w / 2 : ctx.textAlign === 'right' ? x + w - pl : x + pl;
        ctx.fillText(own, tx, y + pt, Math.max(8, w - pl));
        ctx.shadowBlur = 0; ctx.textAlign = 'left';
      }
      ctx.globalAlpha = 1;
    }
    for (const k of el.children) walk(k);
  };
  walk(root);
  ctx.restore();
}

/** The snapshot as a PNG with the bundle inside it. */
export async function encode(canvas, bundle) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('photo: the canvas gave no image');
  const png = addTextChunk(new Uint8Array(await blob.arrayBuffer()), BUNDLE_KEY, JSON.stringify(bundle));
  return new Blob([png], { type: 'image/png' });
}

/** Phones: the share sheet when it takes files. Elsewhere (or if sharing is cancelled): a download.
    also: more { blob, name } to hand over in the same go (the clip), since a tap allows one share sheet. */
export async function save(blob, name, { share = false, also = [] } = {}) {
  const all = [{ blob, name }, ...also];
  const files = typeof File === 'function' ? all.map((f) => new File([f.blob], f.name, { type: f.blob.type })) : null;
  if (share && files && navigator.canShare?.({ files })) {
    try { await navigator.share({ files, title: 'Iron Sparrow' }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  for (const f of all) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f.blob); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return 'saved';
}
