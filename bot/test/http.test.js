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

const snap = (worldId, rule = 'pf2e-degrees') => ({
  version: 2,
  worldId,
  worldTitle: `World ${worldId}`,
  system: 'pf2e',
  syncedAt: new Date().toISOString(),
  channels: [],
  mappings: [],
  actors: [{ actorId: 'a1', name: 'X', ownerDiscordId: '1', rollables: [{ key: 'k', label: 'K', group: 'Skill', dice: 'd20', mod: 1, rule, modes: [] }] }],
});

beforeEach(async () => {
  store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-http-')));
  app = buildServer({ store, token: TOKEN, origin: ORIGIN });
});

for (const [method, url] of [['POST', '/api/snapshot'], ['GET', '/api/rolls?world=A&after=0'], ['POST', '/api/rolls/ack']]) {
  test(`${method} ${url} rejects missing or wrong token`, async () => {
    assert.equal((await app.inject({ method, url, payload: {} })).statusCode, 401);
    assert.equal((await app.inject({ method, url, payload: {}, headers: { authorization: 'Bearer nope' } })).statusCode, 401);
  });
}

test('health lists worlds without auth', async () => {
  await store.setSnapshot(snap('A'));
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, worlds: [{ worldId: 'A', worldTitle: 'World A', system: 'pf2e', snapshotAgeDays: 0 }] });
});

test('v2 snapshot stored per world', async () => {
  const res = await app.inject({ method: 'POST', url: '/api/snapshot', payload: snap('A'), headers: auth });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true });
  assert.equal(store.getSnapshot('A').worldTitle, 'World A');
});

test('non-v2 snapshot rejected', async () => {
  const res = await app.inject({ method: 'POST', url: '/api/snapshot', payload: { worldId: 'A', actors: [] }, headers: auth });
  assert.equal(res.statusCode, 400);
});

test('unknown rule rejected', async () => {
  const res = await app.inject({ method: 'POST', url: '/api/snapshot', payload: snap('A', 'yahtzee'), headers: auth });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /yahtzee/);
});

test('oversized snapshot gets 413', async () => {
  const big = { ...snap('A'), pad: 'x'.repeat(1_100_000) };
  assert.equal((await app.inject({ method: 'POST', url: '/api/snapshot', payload: big, headers: auth })).statusCode, 413);
});

test('rolls require world and are scoped to it', async () => {
  const a = await store.addRoll({ worldId: 'A', kind: 'roll' });
  await store.addRoll({ worldId: 'B', kind: 'roll' });
  assert.equal((await app.inject({ method: 'GET', url: '/api/rolls?after=0', headers: auth })).statusCode, 400);
  const list = await app.inject({ method: 'GET', url: '/api/rolls?world=A&after=0', headers: auth });
  assert.deepEqual(list.json().rolls.map((r) => r.id), [a.id]);
});

test('ack is per world and passes versions', async () => {
  const a = await store.addRoll({ worldId: 'A', kind: 'roll' });
  const b = await store.addRoll({ worldId: 'B', kind: 'roll' });
  const res = await app.inject({ method: 'POST', url: '/api/rolls/ack', payload: { world: 'A', upToId: b.id }, headers: auth });
  assert.deepEqual(res.json(), { ok: true });
  assert.equal(store.getRoll(a.id).imported, true);
  assert.equal(store.getRoll(b.id).imported, false);
  await store.updateRoll(a.id, { dc: 20 });
  const stale = { id: a.id, version: store.getRoll(a.id).version - 1 };
  await app.inject({ method: 'POST', url: '/api/rolls/ack', payload: { world: 'A', upToId: a.id, rolls: [stale] }, headers: auth });
  assert.equal(store.getRoll(a.id).updatedAfterImport, true);
});

test('ack validates world and upToId', async () => {
  assert.equal((await app.inject({ method: 'POST', url: '/api/rolls/ack', payload: { upToId: 1 }, headers: auth })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/api/rolls/ack', payload: { world: 'A', upToId: 'x' }, headers: auth })).statusCode, 400);
});

test('CORS preflight allows Foundry origin', async () => {
  const res = await app.inject({
    method: 'OPTIONS',
    url: '/api/snapshot',
    headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' },
  });
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
});

test('DELETE /api/snapshot/:world removes a world (auth required)', async () => {
  await store.setSnapshot(snap('A'));
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/snapshot/A' })).statusCode, 401);
  const res = await app.inject({ method: 'DELETE', url: '/api/snapshot/A', headers: auth });
  assert.deepEqual(res.json(), { ok: true, removed: true });
  assert.equal(store.getSnapshot('A'), null);
});

test('actions API: list pending for a world and ack with results', async () => {
  const done = [];
  app = buildServer({ store, token: TOKEN, origin: ORIGIN, onActionsDone: (list) => done.push(...list) });
  const a = await store.addAction({ worldId: 'A', type: 'applyDamage', rollId: 1 });
  assert.equal((await app.inject({ method: 'GET', url: '/api/actions?world=A' })).statusCode, 401);
  const list = await app.inject({ method: 'GET', url: '/api/actions?world=A', headers: auth });
  assert.deepEqual(list.json().actions.map((x) => x.id), [a.id]);
  const ack = await app.inject({ method: 'POST', url: '/api/actions/ack', payload: { world: 'A', results: [{ id: a.id, ok: true }] }, headers: auth });
  assert.deepEqual(ack.json(), { ok: true });
  assert.equal(done[0].id, a.id);
  assert.equal(done[0].state, 'applied');
  assert.equal((await app.inject({ method: 'POST', url: '/api/actions/ack', payload: { results: [] }, headers: auth })).statusCode, 400);
});

// --- /search uploads ---
import { createSearchStore } from '../src/search-store.js';

async function withSearch() {
  const search = await createSearchStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-http-s-')));
  return { search, app: buildServer({ store, search, token: TOKEN, origin: ORIGIN }) };
}

for (const url of ['/api/search/part', '/api/search/finish']) {
  test(`POST ${url} needs the token`, async () => {
    const { app: a } = await withSearch();
    assert.equal((await a.inject({ method: 'POST', url, payload: {} })).statusCode, 401);
  });
}

test('search parts are stored cleaned, finish prunes and reports the count', async () => {
  const { search, app: a } = await withSearch();
  const big = { id: 'Compendium.pf2e.spells.Item.a', name: 'Fireball', pack: 'Spells', subtitle: 'Spell 3', traits: ['fire'], meta: [['Range', '500 feet']], text: 'x'.repeat(20_000), junk: { deep: 1 } };
  let res = await a.inject({ method: 'POST', url: '/api/search/part', headers: auth, payload: { world: 'W', pack: 'pf2e.spells', part: 0, entries: [big, { name: 'no id' }] } });
  assert.equal(res.statusCode, 200);
  res = await a.inject({ method: 'POST', url: '/api/search/finish', headers: auth, payload: { world: 'W', packs: ['pf2e.spells'] } });
  assert.deepEqual(res.json(), { ok: true, entries: 1, packs: 1 });
  const stored = search.get('W', 'Compendium.pf2e.spells.Item.a');
  assert.equal(stored.junk, undefined);
  assert.ok(stored.text.length <= 6000);
  assert.deepEqual(stored.meta, [['Range', '500 feet']]);
});

test('search uploads reject a bad body', async () => {
  const { app: a } = await withSearch();
  for (const payload of [{ pack: 'p', part: 0, entries: [] }, { world: 'W', part: 0, entries: [] }, { world: 'W', pack: 'p', part: -1, entries: [] }, { world: 'W', pack: 'p', part: 0 }]) {
    assert.equal((await a.inject({ method: 'POST', url: '/api/search/part', headers: auth, payload })).statusCode, 400, JSON.stringify(payload));
  }
  assert.equal((await a.inject({ method: 'POST', url: '/api/search/finish', headers: auth, payload: { world: 'W' } })).statusCode, 400);
});

test('a search part may be bigger than a snapshot (up to 4 MB)', async () => {
  const { app: a } = await withSearch();
  const entries = Array.from({ length: 300 }, (_, n) => ({ id: `id${n}`, name: `N${n}`, text: 'y'.repeat(5000) }));
  const res = await a.inject({ method: 'POST', url: '/api/search/part', headers: auth, payload: { world: 'W', pack: 'p', part: 0, entries } });
  assert.equal(res.statusCode, 200);
});

test('disconnecting a world also forgets its search entries', async () => {
  const { search, app: a } = await withSearch();
  await store.setSnapshot(snap('W'));
  await search.putPart('W', { pack: 'p', part: 0, entries: [{ id: 'x', name: 'X' }] });
  await search.finish('W', ['p']);
  await a.inject({ method: 'DELETE', url: '/api/snapshot/W', headers: auth });
  assert.deepEqual(search.entries('W'), []);
});
