/* The rolling part of clips (src/ui/clip.js): encoded chunks of the last N seconds, no DOM, unit tested.
   A clip has to open on a keyframe, so whole groups are dropped from the front: with a keyframe every
   second the ring holds between N and N + 1 seconds. Times are microseconds on the clip's own clock. */
export class ClipRing {
  constructor(seconds) { this.span = seconds * 1e6; this.video = []; this.audio = []; }

  /** { data: Uint8Array, key: boolean, ts, dur } */
  addVideo(c) {
    if (!this.video.length && !c.key) return; // nothing can be decoded before the first keyframe
    this.video.push(c);
    if (c.key) this.trim();
  }

  addAudio(c) { this.audio.push(c); if (this.audio.length > 64 && !this.video.length) this.audio.shift(); }

  trim() {
    const v = this.video, end = v[v.length - 1].ts;
    let cut = 0;
    for (let i = 1; i < v.length && v[i].ts <= end - this.span; i++) if (v[i].key) cut = i;
    if (cut) v.splice(0, cut);
    let a = 0;
    while (a < this.audio.length && this.audio[a].ts < v[0].ts) a++;
    if (a) this.audio.splice(0, a);
  }

  get seconds() { const v = this.video; return v.length ? (v[v.length - 1].ts - v[0].ts) / 1e6 : 0; }
  get bytes() { let n = 0; for (const c of this.video) n += c.data.byteLength; for (const c of this.audio) n += c.data.byteLength; return n; }

  /** What to write to the file: both tracks from the first keyframe at 0, in time order, in seconds. */
  take() {
    if (!this.video.length) return [];
    this.trim();
    const v = this.video.slice(), t0 = v[0].ts, end = v[v.length - 1].ts;
    const out = v.map((c, i) => ({ track: 'video', data: c.data, key: c.key, t: (c.ts - t0) / 1e6, dur: ((v[i + 1]?.ts ?? c.ts + 33333) - c.ts) / 1e6 }));
    for (const c of this.audio) if (c.ts >= t0 && c.ts <= end) out.push({ track: 'audio', data: c.data, key: true, t: (c.ts - t0) / 1e6, dur: (c.dur || 0) / 1e6 });
    return out.sort((a, b) => a.t - b.t);
  }
}

/** Even-sided size with the canvas's shape, at most a 16:9 frame `long` wide in side and area; never scaled up. */
export function clipSize(w, h, long) {
  const k = Math.min(1, long / Math.max(w, h), Math.sqrt((long * long * 9) / 16 / (w * h))), even = (n) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { w: even(w), h: even(h) };
}

/** The clip's clock: real time without pauses, and a stall (a ward loading) counts as `maxGap` at most. */
export class ClipClock {
  constructor(maxGap = 3000) { this.maxGap = maxGap; this.skip = 0; this.last = null; this.heldAt = null; }
  hold(now) { this.heldAt ??= now; }
  /** Microseconds, called once a captured frame. */
  tick(now) {
    if (this.heldAt != null) { this.skip += now - Math.max(this.heldAt, this.last ?? this.heldAt); this.heldAt = null; if (this.last != null) this.last = now; }
    if (this.last != null && now - this.last > this.maxGap) this.skip += now - this.last - this.maxGap;
    this.last = now;
    return (this.ts = Math.max(this.at(now), (this.ts ?? -1e3) + 1e3)); // encoders want rising times
  }
  /** Microseconds at `now` without moving the clock, or null while it is held or stalled. */
  at(now) { return this.heldAt != null || this.last == null || now - this.last > this.maxGap ? null : Math.round((now - this.skip) * 1000); }
}

/** Puts blocks of sound on the clip's clock. They arrive in bursts after a slow frame, so each is placed
    by when it was played (its end on the audio clock, in seconds), not by when it was handled. */
export class SoundClock {
  constructor(clock, frames, rate) { this.clock = clock; this.len = (frames / rate) * 1e6; this.off = null; this.t = null; }
  /** Start of the block in microseconds, or null for a block played while the clip was not running. */
  place(end, now) {
    // The quickest delivery seen gives the gap between the two clocks; it may creep up to follow drift.
    const off = now - end * 1000;
    this.off = this.off == null ? off : Math.min(this.off + 0.05, off);
    const at = this.clock.at(end * 1000 + this.off - this.len / 1000);
    if (at == null || (this.t != null && at < this.t - 100e3)) return null;
    if (this.t == null || at - this.t > 100e3) this.t = at; // otherwise blocks follow each other without a seam
    const ts = Math.round(this.t);
    this.t += this.len;
    return ts;
  }
}
