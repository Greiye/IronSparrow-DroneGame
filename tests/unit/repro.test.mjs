// Repro links: a photo's bundle becomes a short link and back, and a hostile link can't carry anything else in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reproOf, readRepro, encodeRepro, decodeRepro, reproLink } from '../../src/core/repro.js';
import { scrub } from '../../src/core/bundle.js';

const bundle = (over = {}) => ({
  app: 'iron-sparrow', bundle: 1, version: '0.7.0', commit: '93172e2', side: 'human', mode: 'skirmish', net: 'solo',
  ward: { kind: 'arena', index: 2, seed: 123456789, size: 'large', span: 900, layout: 'grid', veg: 0.35, entry: 'west', mission: 'The Siege', time: 'night', road: 'ridge',
    missionCfg: { seed: 987654321, type: 'survive', params: { time: 300 }, time: 'night', dark: 'moon', mods: ['elite', 'swarm'] } },
  view: { control: 'drone', cam: 'chase', third: false, gimbal: 0.419, camera: { pos: [1, 2, 3], fov: 90 } },
  human: { pos: [12.34, 5.6, -78.9], yaw: 1.5, pitch: -0.25, hp: 80, alive: true },
  bot: { type: 'quad', pos: [20, 30.5, -60], yaw: -2, alive: true, lost: false },
  settings: { pilot: 'Testpilot Zed', netKind: 'peerjs', citySize: 'small', cityLayout: 'angled', veg: 80 },
  device: { ua: 'SecretBrowser/1.0' },
  ...over,
});

test('a bundle round-trips through a link', () => {
  const b = bundle(), link = reproLink(b, 'https://example.test/game/?from=x#y');
  assert.match(link, /^https:\/\/example\.test\/game\/\?repro=[\w-]+$/);
  assert.ok(link.length < 900, `short enough to paste: ${link.length}`);
  const r = decodeRepro(link.split('=')[1]);
  assert.deepEqual(r, reproOf(b));
  assert.deepEqual(r.ward, { index: 2, seed: 123456789, size: 'large', span: 900, layout: 'grid', veg: 0.35, entry: 'west' });
  assert.deepEqual(r.writ, { seed: 987654321, type: 'survive', params: { time: 300 }, time: 'night', dark: 'moon', mods: ['elite', 'swarm'] });
  assert.deepEqual(r.at, { pos: [12.34, 5.6, -78.9], yaw: 1.5, pitch: -0.25 });
  assert.deepEqual([r.control, r.cam, r.third, r.bird.pos], ['drone', 'chase', false, [20, 30.5, -60]]);
});

test('nothing personal gets into a link, even from an unscrubbed bundle', () => {
  const b = bundle({ pilotName: 'Testpilot Zed', room: 'ABCD', at: 'x' });
  b.ward.missionCfg.name = 'Testpilot Zed'; b.ward.missionCfg.params.name = 'Testpilot Zed'; b.human.name = 'Testpilot Zed';
  const json = JSON.stringify(decodeRepro(encodeRepro(reproOf(b))));
  for (const s of ['Testpilot', 'ABCD', 'SecretBrowser', 'peerjs']) assert.ok(!json.includes(s), s);
  assert.deepEqual(reproOf(scrub(bundle())), reproOf(bundle()), 'the scrub leaves every field a link needs');
});

test('a hostile link is clamped to known fields', () => {
  const r = readRepro({ v: 1, side: '<b>', mode: 7, evil: 1, ward: { seed: 5.4, size: 'planet', span: 9e9, layout: '../x', veg: -3, entry: 'up', index: 1e9 },
    writ: { seed: 1, type: 'recon', params: { n: 1e9, hold: 'x', __proto__: { a: 1 }, html: '<img>' }, time: '<img onerror=x>', mods: ['elite', 'elite', '<x>', 4] },
    at: { pos: [1e9, -1e9, 0], yaw: 1e6, pitch: 99 }, bird: { pos: [0, NaN, 0] }, control: 'drone', road: 'a b' });
  assert.deepEqual(r, { v: 1, from: { version: '', commit: '' }, side: 'human', mode: 'skirmish',
    ward: { index: 99, seed: 5, size: 'medium', span: 1500, layout: 'angled', veg: 0 },
    writ: { seed: 1, type: 'recon', params: { n: 60 }, time: 'day', dark: 'dark', mods: ['elite'] },
    at: { pos: [2000, -500, 0], yaw: r.at.yaw, pitch: 1.48 }, control: 'human', cam: 'fpv', third: true });
  assert.ok(Math.abs(r.at.yaw) <= 3.142);
});

test('broken payloads throw one readable error', () => {
  for (const s of ['', '%%%', 'bm90IGpzb24', btoa('{"v":2}'), btoa('[]'), btoa('null'), 'A'.repeat(5000), null, undefined, 42]) assert.throws(() => decodeRepro(s), /repro link is broken/, String(s).slice(0, 20));
});

test('photos from before the layout was saved fall back to their settings', () => {
  const b = bundle(); for (const k of ['kind', 'span', 'layout', 'veg', 'entry']) delete b.ward[k];
  delete b.human.pitch; delete b.view.cam; delete b.view.third; delete b.view.gimbal; delete b.bot.yaw;
  const r = reproOf(b);
  assert.deepEqual(r.ward, { index: 2, seed: 123456789, size: 'large', span: 0, layout: 'angled', veg: 0.8 });
  assert.deepEqual([r.at.pitch, r.bird.yaw, r.cam], [0, 0, 'fpv']);
});

test('no link for a building test, the real-world map or something that is not a bundle', () => {
  const t = bundle(); t.ward.missionCfg = { type: null, time: 'day', mods: [] };
  const g = bundle(); g.ward.kind = 'google';
  for (const b of [t, g, null, {}, bundle({ human: null })]) assert.equal(reproLink(b, 'https://x/'), null);
  assert.equal(reproOf(bundle({ bot: { pos: [1, 2, 3], alive: false } })).control, 'human', 'a downed Sparrow is not relaunched');
});
