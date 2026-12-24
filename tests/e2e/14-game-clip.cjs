// Game-time clips (window.__clock + t.gameClip): with the clock held, frames advance only when stepped,
// each step is exactly 1/fps of game time however slow the renderer is, the grabs make an MP4 whose
// length is game time (not wall time) and a GIF, and releasing hands the loop back to the display.
const fs = require('node:fs');

module.exports = async (t) => {
  const M = await import('mediabunny');
  const { page, errors } = await t.open({ viewport: { width: 640, height: 360 } });
  await t.startGame(page);
  await page.evaluate(() => { const h = window.__game.human; h.hp = h.maxHp = 1e6; });

  // Held: wall time passes, game time doesn't. Stepped: exactly n × dt.
  const a = await page.evaluate(async () => {
    const c = window.__clock, g = window.__game;
    c.hold(); const s0 = g.simTime;
    await new Promise((r) => setTimeout(r, 1500));
    const idle = g.simTime - s0;
    c.step(30, 1000 / 30);
    return { idle, stepped: g.simTime - s0 - idle };
  });
  t.check(a.idle === 0, 'a held clock runs no frames on its own', a);
  t.check(Math.abs(a.stepped - 1) < 1e-6, '30 steps of 1/30 s are one game second', a);

  // Walking forward through the clip: the frames have to change, and the files have to be real.
  const r = await t.gameClip(page, '14-game-clip', {
    seconds: 1.5, fps: 10,
    during: async (pg, i) => { if (i === 0) await pg.keyboard.down('KeyW'); },
  });
  await page.keyboard.up('KeyW');
  t.log('gameClip', { frames: r.frames, gameSeconds: r.gameSeconds, wallSeconds: r.wallSeconds, mp4: r.mp4, gif: r.gif, err: r.ffmpegError });
  t.check(r.frames === 15, 'one grab per game frame', r.frames);
  const jpgs = fs.readdirSync(r.dir).sort().map((f) => fs.readFileSync(`${r.dir}/${f}`));
  t.check(jpgs.length === 15 && jpgs.every((b) => b[0] === 0xff && b[1] === 0xd8), 'frames are JPEGs', jpgs.length);
  t.check(!jpgs[0].equals(jpgs[14]), 'the picture moves over the clip');
  t.check(r.mp4 && r.gif, 'ffmpeg made the MP4 and the GIF', r.ffmpegError);
  if (r.mp4) {
    const inp = new M.Input({ formats: M.ALL_FORMATS, source: new M.BufferSource(fs.readFileSync(r.mp4)) });
    const v = await inp.getPrimaryVideoTrack(), secs = await inp.computeDuration();
    t.check(Math.abs(secs - 1.5) < 0.15 && v.displayWidth >= 320, 'the MP4 lasts the game time (render size, which dynamic resolution may lower)', { secs, w: v.displayWidth, h: v.displayHeight });
    t.check(fs.readFileSync(r.gif).subarray(0, 3).toString() === 'GIF' && fs.statSync(r.gif).size < 3e6, 'the GIF is a GIF and small', fs.statSync(r.gif).size);
  }

  // Released: the display drives frames again.
  const resumed = await page.evaluate(async () => {
    const g = window.__game, s0 = g.simTime;
    await new Promise((res) => setTimeout(res, 2500));
    return { held: window.__clock.held, ran: g.simTime - s0 };
  });
  t.check(!resumed.held && resumed.ran > 0, 'after the clip the game runs on its own again', resumed);
  t.noErrors(errors);
};
