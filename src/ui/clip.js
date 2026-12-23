/* Rolling clips (docs/BACKLOG.md, planned item 6, phase 3): when the option is on, the last 10, 15 or
   30 seconds are kept as encoded video in memory, and the photo input saves them next to the photo.
   WebCodecs does the encoding off the main thread into a ring (src/core/clipRing.js); mediabunny
   (src/ui/clipMux.js, loaded only once clips are on) writes the MP4 or WebM. Browsers without WebCodecs get two staggered
   MediaRecorders instead. Performance first: a capped size, 30 fps at most, frames are skipped when the
   encoder falls behind, 15 fps when the copy itself is slow, and nothing runs while the option is off. */
import { ClipRing, ClipClock, SoundClock, clipSize } from '../core/clipRing.js';
import { audioTap } from '../core/audio.js';
import { drawFooter, drawHud } from './photo.js';

const VIDEO = [
  { mux: 'avc', codec: 'avc1.4d401f', ext: 'mp4', extra: { avc: { format: 'avc' } } },
  { mux: 'avc', codec: 'avc1.42e01f', ext: 'mp4', extra: { avc: { format: 'avc' } } },
  { mux: 'vp9', codec: 'vp09.00.31.08', ext: 'webm' },
  { mux: 'vp8', codec: 'vp8', ext: 'webm' },
];
const AUDIO = { mp4: [{ mux: 'aac', codec: 'mp4a.40.2' }, { mux: 'opus', codec: 'opus' }], webm: [{ mux: 'opus', codec: 'opus' }] };
const KEY_US = 1e6;
let muxer = null;
const loadMuxer = () => (muxer ||= import('./clipMux.js').catch((e) => { muxer = null; throw e; }));

// Hands the game's mix to the main thread in blocks of 2048 frames. It outputs silence.
const TAP = `registerProcessor('clip-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; this.b = new Float32Array(4096); }
  process([inp]) {
    const l = inp[0], r = inp[1] || l;
    const k = l ? l.length : 128;
    if (l) { this.b.set(l, this.n); this.b.set(r, 2048 + this.n); } else { this.b.fill(0, this.n, this.n + k); this.b.fill(0, 2048 + this.n, 2048 + this.n + k); }
    if ((this.n += k) >= 2048) { this.port.postMessage({ b: this.b, end: currentTime + k / sampleRate }, [this.b.buffer]); this.b = new Float32Array(4096); this.n = 0; }
    return true;
  }
})`;

async function pickVideo(w, h, bitrate, fps) {
  if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return null;
  for (const hw of ['prefer-hardware', 'no-preference']) {
    for (const v of VIDEO) {
      const config = { codec: v.codec, width: w, height: h, bitrate, framerate: fps, latencyMode: 'realtime', hardwareAcceleration: hw, ...v.extra };
      try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { ...v, config, hw: hw === 'prefer-hardware' }; } catch { /* next */ }
    }
  }
  return null;
}

export class Clips {
  constructor() { this.state = 'off'; this.fails = 0; this.stats = { frames: 0, skipped: 0, ms: 0 }; }

  get on() { return this.state !== 'off'; }
  /** Where the sound stands, for tests: the audio context's state, the tap and the blocks kept. */
  get sound() { return { ctx: audioTap()?.ctx.state || null, tap: !!this.tap, codec: this.audioPick?.codec || null, time: audioTap()?.ctx.currentTime, enc: this.audio?.state, ...this.blocks, kept: this.ring?.audio.length || 0 }; }
  /** Seconds a save would give now. */
  get held() { return this.rec ? this.rec.seconds() : this.ring?.seconds || 0; }

  /** End of every rendered frame while the option is on. `footer()` gives { left, right }; `ward` changing redraws it. */
  frame(gl, now, { seconds = 15, long = 1280, hud = null, ward = null, footer }) {
    if (this.state === 'failed') return;
    // A resize, a turned phone or another length starts over: one encoder has one size. Asked once a
    // second, since reading an element's size can force a layout.
    if (!this.key || now - this.sizeAt > 1000) {
      const size = clipSize(gl.clientWidth || gl.width, gl.clientHeight || gl.height, long), key = `${size.w}x${size.h}/${seconds}`;
      if (key !== this.key) { this.stop(); this.key = key; this.seconds = seconds; this.size = size; }
      this.sizeAt = now;
    }
    if (this.state === 'off') { this.start(); return; }
    if (this.state === 'starting') return;
    const iv = 1000 / (this.stats.ms > 4 ? 15 : 30);
    if (now < this.next - 3) return;
    this.next = now - this.next > iv ? now + iv : this.next + iv;
    if (this.video && this.video.encodeQueueSize > 2) { this.stats.skipped++; return; }
    const t0 = performance.now(), ts = this.clock.tick(now), { w, h } = this.size, ctx = this.ctx;
    ctx.drawImage(gl, 0, 0, w, h);
    if (hud) {
      // Reading the HUD's layout is the dear part, so it is redrawn four times a second.
      if (!(now - this.hudAt < 250)) {
        this.hudAt = now;
        const o = this.hudCtx ||= canvas(w, h).getContext('2d');
        o.clearRect(0, 0, w, h);
        drawHud(o, hud, gl.getBoundingClientRect(), w / gl.clientWidth, h / gl.clientHeight, gl);
      }
      ctx.drawImage(this.hudCtx.canvas, 0, 0);
    }
    if (!this.foot || this.ward !== ward) { this.ward = ward; this.foot = canvas(w, h); drawFooter(this.foot.getContext('2d'), w, h, footer()); }
    ctx.drawImage(this.foot, 0, 0);
    if (this.video) {
      const f = new VideoFrame(this.canvas, { timestamp: ts });
      const keyFrame = this.keyAt == null || ts - this.keyAt >= KEY_US;
      if (keyFrame) this.keyAt = ts;
      try { this.video.encode(f, { keyFrame }); } finally { f.close(); }
    } else this.rec.tick(now);
    this.stats.frames++;
    this.stats.ms += (performance.now() - t0 - this.stats.ms) * (this.stats.frames < 20 ? 0.3 : 0.05);
  }

  /** Paused, hidden or between wards: the clip skips that time. */
  hold(now = performance.now()) { if (this.state === 'on') { this.clock.hold(now); this.rec?.pause(); } }

  async start() {
    this.state = 'starting';
    const run = this.run = {}, { w, h } = this.size, live = () => this.run === run;
    this.canvas = canvas(w, h); this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.clock = new ClipClock(); this.next = 0; this.hudAt = -1e9; this.keyAt = null; this.foot = null; this.hudCtx = null;
    this.stats = { frames: 0, skipped: 0, ms: 0 };
    try {
      const pick = this.fails < 3 ? await pickVideo(w, h, Math.round(w * h * 30 * 0.17), 30) : null;
      if (!live()) return;
      if (pick) {
        await loadMuxer();
        if (!live()) return;
        const ring = this.ring = new ClipRing(this.seconds);
        this.pick = pick; this.videoMeta = null; this.audioMeta = null;
        this.video = new VideoEncoder({
          output: (c, meta) => { if (live()) { if (meta?.decoderConfig) this.videoMeta = meta; ring.addVideo(chunk(c)); } },
          error: (e) => { if (live()) this.fail(e); },
        });
        this.video.configure(pick.config);
        // Sound joins when it is ready: a suspended or missing audio device must not hold up the picture.
        this.startAudio(run, ring).catch((e) => console.warn('clip audio', e));
      } else {
        this.rec = recorders(this.canvas, this.seconds);
        if (!this.rec) throw new Error('this browser cannot record');
      }
      if (live()) this.state = 'on';
    } catch (e) {
      if (!live()) return;
      console.warn('clip', e);
      const more = this.fails < 3; // the encoder path failed: the next frame tries the recorders
      this.fails = 3; this.stop();
      if (!more) { this.state = 'failed'; this.onfail?.(); }
    }
  }

  async startAudio(run, ring) {
    const tap = audioTap();
    if (!tap || typeof AudioEncoder !== 'function' || !tap.ctx.audioWorklet) return;
    const rate = tap.ctx.sampleRate;
    let pick = null;
    for (const a of AUDIO[this.pick.ext]) {
      const config = { codec: a.codec, sampleRate: rate, numberOfChannels: 2, bitrate: 128000 };
      try { if ((await AudioEncoder.isConfigSupported(config)).supported) { pick = { ...a, config }; break; } } catch { /* next */ }
    }
    if (!pick) return;
    if (!tap.ctx._clipTap) {
      const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
      tap.ctx._clipTap = tap.ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    }
    await tap.ctx._clipTap;
    if (this.run !== run) return;
    const enc = this.audio = new AudioEncoder({
      output: (c, meta) => { if (this.run === run) { if (meta?.decoderConfig) this.audioMeta = meta; ring.addAudio(chunk(c)); } },
      error: (e) => console.warn('clip audio', e),
    });
    enc.configure(pick.config); this.audioPick = pick;
    const node = new AudioWorkletNode(tap.ctx, 'clip-tap', { channelCount: 2, channelCountMode: 'explicit' });
    tap.node.connect(node); node.connect(tap.ctx.destination);
    const when = new SoundClock(this.clock, 2048, rate);
    this.blocks = { heard: 0, placed: 0 };
    node.port.onmessage = ({ data: { b, end } }) => {
      const timestamp = when.place(end, performance.now());
      this.blocks.heard++;
      if (timestamp == null || enc.state !== 'configured') return;
      this.blocks.placed++;
      const d = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: 2048, numberOfChannels: 2, timestamp, data: b });
      enc.encode(d); d.close();
    };
    this.tap = { off() { node.port.onmessage = null; try { tap.node.disconnect(node); node.disconnect(); } catch { /* already gone */ } } };
  }

  fail(e) { // a driver reset, or the browser took the encoder back from a hidden tab: start again, three times
    console.warn('clip encoder', e); this.fails++; this.stop();
  }

  stop() {
    this.run = null; this.state = 'off';
    this.tap?.off(); this.rec?.stop();
    for (const c of [this.video, this.audio]) if (c && c.state !== 'closed') try { c.close(); } catch { /* closing */ }
    this.tap = this.rec = this.video = this.audio = this.audioPick = this.ring = this.canvas = this.ctx = this.foot = this.hudCtx = null;
    this.key = null;
  }

  /** The clip so far as { blob, ext, seconds, codec }, or null when there is under half a second. Recording goes on. */
  async save(bundle) {
    if (this.state !== 'on') return null;
    if (this.rec) return this.rec.take();
    const { ring, video, audio, pick, audioPick } = this;
    this.step = 'video';
    await video.flush();
    this.step = 'audio';
    if (audio?.state === 'configured' && this.blocks.placed) await Promise.race([audio.flush().catch(() => {}), new Promise((r) => { setTimeout(r, 1000); })]); // late sound never holds up the file
    this.step = 'mux';
    if (ring.seconds < 0.5 || !this.videoMeta) return null;
    const parts = ring.take(), seconds = ring.seconds, videoMeta = this.videoMeta, audioMeta = this.audioMeta;
    const { mux } = await loadMuxer(), a = audioMeta && parts.some((p) => p.track === 'audio') ? { codec: audioPick.mux, meta: audioMeta } : null;
    const blob = await mux(parts, { ext: pick.ext, video: { codec: pick.mux, meta: videoMeta }, audio: a, comment: bundle ? JSON.stringify(bundle) : '' });
    this.step = 'done';
    return { blob, ext: pick.ext, seconds, codec: pick.codec, audio: a ? audioPick.codec : null };
  }
}

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function chunk(c) { const data = new Uint8Array(c.byteLength); c.copyTo(data); return { data, key: c.type === 'key', ts: c.timestamp, dur: c.duration || 0 }; }

/* No WebCodecs: a MediaRecorder can't drop its start, so two run half a turn apart and each starts
   over after 2N seconds. The older one always holds the last N to 2N seconds (less early on). */
function recorders(cv, seconds) {
  if (typeof MediaRecorder !== 'function' || !cv.captureStream) return null;
  const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!type) return null;
  const stream = cv.captureStream(30), tap = audioTap();
  let dest = null;
  if (tap) { dest = tap.ctx.createMediaStreamDestination(); tap.node.connect(dest); for (const t of dest.stream.getAudioTracks()) stream.addTrack(t); }
  const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm', N = seconds * 1000;
  const make = () => {
    const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4e6 }), got = [];
    r.ondataavailable = (e) => { if (e.data.size) got.push(e.data); };
    r.start(); return { r, got, ms: 0 };
  };
  const end = (s) => new Promise((res) => { if (s.r.state === 'inactive') { res(); return; } s.r.onstop = res; s.r.stop(); });
  let list = [make()], last = null;
  return {
    seconds: () => list[0].ms / 1000,
    tick(now) {
      const dt = last == null ? 0 : Math.min(3000, now - last); last = now;
      for (const s of list) { if (s.r.state === 'paused') s.r.resume(); s.ms += dt; }
      if (list[0].ms >= 2 * N) end(list.shift());
      if (list.length < 2 && list[0].ms >= N) list.push(make());
    },
    pause() { last = null; for (const s of list) if (s.r.state === 'recording') s.r.pause(); },
    async take() {
      const s = list.shift(); if (!list.length) list.push(make());
      await end(s);
      return s.ms < 500 || !s.got.length ? null : { blob: new Blob(s.got, { type: type.split(';')[0] }), ext, seconds: s.ms / 1000, codec: type, audio: dest ? 'stream' : null };
    },
    stop() { for (const s of list) end(s); for (const t of stream.getTracks()) t.stop(); if (dest) try { tap.node.disconnect(dest); } catch { /* gone */ } },
  };
}
