import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { buildServer } from '../src/http.js';

const TOKEN = 'secret-token';
const ORIGIN = 'http://localhost:30000';
const auth = { authorization: `Bearer ${TOKEN}` };
let store;
let app;

beforeEach(async () => {
  store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-http-')));
  app = buildServer({ store, token: TOKEN, origin: ORIGIN });
});

for (const [method, url] of [['POST', '/api/snapshot'], ['GET', '/api/rolls?after=0'], ['POST', '/api/rolls/ack']]) {
  test(`${method} ${url} rejects missing or wrong token`, async () => {
    const none = await app.inject({ method, url, payload: {} });
    assert.equal(none.statusCode, 401);
    const wrong = await app.inject({ method, url, payload: {}, headers: { authorization: 'Bearer nope' } });
    assert.equal(wrong.statusCode, 401);
  });
}

test('health needs no auth', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, snapshotAgeDays: null });
});

test('snapshot round trip', async () => {
  const snap = { worldId: 'w', syncedAt: new Date().toISOString(), actors: [] };
  const res = await app.inject({ method: 'POST', url: '/api/snapshot', payload: snap, headers: auth });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true });
  assert.equal(store.getSnapshot().worldId, 'w');
  const health = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(health.json().snapshotAgeDays, 0);
});

test('snapshot without actors array is rejected', async () => {
  const res = await app.inject({ method: 'POST', url: '/api/snapshot', payload: { worldId: 'w' }, headers: auth });
  assert.equal(res.statusCode, 400);
});

test('oversized snapshot gets 413', async () => {
  const big = { worldId: 'w', actors: [], pad: 'x'.repeat(1_100_000) };
  const res = await app.inject({ method: 'POST', url: '/api/snapshot', payload: big, headers: auth });
  assert.equal(res.statusCode, 413);
});

test('rolls list and ack', async () => {
  const r1 = await store.addRoll({ kind: 'check' });
  const r2 = await store.addRoll({ kind: 'check' });
  const list = await app.inject({ method: 'GET', url: '/api/rolls?after=0', headers: auth });
  assert.deepEqual(list.json().rolls.map((r) => r.id), [r1.id, r2.id]);
  const ack = await app.inject({ method: 'POST', url: '/api/rolls/ack', payload: { upToId: r2.id }, headers: auth });
  assert.deepEqual(ack.json(), { ok: true });
  const after = await app.inject({ method: 'GET', url: `/api/rolls?after=${r2.id}`, headers: auth });
  assert.deepEqual(after.json().rolls, []);
});

test('ack requires numeric upToId', async () => {
  const res = await app.inject({ method: 'POST', url: '/api/rolls/ack', payload: { upToId: 'x' }, headers: auth });
  assert.equal(res.statusCode, 400);
});

test('CORS preflight allows Foundry origin', async () => {
  const res = await app.inject({
    method: 'OPTIONS',
    url: '/api/snapshot',
    headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' },
  });
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
});

test('ack passes imported versions through', async () => {
  const r = await store.addRoll({ kind: 'check' });
  await store.ack(r.id);
  await store.updateRoll(r.id, { dc: 20 });
  const stale = { id: r.id, version: store.getRoll(r.id).version - 1 };
  await app.inject({ method: 'POST', url: '/api/rolls/ack', payload: { upToId: r.id, rolls: [stale] }, headers: auth });
  assert.equal(store.getRoll(r.id).updatedAfterImport, true);
});
