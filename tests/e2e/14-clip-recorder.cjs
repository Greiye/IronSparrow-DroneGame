// The clip recorder alone in a real browser at full speed (14-clips runs it inside the game, where a CI
// runner takes seconds a frame): a drawn canvas and a tone go in, and the saved file has to hold both,
// with the flash and the beep together. Then the same through MediaRecorder, without WebCodecs.
module.exports = async (t) => {
  const run = async (codecs) => {
    const ctx = await t.browser.newContext({ viewport: { width: 640, height: 360 } }), page = await ctx.newPage(), log = [];
    page.on('pageerror', (e) => log.push(e.message)); page.on('console', (m) => { if (/warn|error/.test(m.type())) log.push(m.text()); });
    await page.route('**/clip-recorder.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas id="c" width="640" height="360" style="width:640px;height:360px"></canvas>' }));
    if (!codecs) await page.addInitScript(() => { delete window.VideoEncoder; });
    await page.goto(new URL('clip-recorder.html', t.url).href);
    await page.mouse.click(100, 100); // sound needs a click first
    const r = await page.evaluate(async () => {
      const [{ Clips }, { initAudio, audioTap }] = await Promise.all([import('/src/ui/clip.js'), import('/src/core/audio.js')]);
      initAudio();
      const { ctx: ac, node } = audioTap(); await ac.resume();
      const osc = ac.createOscillator(), gain = ac.createGain(); osc.frequency.value = 660; gain.gain.value = 0; osc.connect(gain); gain.connect(node); osc.start();
      const cv = document.querySelector('#c'), g = cv.getContext('2d'), clips = new Clips(), t0 = performance.now();
      const flash = 4000; let lit = false;
      await new Promise((done) => {
        const f = (now) => {
          const s = now - t0, on = s > flash && s < flash + 500;
          if (on !== lit) { lit = on; gain.gain.value = on ? 0.8 : 0; }
          g.fillStyle = on ? '#fff' : '#234'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#c33'; g.fillRect((s / 10) % 600, 100, 40, 40);
          clips.frame(cv, now, { seconds: 10, footer: () => ({ left: 'left', right: 'right' }) });
          if (s < 7000) requestAnimationFrame(f); else done();
        };
        requestAnimationFrame(f);
      });
      const facts = { state: clips.state, fails: clips.fails, stats: { ...clips.stats }, held: clips.held, sound: clips.sound, ctxTime: ac.currentTime };
      const c = await clips.save({ ward: { seed: 1 } });
      if (!c) return facts;
      Object.assign(facts, { ext: c.ext, codec: c.codec, audio: c.audio, seconds: c.seconds, bytes: c.blob.size });
      // Where the beep starts, from the decoded sound.
      try {
        const buf = await ac.decodeAudioData(await c.blob.arrayBuffer()), d = buf.getChannelData(0);
        const i = d.findIndex((x) => Math.abs(x) > 0.05); facts.beep = i < 0 ? null : i / buf.sampleRate; facts.soundSeconds = buf.duration;
      } catch (e) { facts.beep = null; facts.decode = e.message; }
      // Where the flash starts, by stepping through the video.
      const el = document.createElement('video'); el.muted = true; el.src = URL.createObjectURL(c.blob);
      await new Promise((res, rej) => { el.onloadeddata = res; el.onerror = () => rej(new Error(el.error?.message || 'video error')); });
      const p = document.createElement('canvas'); p.width = 64; p.height = 36; const x = p.getContext('2d');
      const end = Math.min(facts.seconds || 7, 7);
      for (let s = 0.05; s < end; s += 0.1) {
        el.currentTime = s; await new Promise((res) => { el.onseeked = res; });
        x.drawImage(el, 0, 0, 64, 36); if (x.getImageData(2, 2, 1, 1).data[0] > 200) { facts.flash = s; break; }
      }
      return facts;
    });
    t.log(codecs ? 'WebCodecs' : 'MediaRecorder', JSON.stringify(r), log.join(' | '));
    await ctx.close();
    return r;
  };
  const a = await run(true);
  t.check(a.state === 'on' && a.fails === 0 && a.held > 4, 'the ring records at full speed', a);
  t.check(a.audio && a.beep != null, 'the sound is in the file', a);
  t.check(a.flash != null && Math.abs(a.flash - a.beep) < 0.25, 'the flash and the beep are together', { flash: a.flash, beep: a.beep });
  const b = await run(false);
  t.check(b.seconds > 4 && b.bytes > 2000 && b.flash != null, 'MediaRecorder gives a playable clip where WebCodecs is missing', b);
};
module.exports.timeout = 180;
