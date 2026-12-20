// Player profile: a character from the Greiye character maker (src/game/profile.js). A draft left by the
// web maker (same origin on Pages) shows up in Prepare → Falconer, names the pilot, carries a hand-edit
// tag, puts its face next to the name on the Field HUD, and is the body the player wears in the world.
module.exports = async (t) => {
  const { PartRegistry, createCharacter, serializeCharacter } = await import('@greiye/character-designer');
  const { placeholderRegistry } = await import('@greiye/character-designer/content/placeholder');
  const c = { ...createCharacter(new PartRegistry(placeholderRegistry)), name: 'Wren', stats: { str: 5, dex: 5, con: 5, int: 5, wis: 5, cha: 5, luck: 9 }, face: { expression: 'smug' } };
  // Edited by hand after export: still loads, tagged.
  const edited = serializeCharacter(c).replace('"Wren"', '"Wren Ashdown"');
  const { page, errors } = await t.open({ storage: { 'character-designer:current': edited } });
  const card = await page.evaluate(() => ({ name: document.querySelector('#pf-name').textContent, title: document.querySelector('#pf-title').textContent, edited: !document.querySelector('#pf-edited').hidden, pilot: document.querySelector('#pilot').value }));
  t.log(JSON.stringify(card));
  t.check(card.name === 'Wren Ashdown' && card.title === 'the Lucky' && card.edited && card.pilot === 'Wren Ashdown', 'profile card from the maker draft', card);
  await t.startGame(page);
  const hud = await page.evaluate(() => { const f = document.querySelector('#field-hud .fh-face'); return { face: !!f && !f.hidden, name: document.querySelector('#field-hud .fh-name')?.textContent }; });
  t.log(JSON.stringify(hud));
  t.check(hud.face && hud.name === 'Wren Ashdown the Lucky', 'HUD face and name', hud);
  // The character is worn in the world, not Kori.
  const body = await page.evaluate(() => { const m = window.__game.human.model; let n = 0; m.root.traverse((o) => { if (o.isMesh) n++; }); return { falconer: !!m.falconer, kori: !!m.kori, meshes: n }; });
  t.log(JSON.stringify(body));
  t.check(body.falconer && !body.kori && body.meshes > 10, 'player wears the character', body);
  t.noErrors(errors);
};
module.exports.timeout = 420;
