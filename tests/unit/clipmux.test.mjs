import test from 'node:test';
import assert from 'node:assert/strict';
import { Input, ALL_FORMATS, BufferSource, EncodedPacketSink } from 'mediabunny';
import { mux } from '../../src/ui/clipMux.js';

test('a WebM with both tracks and the comment reads back', async () => {
  const parts = [];
  for (let i = 0; i < 90; i++) {
    parts.push({ track: 'video', data: new Uint8Array(50).fill(i), key: i % 30 === 0, t: i / 30, dur: 1 / 30 });
    parts.push({ track: 'audio', data: new Uint8Array(20).fill(i), key: true, t: i / 30, dur: 1 / 30 });
  }
  const blob = await mux(parts, {
    ext: 'webm', comment: '{"ward":1}',
    video: { codec: 'vp8', meta: { decoderConfig: { codec: 'vp8', codedWidth: 640, codedHeight: 360 } } },
    audio: { codec: 'opus', meta: { decoderConfig: { codec: 'opus', sampleRate: 48000, numberOfChannels: 2 } } },
  });
  assert.equal(blob.type, 'video/webm');
  const inp = new Input({ formats: ALL_FORMATS, source: new BufferSource(await blob.arrayBuffer()) });
  const v = await inp.getPrimaryVideoTrack(), a = await inp.getPrimaryAudioTrack();
  assert.equal(v.codec, 'vp8'); assert.equal(a.codec, 'opus');
  assert.ok(Math.abs(await inp.computeDuration() - 3) < 0.1);
  assert.equal((await new EncodedPacketSink(v).getFirstPacket()).type, 'key');
  assert.equal((await inp.getMetadataTags()).comment, '{"ward":1}');
});
