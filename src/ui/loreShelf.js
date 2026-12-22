/* Shared lore in the Codex (main menu > Codex > Shared lore): export this Codex as a lore file, import other
   Artheria apps' lore files, read them, remove them. Logic is in src/lore/codexLore.js. Mike 2026-12-22:
   one shared lore file format across Tales of Artheria, Iron Sparrow and the TTRPG Session Tool. */

import { BOOKS } from '../game/relics.js';
import { exportCodex, importShared, removeShared, sharedLibraries } from '../lore/codexLore.js';
import { formatDate } from './changelog.js';

const APP_NAMES = { 'tavern-screen': 'the TTRPG Session Tool', texttale: 'MLLM-Texttale', 'artheria-3d': 'Tales of Artheria', 'lore-repo': 'the lore repo' };
const SHOWN = 300; // entries listed per library; the rest are counted
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Bold and italic after escaping, so nothing from the file becomes markup.
const md = (s) => esc(s).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\*([^*\n]+)\*/g, '<i>$1</i>');
const paras = (s) => String(s ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${md(p).replace(/\n/g, '<br>')}</p>`).join('');

/**
 * The shelf's HTML. Entries are plain paragraphs, never <details>, so the Codex export (which reads the
 * <details> sections of the pane) can never pick shared lore back up as this game's own.
 */
export function sharedHTML(libs) {
  if (!libs.length) return '<p class="hint">No shared lore yet. Export lore from another Artheria app and import the .lore.json file here.</p>';
  return libs.map((l) => {
    const ents = l.bundle.entities;
    const list = ents.slice(0, SHOWN).map((e) => `<div class="lore-entry"><p><b>${esc(e.name)}</b> <small>· ${esc(e.kind)}${e.aliases?.length ? `, also ${esc(e.aliases.join(', '))}` : ''}</small></p>${e.summary ? `<p><i>${md(e.summary)}</i></p>` : ''}${paras(e.body)}</div>`).join('');
    return `<div class="lore-lib"><p><b>From ${esc(APP_NAMES[l.app] ?? l.app)}</b> <small>· ${esc(l.world.name)} · ${ents.length} entr${ents.length === 1 ? 'y' : 'ies'} · ${esc(l.file)}, ${esc(formatDate(l.importedAt.slice(0, 10)))}</small>
      <button type="button" class="ghost" data-lore-rm="${esc(l.key)}">Remove</button></p>
      <div class="lore-entries">${list}${ents.length > SHOWN ? `<p class="hint">…and ${ents.length - SHOWN} more.</p>` : ''}</div></div>`;
  }).join('');
}

export function mountLoreShelf(doc = document) {
  const box = doc.getElementById('wiki-shared');
  const hint = doc.getElementById('lore-hint');
  const file = doc.getElementById('lore-file');
  if (!box || !file) return;
  const say = (t, err = false) => { if (hint) { hint.textContent = t; hint.classList.toggle('err', err); } };
  const render = () => { box.innerHTML = sharedHTML(sharedLibraries()); };

  doc.getElementById('btn-lore-export')?.addEventListener('click', () => {
    try {
      const pane = doc.getElementById('mp-wiki');
      const out = exportCodex({ indexHtml: pane ? pane.outerHTML : '', books: BOOKS });
      const a = doc.createElement('a');
      a.href = URL.createObjectURL(new Blob([out.text], { type: 'application/json' }));
      a.download = out.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      say(`Saved ${out.name} (${out.count} entries).`);
    } catch (e) { say(`Export failed: ${e.message}`, true); }
  });
  doc.getElementById('btn-lore-import')?.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    const r = importShared(await f.text(), { file: f.name });
    if (!r.ok) return say(r.error, true);
    render();
    say(`${r.replaced ? 'Updated' : 'Added'} ${r.count} entries from ${f.name}.${r.warnings.length ? ` ${r.warnings.length} warning(s).` : ''}`);
  });
  box.addEventListener('click', (ev) => {
    const key = ev.target.closest?.('[data-lore-rm]')?.dataset.loreRm;
    if (key && removeShared(key)) { render(); say('Removed.'); }
  });
  render();
}
