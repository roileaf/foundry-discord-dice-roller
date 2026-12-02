import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createTranscriber } from '../src/assistant/stt.js';

const pcm = Buffer.alloc(3200);

async function startServer(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rec = { url: req.url, method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString('latin1') };
      requests.push(rec);
      handler(rec, res);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, requests, close: () => { server.closeAllConnections?.(); return new Promise((r) => server.close(r)); } };
}

const okJson = (text) => (rec, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ text }));
};

test('posts multipart to /v1/audio/transcriptions', async () => {
  const srv = await startServer(okJson('hi'));
  try {
    const t = createTranscriber({ url: srv.url, key: '', model: '', language: '' });
    await t.transcribe(pcm);
    const r = srv.requests[0];
    assert.equal(r.method, 'POST');
    assert.equal(r.url, '/v1/audio/transcriptions');
    assert.match(r.headers['content-type'], /^multipart\/form-data/);
    assert.match(r.body, /name="model"\r\n\r\nwhisper-1/);
    assert.match(r.body, /name="response_format"\r\n\r\njson/);
    assert.match(r.body, /name="file"; filename="[^"]+"/);
    assert.match(r.body, /name="file"[^]*?\r\n\r\nRIFF/);
    assert.doesNotMatch(r.body, /name="language"/);

    const t2 = createTranscriber({ url: srv.url, key: '', model: 'm2', language: 'he' });
    await t2.transcribe(pcm);
    const r2 = srv.requests[1];
    assert.match(r2.body, /name="language"\r\n\r\nhe/);
    assert.match(r2.body, /name="model"\r\n\r\nm2/);
  } finally { await srv.close(); }
});

test('sends bearer only when key set', async () => {
  const srv = await startServer(okJson('x'));
  try {
    await createTranscriber({ url: srv.url, key: '', model: '', language: '' }).transcribe(pcm);
    await createTranscriber({ url: srv.url, key: 'sekret', model: '', language: '' }).transcribe(pcm);
    assert.equal(srv.requests[0].headers.authorization, undefined);
    assert.equal(srv.requests[1].headers.authorization, 'Bearer sekret');
  } finally { await srv.close(); }
});

test('returns trimmed text, null when empty', async () => {
  let text = '  שלום עולם \n';
  const srv = await startServer((rec, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ text })); });
  try {
    const t = createTranscriber({ url: srv.url, key: '', model: '', language: '' });
    assert.equal(await t.transcribe(pcm), 'שלום עולם');
    assert.equal(t.status().ok, true);
    text = '   ';
    assert.equal(await t.transcribe(pcm), null);
    assert.equal(t.status().ok, true);
    assert.equal(t.status().dropped, 0);
  } finally { await srv.close(); }
});

test('transcriber failure counts drops and never throws', async () => {
  const srv = await startServer((rec, res) => { res.statusCode = 500; res.end('secret transcript words'); });
  const t = createTranscriber({ url: srv.url, key: '', model: '', language: '' });
  assert.equal(await t.transcribe(pcm), null);
  await srv.close();
  assert.equal(await t.transcribe(pcm), null);
  const s = t.status();
  assert.equal(s.dropped, 2);
  assert.equal(s.ok, false);
  assert.ok(s.lastError);
  assert.doesNotMatch(s.lastError, /secret transcript words/);
});

test('timeout counts as drop', async () => {
  const srv = await startServer((rec, res) => { setTimeout(() => { res.end('{"text":"late"}'); }, 400); });
  try {
    const t = createTranscriber({ url: srv.url, key: '', model: '', language: '', timeoutMs: 50 });
    assert.equal(await t.transcribe(pcm), null);
    assert.equal(t.status().dropped, 1);
    assert.equal(t.status().ok, false);
  } finally { await srv.close(); }
});

test('sends a vocabulary prompt only when given', async () => {
  const srv = await startServer(okJson('hi'));
  try {
    const t = createTranscriber({ url: srv.url, key: '', model: '', language: 'he' });
    await t.transcribe(pcm, { prompt: 'Bokken, Oleg' });
    await t.transcribe(pcm);
    assert.match(srv.requests[0].body, /name="prompt"\r\n\r\nBokken, Oleg/);
    assert.doesNotMatch(srv.requests[1].body, /name="prompt"/);
  } finally { await srv.close(); }
});
