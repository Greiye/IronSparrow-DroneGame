/* Codex <-> lore bundle v1 (src/lore/codexLore.js, src/ui/loreShelf.js): the export is a valid, stable,
   player-safe lore file; imports keep other apps' lore without GM notes and never this game's own. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, parse, stringify } from '../../src/lore/loreBundle.js';
import { APP, EXPORT_NAME, MAX_FILE, codexSections, exportCodex, importShared, removeShared, sectionMarkdown, sharedLibraries, toLoreBundle } from '../../src/lore/codexLore.js';
import { BOOKS } from '../../src/game/relics.js';
import { sharedHTML } from '../../src/ui/loreShelf.js';

const indexHtml = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const NOW = new Date('2026-12-22T03:00:00.000Z');
const tavern = (extra = {}) => JSON.stringify({
  format: 'lore-bundle', schemaVersion: 1, world: { id: 'artheria', name: 'Artheria' }, source: { app: 'tavern-screen' },
  exportedAt: NOW.toISOString(), includesGmNotes: true,
  entities: [
    { id: 'character.ada-wren', kind: 'character', name: 'Ada Wren', summary: 'First Falconer.', body: 'Flew from a **cold cellar**.\n\nDead within a year.', gmNotes: 'SECRET: she lived', role: 'Falconer' },
    { id: 'location.saltmarch', kind: 'location', name: 'Saltmarch <script>', gmNotes: 'hidden vault' },
  ],
  ...extra,
});

beforeEach(() => localStorage.clear());

test('the Codex exports as one valid lore file, named like the other apps\' exports', () => {
  const out = exportCodex({ indexHtml, books: BOOKS, now: NOW });
  assert.equal(out.name, EXPORT_NAME);
  assert.equal(out.name, 'iron-sparrow-artheria.lore.json');
  const b = parse(out.text, { strictRefs: true });
  assert.equal(b.source.app, APP);
  assert.equal(b.world.id, 'artheria');
  assert.equal(b.includesGmNotes, false);
  assert.equal(b.exportedAt, NOW.toISOString());
  assert.ok(b.entities.every((e) => !('gmNotes' in e)));
  assert.equal(out.count, b.entities.length);
  // Every static section, every book and every machine, each with its Iron Sparrow id.
  const ids = new Set(b.entities.map((e) => e.id));
  for (const id of ['lore.the-unending-burgh', 'lore.the-chronicle', 'lore.the-song', 'lore.machines-of-the-host', 'lore.words-of-the-burgh',
    'creature.ironclad', 'creature.iron-margrave', 'creature.wyvern']) assert.ok(ids.has(id), id);
  assert.equal(b.entities.filter((e) => e.category === 'book').length, BOOKS.length);
  assert.ok(b.entities.every((e) => /^(codex|book|machine):/.test(e.xref?.[APP])));
  assert.ok(!ids.has('lore.recovered-books') && !ids.has('lore.shared-lore'), 'run-time sections stay out');
  assert.deepEqual(b.entities.find((e) => e.id === 'creature.wyvern').aliases, ['Hornet']);
  assert.equal(b.entities.find((e) => e.xref[APP] === 'book:psalter').ext[APP].perk, BOOKS[0].perk);
});

test('the export is canonical: same Codex, same bytes', () => {
  const a = exportCodex({ indexHtml, books: BOOKS, now: NOW }).text;
  assert.equal(exportCodex({ indexHtml, books: BOOKS, now: NOW }).text, a);
  assert.equal(stringify(JSON.parse(a)), a);
});

test('Codex HTML becomes Markdown: bold, italics, table rows', () => {
  assert.equal(sectionMarkdown('<p>The <b>Song</b> is <i>thin</i> &amp; old.</p><table><tr><td>The hood</td><td>FPV goggles</td></tr></table>'),
    'The **Song** is *thin* & old.\n\n- **The hood:** FPV goggles');
  const titles = codexSections(indexHtml).map((s) => s.title);
  assert.equal(titles[0], 'The Unending Burgh');
  assert.ok(!titles.includes('Recovered books') && !titles.includes('Shared lore'));
});

test('imported lore never comes back out in the Codex export', () => {
  assert.ok(importShared(tavern(), { file: 'tavern.lore.json', now: NOW }).ok);
  const shelf = sharedHTML(sharedLibraries());
  const live = indexHtml.replace('<div id="wiki-shared"></div>', `<div id="wiki-shared">${shelf}</div>`);
  assert.equal(toLoreBundle({ indexHtml: live, books: BOOKS, now: NOW }).entities.length,
    toLoreBundle({ indexHtml, books: BOOKS, now: NOW }).entities.length);
});

test('import keeps another app\'s lore without its GM notes, and replaces it on re-import', () => {
  const r = importShared(tavern(), { file: 'tavern-screen-artheria.lore.json', now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.count, 2);
  assert.equal(r.replaced, false);
  assert.doesNotMatch(localStorage.getItem('skydrone.sharedLore'), /SECRET|hidden vault/);
  const [lib] = sharedLibraries();
  assert.equal(lib.app, 'tavern-screen');
  assert.equal(lib.bundle.includesGmNotes, false);
  assert.ok(validate(lib.bundle).ok);
  assert.equal(importShared(tavern(), { now: NOW }).replaced, true);
  assert.equal(sharedLibraries().length, 1);
  assert.equal(removeShared(lib.key), true);
  assert.deepEqual(sharedLibraries(), []);
});

test('import refuses this game\'s own export, bad files and oversized files', () => {
  const own = exportCodex({ indexHtml, books: BOOKS, now: NOW }).text;
  assert.match(importShared(own).error, /own Codex export/);
  assert.match(importShared('not json').error, /Not a JSON file/);
  assert.match(importShared('').error, /empty/);
  assert.match(importShared(JSON.stringify({ format: 'lore-bundle', schemaVersion: 2, world: { id: 'x', name: 'X' }, entities: [] })).error, /Not a lore file/);
  assert.match(importShared('x'.repeat(MAX_FILE + 1)).error, /too big/);
  assert.deepEqual(sharedLibraries(), []);
});

test('the shelf escapes everything from the file and shows no GM notes', () => {
  importShared(tavern(), { file: 'a<b>.json', now: NOW });
  const html = sharedHTML(sharedLibraries());
  assert.match(html, /From the TTRPG Session Tool/);
  assert.match(html, /Saltmarch &lt;script&gt;/);
  assert.match(html, /a&lt;b&gt;\.json/);
  assert.match(html, /Flew from a <b>cold cellar<\/b>\./);
  assert.doesNotMatch(html, /SECRET|hidden vault|<script>|<details/);
  assert.match(sharedHTML([]), /No shared lore yet/);
});
