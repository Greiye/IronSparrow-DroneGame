/* Codex <-> lore bundle v1 (the shared lore file of Mike's Artheria apps: Tales of Artheria, the TTRPG
   Session Tool, MLLM-Texttale). Export turns the Codex (index.html #mp-wiki) and the Order's books into one
   player-safe .lore.json; import keeps another app's file as "Shared lore" in the Codex, GM notes dropped.
   Pure functions: no DOM, storage passed in. The UI is src/ui/loreShelf.js. */

import { stringify, validate, uniqueId, slugify, withoutGmNotes } from './loreBundle.js';

export const APP = 'iron-sparrow';
export const WORLD = { id: 'artheria', name: 'Artheria' };
export const EXPORT_NAME = `${APP}-${WORLD.id}.lore.json`;
export const SHARED_KEY = 'skydrone.sharedLore';
/** Largest lore file we keep, and all shared lore together (localStorage holds about 5 MB). */
export const MAX_FILE = 1_500_000;
export const MAX_TOTAL = 2_500_000;
const DYNAMIC = /id="wiki-(books|shared)"/; // sections the game fills in at run time

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', hellip: '…' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENTITIES[e.toLowerCase()] ?? m;
});
const inline = (h) => decode(h
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<(b|strong)>([\s\S]*?)<\/\1>/gi, '**$2**')
  .replace(/<(i|em)>([\s\S]*?)<\/\1>/gi, '*$2*')
  .replace(/<kbd>([\s\S]*?)<\/kbd>/gi, '`$1`')
  .replace(/<[^>]+>/g, ''))
  .replace(/\s+/g, ' ').trim();
const cells = (row) => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => inline(m[1]));

/** One Codex section's HTML as Markdown: paragraphs, and table rows as "- **A:** B". */
export function sectionMarkdown(html) {
  const out = [];
  const re = /<p[^>]*>([\s\S]*?)<\/p>|<table[^>]*>([\s\S]*?)<\/table>/gi;
  for (const m of html.matchAll(re)) {
    if (m[1] != null) { const t = inline(m[1]); if (t) out.push(t); continue; }
    const rows = [...m[2].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => cells(r[1])).filter((c) => c.length);
    out.push(rows.map((c) => (c.length > 1 ? `- **${c[0]}:** ${c.slice(1).join(' · ')}` : `**${c[0]}**`)).join('\n'));
  }
  return out.join('\n\n');
}

/** The Codex sections of index.html, in page order: [{ title, html }]. Run-time sections are left out. */
export function codexSections(indexHtml) {
  const start = indexHtml.indexOf('id="mp-wiki"');
  const end = indexHtml.indexOf('id="mp-slate"', start);
  if (start < 0) return [];
  const pane = indexHtml.slice(start, end < 0 ? undefined : end);
  return [...pane.matchAll(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi)]
    .filter((m) => !DYNAMIC.test(m[2]))
    .map((m) => ({ title: inline(m[1]), html: m[2] }));
}

const firstSentence = (md) => {
  const p = md.split('\n\n').find((x) => !x.startsWith('- ') && !x.startsWith('**'));
  if (!p) return ''; // a table-only section: no prose to sum up
  const plain = p.replace(/\*\*|\*|`/g, '');
  const s = (plain.match(/^.*?[.!?](\s|$)/) ?? [plain])[0].trim();
  return s.length > 300 ? `${s.slice(0, 297).trimEnd()}…` : s;
};

/**
 * The Codex and the books as a lore bundle v1 (player-safe: Iron Sparrow has no GM notes).
 * Sections are `lore` (category codex), the Machines of the Host table rows are `creature`, books are `lore`
 * (category book; a book's perk is game data, kept in ext.iron-sparrow).
 */
export function toLoreBundle({ indexHtml, books = [], now = new Date() }) {
  const taken = new Set();
  const entities = [];
  for (const s of codexSections(indexHtml)) {
    const body = sectionMarkdown(s.html);
    const id = uniqueId('lore', s.title, taken);
    const summary = firstSentence(body);
    entities.push({ id, kind: 'lore', name: s.title, category: 'codex', ...(summary ? { summary } : {}), body, tags: ['codex'],
      xref: { [APP]: `codex:${slugify(s.title)}` } });
    if (/^machines of the host$/i.test(s.title)) {
      for (const r of s.html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const [names, desc] = cells(r[1]);
        if (!names || !desc) continue;
        const [name, ...aliases] = names.split(/\s*·\s*/);
        entities.push({ id: uniqueId('creature', name, taken), kind: 'creature', name, ...(aliases.length ? { aliases } : {}),
          summary: desc, tags: ['iron-host', 'machine'], links: [{ to: id, rel: 'listed-in' }],
          xref: { [APP]: `machine:${slugify(names)}` } });
      }
    }
  }
  for (const b of books) {
    entities.push({ id: uniqueId('lore', b.title, taken), kind: 'lore', name: b.title, category: 'book', summary: b.kind, body: b.text,
      tags: ['book', 'relic'], xref: { [APP]: `book:${b.id}` }, ...(b.perk ? { ext: { [APP]: { perk: b.perk } } } : {}) });
  }
  return { format: 'lore-bundle', schemaVersion: 1, world: WORLD, exportedAt: now.toISOString(), source: { app: APP }, includesGmNotes: false, entities };
}

/** The export file: canonical text, checked against the v1 rules first. */
export function exportCodex(opts) {
  const bundle = toLoreBundle(opts);
  const v = validate(bundle, { strictRefs: true });
  if (!v.ok) throw new Error(`export is not a valid lore bundle: ${v.errors.slice(0, 3).map((e) => `${e.path} ${e.message}`).join('; ')}`);
  return { name: EXPORT_NAME, text: stringify(bundle), count: bundle.entities.length };
}

// ----- shared lore: other apps' files, kept in localStorage -----

const read = (storage) => { try { return JSON.parse(storage?.getItem(SHARED_KEY)) || []; } catch { return []; } };
const write = (storage, list) => storage?.setItem(SHARED_KEY, JSON.stringify(list));
const keyOf = (b) => `${b.source?.app ?? 'unknown'}:${b.world.id}`;

/** Shared lore libraries, newest import first: [{ key, app, world, file, importedAt, bundle }]. */
export const sharedLibraries = (storage = globalThis.localStorage) => read(storage);

/**
 * Keep another app's lore file. Returns { ok, key, count, replaced, warnings } or { ok: false, error }.
 * GM notes are dropped before anything is stored, and the game never shows them.
 */
export function importShared(text, { file = 'lore.json', storage = globalThis.localStorage, now = new Date() } = {}) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'The file is empty.' };
  if (text.length > MAX_FILE) return { ok: false, error: `The file is too big to keep here (${Math.round(text.length / 1000)} KB; the limit is ${MAX_FILE / 1000} KB).` };
  let raw;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'Not a JSON file.' }; }
  const v = validate(raw);
  if (!v.ok) return { ok: false, error: `Not a lore file: ${v.errors.slice(0, 3).map((e) => `${e.path || '/'} ${e.message}`).join('; ')}.` };
  if (raw.source?.app === APP) return { ok: false, error: 'That is this game\'s own Codex export; it is already here.' };
  const bundle = withoutGmNotes(raw);
  const key = keyOf(bundle);
  const before = read(storage);
  const list = before.filter((l) => l.key !== key);
  const entry = { key, app: bundle.source?.app ?? 'unknown', world: bundle.world, file: String(file).slice(0, 120), importedAt: now.toISOString(), bundle };
  const next = [entry, ...list];
  const size = JSON.stringify(next).length;
  if (size > MAX_TOTAL) return { ok: false, error: 'Not enough room for this file next to the shared lore you already keep. Remove one first.' };
  try { write(storage, next); } catch { return { ok: false, error: 'This browser would not store the file (private mode or full).' }; }
  return { ok: true, key, count: bundle.entities.length, replaced: list.length < before.length, warnings: v.warnings };
}

/** Forget one shared library. */
export function removeShared(key, storage = globalThis.localStorage) {
  const list = read(storage);
  const next = list.filter((l) => l.key !== key);
  if (next.length !== list.length) write(storage, next);
  return next.length !== list.length;
}
