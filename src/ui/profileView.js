/* Prepare → Falconer → Character: the player's profile card (face, name, epithet, stats), import /
   export / clear, and the character maker in an overlay (a lazy chunk: three.js preview + editor).
   Also draws the face for the Field HUD. Data and rules live in src/game/profile.js. */
// Placeholder content is small and already in the main chunk (profile.js uses its registry).
import { drawFace, faceThumbnails, placeholderPack2D, placeholderPersonality } from '@greiye/character-designer/content/placeholder';
// The 3D pack is in the main chunk anyway: the in-game Falconer is built from it (game/falconer.js).
import { placeholderPackThree } from '@greiye/character-designer/content/placeholder/three';
import { loadProfile, saveProfile, clearProfile, serializeProfile, readProfile, callsign, epithet, statLine, registry, STATS, EXPRESSIONS, MAKER_KEY, MAKER_URL } from '../game/profile.js';

// Decoded paint layers, by data URL.
const paints = new Map();
function paintOf(character, redraw) {
  const src = character?.face?.paint;
  if (!src) return null;
  let p = paints.get(src);
  if (!p) {
    p = { img: new Image(), ok: false, waiting: [] };
    paints.set(src, p);
    p.img.onload = () => { p.ok = true; for (const f of p.waiting.splice(0)) f(); };
    p.img.src = src;
  }
  if (p.ok) return p.img;
  if (redraw) p.waiting.push(redraw);
  return null;
}

/** Draws the character's face (skin, decals, paint) into a square canvas. */
export function drawPortrait(canvas, character, expression) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!character) return;
  const paint = paintOf(character, () => drawPortrait(canvas, character, expression));
  drawFace(ctx, character, { expression, paint, background: true });
}

export class ProfileCard {
  /** onApply(profile|null) runs whenever the profile changes (main.js renames the pilot, etc.). */
  constructor(root, { onApply }) {
    this.root = root; this.onApply = onApply;
    const $ = (s) => root.querySelector(s);
    this.face = $('#pf-face'); this.nameEl = $('#pf-name'); this.titleEl = $('#pf-title');
    this.statsEl = $('#pf-stats'); this.tag = $('#pf-edited'); this.hint = $('#pf-hint'); this.file = $('#pf-file');
    $('#btn-maker').addEventListener('click', () => this.openMaker());
    $('#btn-pf-import').addEventListener('click', () => this.file.click());
    $('#btn-pf-export').addEventListener('click', () => this.exportFile());
    $('#btn-pf-clear').addEventListener('click', () => { clearProfile(); this.refresh('Cleared. Your Falconer goes without a face.'); });
    this.file.addEventListener('change', async () => {
      const f = this.file.files?.[0]; this.file.value = '';
      if (f) this.useText(await f.text());
    });
    // Drop a character file on the card.
    root.addEventListener('dragover', (e) => { e.preventDefault(); });
    root.addEventListener('drop', async (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) this.useText(await f.text()); });
    this.refresh();
  }

  useText(text, note) {
    try {
      const r = saveProfile(text);
      this.refresh(note || (r.warnings.length ? `Loaded with notes: ${r.warnings.join('; ')}` : `${r.character.name} is your Falconer.`), true);
    } catch (e) { this.say(`Not a character file: ${e.message || e}`, true); }
  }

  refresh(note, rename = false) {
    const p = this.profile = loadProfile();
    const c = p?.character;
    drawPortrait(this.face, c);
    this.face.hidden = !c;
    this.nameEl.textContent = c ? c.name : 'No character';
    this.titleEl.textContent = c ? epithet(c) : '';
    this.statsEl.textContent = c?.stats ? statLine(c) : '';
    this.tag.hidden = p?.integrity !== 'modified';
    this.root.querySelector('#btn-pf-export').disabled = !c;
    this.root.querySelector('#btn-pf-clear').disabled = !c;
    this.say(note || (p?.source === 'maker' ? 'From the character maker on this browser.' : c ? '' : `Make one in the maker, or import a character file from ${MAKER_URL.replace('https://', '')}.`));
    this.onApply?.(p, rename);
  }

  say(t, err = false) { this.hint.textContent = t; this.hint.classList.toggle('err', err); }

  exportFile() {
    const c = this.profile?.character;
    if (!c) return;
    // Hand back the file as stored, so a hand-edited one stays tagged.
    const text = this.profile.text || serializeProfile(c);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `${callsign(c).replace(/[^\w-]+/g, '_')}.character.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async openMaker() {
    const ov = document.getElementById('maker');
    ov.hidden = false;
    const host = ov.querySelector('.mk-host');
    if (!this.designer) {
      host.textContent = 'Loading the maker…';
      const [{ Designer }, { Layered2DRenderer }] = await Promise.all([
        import('@greiye/character-designer/ui'),
        import('@greiye/character-designer/renderer-2d'),
      ]);
      host.textContent = '';
      this.designer = new Designer(host, {
        registry,
        thumbnails: faceThumbnails(new Layered2DRenderer(registry, placeholderPack2D)),
        personality: placeholderPersonality,
        stats: STATS,
        face: { expressions: EXPRESSIONS, draw: drawFace },
        storageKey: MAKER_KEY, // the same draft the web maker keeps
        download: true,
        renderers: [
          { id: 'three', label: '3D', create: async () => {
            const { ThreeRenderer } = await import('@greiye/character-designer/renderer-three');
            return new ThreeRenderer(registry, placeholderPackThree);
          } },
          { id: '2d', label: '2D', create: () => new Layered2DRenderer(registry, placeholderPack2D) },
        ],
      });
      ov.querySelector('#btn-mk-use').addEventListener('click', () => { this.useText(serializeProfile(this.designer.store.get())); ov.hidden = true; });
      ov.querySelector('#btn-mk-close').addEventListener('click', () => { ov.hidden = true; });
    }
    // Open on the Falconer in use (a fresh copy, so Cancel leaves it untouched).
    if (this.profile?.character) this.designer.store.set(readProfile(this.profile.text || serializeProfile(this.profile.character)).character);
  }
}
