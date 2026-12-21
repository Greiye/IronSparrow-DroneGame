/* Versions page data (src/ui/changelog.js): newest entry matches package.json, entries are well formed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHANGELOG, CREDITS, formatDate } from '../../src/ui/changelog.js';
import { versionsHTML, creditsHTML } from '../../src/ui/aboutView.js';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const semver = (v) => v.split('.').map(Number);
const cmp = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

test('newest changelog entry is the package.json version (bump both together)', () => {
  assert.equal(CHANGELOG[0].version, pkg.version);
});

test('entries run newest first, by version and date, with unique versions', () => {
  for (let i = 1; i < CHANGELOG.length; i++) {
    assert.ok(cmp(CHANGELOG[i - 1].version, CHANGELOG[i].version) > 0, `${CHANGELOG[i - 1].version} before ${CHANGELOG[i].version}`);
    assert.ok(CHANGELOG[i - 1].date >= CHANGELOG[i].date, `dates out of order at ${CHANGELOG[i].version}`);
  }
});

test('every entry has a title, a valid date and at least one item', () => {
  for (const v of CHANGELOG) {
    assert.match(v.version, /^\d+\.\d+\.\d+$/);
    assert.match(v.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(v.title && v.items.length, v.version);
    for (const it of v.items) { assert.ok(it.text); if (it.pr != null) assert.ok(Number.isInteger(it.pr) && it.pr > 0); }
  }
  assert.equal(formatDate('2026-12-20'), 'Dec 20, 2026');
});

test('credits: Mike directs, testers are the last block', () => {
  assert.deepEqual(CREDITS[0], { role: 'Directed by', names: ['Mike Go'] });
  assert.deepEqual(CREDITS.at(-1).names, ['CJ', 'Kuya Rev']);
  assert.match(creditsHTML(), /Kuya Rev/);
});

test('versions HTML marks the current version and escapes text', () => {
  const html = versionsHTML('0.1.0', [{ version: '0.1.0', date: '2026-12-01', title: 'A <b>', items: [{ text: 'x & y', pr: 1 }] }]);
  assert.match(html, /current/);
  assert.match(html, /A &lt;b&gt;/);
  assert.match(html, /x &amp; y/);
  assert.match(html, /pull\/1"/);
});
