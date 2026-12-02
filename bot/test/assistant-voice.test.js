import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createVoiceReceiver } from '../src/assistant/voice.js';

const U1 = '111111111111111111';
const FRAME = Buffer.alloc(3840); // 20 ms of 48 kHz stereo s16
const EndBehaviorType = { AfterSilence: 2 };

function setup({ transcriber, isOptedOut = () => false, opts = {} } = {}) {
  const speaking = new EventEmitter();
  const streams = new Map();
  const subscribeCalls = [];
  const connection = {
    receiver: {
      speaking,
      subscribe(userId, options) {
        subscribeCalls.push({ userId, options });
        const s = new PassThrough({ objectMode: true });
        streams.set(userId, s);
        return s;
      },
    },
  };
  let deleted = 0;
  const lines = [];
  const receiver = createVoiceReceiver({
    connection,
    EndBehaviorType,
    makeDecoder: () => ({ decode: () => FRAME, delete: () => { deleted++; } }),
    transcriber: transcriber ?? { transcribe: async () => 'hello there' },
    onLine: (line) => lines.push(line),
    isOptedOut,
    nameOf: async (id) => `name-${id.slice(-2)}`,
    now: () => 1234,
    ...opts,
  });
  const flush = () => new Promise((r) => setTimeout(r, 20));
  return { receiver, speaking, streams, subscribeCalls, lines, flush, deleted: () => deleted };
}

function speak(env, userId, packets) {
  env.speaking.emit('start', userId);
  const s = env.streams.get(userId);
  for (let i = 0; i < packets; i++) s.write(Buffer.from([1, 2, 3]));
  return s;
}

test('one clip becomes one line', async () => {
  const env = setup();
  const s = speak(env, U1, 50);
  s.end();
  await env.flush();
  assert.deepEqual(env.lines, [{ userId: U1, name: 'name-11', text: 'hello there', at: 1234 }]);
  assert.equal(env.subscribeCalls[0].options.end.behavior, EndBehaviorType.AfterSilence);
  assert.equal(env.subscribeCalls[0].options.end.duration, 500);
  assert.equal(env.deleted(), 1);
  assert.equal(env.receiver.stats().clips, 1);
});

test('an already-received user is not subscribed twice', async () => {
  const env = setup();
  const s = speak(env, U1, 50);
  env.speaking.emit('start', U1);
  assert.equal(env.subscribeCalls.length, 1);
  s.end();
  await env.flush();
});

test('opted-out users are never subscribed', () => {
  const env = setup({ isOptedOut: (id) => id === U1 });
  env.speaking.emit('start', U1);
  assert.equal(env.subscribeCalls.length, 0);
});

test('clip transcription failure is contained', async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  const origWarn = console.warn;
  const warnings = [];
  console.warn = (...a) => warnings.push(a.join(' '));
  try {
    const env = setup({ transcriber: { transcribe: async () => { throw new Error('boom'); } } });
    const s = speak(env, U1, 50);
    s.end();
    await env.flush();
    assert.equal(env.lines.length, 0);
    assert.deepEqual(unhandled, []);
    assert.deepEqual(warnings, ['[squire] assistant voice: boom']);
  } finally {
    console.warn = origWarn;
    process.off('unhandledRejection', onUnhandled);
  }
});

test('unsubscribe drops the active clip', async () => {
  const env = setup();
  const s = speak(env, U1, 30);
  env.receiver.unsubscribe(U1);
  s.end();
  await env.flush();
  assert.equal(env.lines.length, 0);
  assert.equal(s.destroyed, true);
  assert.equal(env.deleted(), 1);
});

test('short clips counted', async () => {
  const env = setup();
  const s = speak(env, U1, 5);
  s.end();
  await env.flush();
  assert.equal(env.receiver.stats().short, 1);
  assert.equal(env.lines.length, 0);
});

test('stop destroys active streams and ignores later speech', async () => {
  const env = setup();
  const s = speak(env, U1, 30);
  env.receiver.stop();
  await env.flush();
  assert.equal(s.destroyed, true);
  assert.equal(env.lines.length, 0);
  assert.equal(env.speaking.listenerCount('start'), 0);
});

function deferredTranscriber() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { transcriber: { transcribe: () => promise }, resolve };
}

test('a transcription in flight when the user opts out is dropped', async () => {
  const optedOut = new Set();
  const { transcriber, resolve } = deferredTranscriber();
  const env = setup({ transcriber, isOptedOut: (id) => optedOut.has(id) });
  speak(env, U1, 50).end();
  await env.flush();
  optedOut.add(U1);
  env.receiver.unsubscribe(U1);
  resolve('late words');
  await env.flush();
  assert.equal(env.lines.length, 0);
  assert.equal(env.receiver.stats().dropped, 1);
});

test('a transcription in flight when stop() is called is dropped', async () => {
  const { transcriber, resolve } = deferredTranscriber();
  const env = setup({ transcriber });
  speak(env, U1, 50).end();
  await env.flush();
  env.receiver.stop();
  resolve('late words');
  await env.flush();
  assert.equal(env.lines.length, 0);
});

test('whitespace-only transcriptions produce no line', async () => {
  const env = setup({ transcriber: { transcribe: async () => '  \n ' } });
  speak(env, U1, 50).end();
  await env.flush();
  assert.equal(env.lines.length, 0);
});

test('long speech is cut into rolling clips, in order, without ending the stream', async () => {
  let n = 0;
  const seen = [];
  const env = setup({
    transcriber: { transcribe: async (pcm) => (seen.push(pcm.length), `part ${++n}`) },
    opts: { maxClipSeconds: 1 },
  });
  const s = speak(env, U1, 120); // 2.4 s of 20 ms frames
  await env.flush();
  assert.equal(s.destroyed, false);
  assert.deepEqual(env.lines.map((l) => l.text), ['part 1', 'part 2']);
  s.end();
  await env.flush();
  assert.deepEqual(env.lines.map((l) => l.text), ['part 1', 'part 2', 'part 3']);
  assert.equal(env.subscribeCalls.length, 1);
});
