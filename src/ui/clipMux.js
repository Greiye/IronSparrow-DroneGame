/* Encoded chunks to an MP4 or WebM file, with mediabunny. A lazy chunk of its own (src/ui/clip.js loads
   it once clips are on), importing by name so only the two writers end up in the build. */
import { Output, BufferTarget, Mp4OutputFormat, WebMOutputFormat, EncodedVideoPacketSource, EncodedAudioPacketSource, EncodedPacket } from 'mediabunny';

/** parts: ClipRing.take(); video / audio: { codec, meta } (audio may be null); comment: a text tag. */
export async function mux(parts, { ext, video, audio = null, comment = '' }) {
  const out = new Output({ format: ext === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() });
  const tracks = { video: { src: new EncodedVideoPacketSource(video.codec), meta: video.meta } };
  out.addVideoTrack(tracks.video.src);
  if (audio) { tracks.audio = { src: new EncodedAudioPacketSource(audio.codec), meta: audio.meta }; out.addAudioTrack(tracks.audio.src); }
  out.setMetadataTags({ title: 'Iron Sparrow', ...(comment ? { comment } : {}) });
  await out.start();
  for (const p of parts) {
    const k = tracks[p.track];
    if (!k) continue;
    await k.src.add(new EncodedPacket(p.data, p.key ? 'key' : 'delta', p.t, p.dur), k.meta); // the decoder's setup goes with the first packet
    k.meta = undefined;
  }
  await out.finalize();
  return new Blob([out.target.buffer], { type: `video/${ext}` });
}
