import { test } from 'node:test';
import assert from 'node:assert/strict';
import { to16kMono, wav16k, createClip } from '../src/assistant/audio.js';

const PACKET_BYTES = 3840; // 20 ms of 48 kHz stereo s16le

test('undecodable packets are skipped and counted', () => {
  let n = 0;
  const clip = createClip({
    startedAt: 1234,
    decode: () => {
      n++;
      if (n === 2 || n === 4) throw new Error('bad packet');
      return Buffer.alloc(PACKET_BYTES);
    },
  });
  for (let i = 0; i < 50; i++) clip.push(Buffer.from([i]));
  const r = clip.finish();
  assert.equal(r.bad, 2);
  assert.equal(r.packets, 50);
  assert.ok(Math.abs(r.seconds - 0.96) < 1e-9);
  assert.equal(r.startedAt, 1234);
  assert.equal(r.pcm16k.length, 48 * 640);
});

test('short clip gives null pcm', () => {
  const clip = createClip({ decode: () => Buffer.alloc(PACKET_BYTES), startedAt: 0 });
  for (let i = 0; i < 10; i++) clip.push(Buffer.alloc(1));
  const r = clip.finish();
  assert.equal(r.pcm16k, null);
  assert.ok(Math.abs(r.seconds - 0.2) < 1e-9);
});

test('push returns false at the cap', () => {
  const clip = createClip({ decode: () => Buffer.alloc(PACKET_BYTES), startedAt: 0, maxSeconds: 0.1 });
  const results = [];
  for (let i = 0; i < 5; i++) results.push(clip.push(Buffer.alloc(1)));
  assert.deepEqual(results, [true, true, true, true, false]);
});

test('to16kMono averages channels and decimates by 3', () => {
  const pcm = Buffer.alloc(6 * 4);
  for (let f = 0; f < 6; f++) {
    pcm.writeInt16LE(300, f * 4);
    pcm.writeInt16LE(-100, f * 4 + 2);
  }
  const out = to16kMono(pcm);
  assert.equal(out.length, 4);
  assert.equal(out.readInt16LE(0), 100);
  assert.equal(out.readInt16LE(2), 100);
});

test('wav16k header', () => {
  const pcm = Buffer.alloc(320, 1);
  const wav = wav16k(pcm);
  assert.equal(wav.length, 44 + 320);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt32LE(40), pcm.length);
});
