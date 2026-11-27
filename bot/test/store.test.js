import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';

async function tmpDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dr-store-'));
}

const snap = (worldId, channels = [], syncedAt = '2026-11-27T10:00:00.000Z') => ({ version: 2, worldId, worldTitle: worldId, system: 'pf2e', syncedAt, channels, mappings: [], actors: [] });

test('roll ids increase and defaults applied', async () => {
  const store = await createStore(await tmpDir());
  const a = await store.addRoll({ worldId: 'A', kind: 'roll', total: 10 });
  const b = await store.addRoll({ worldId: 'A', kind: 'roll', total: 12 });
  assert.equal(b.id, a.id + 1);
  assert.equal(a.imported, false);
  assert.equal(a.revealed, false);
  assert.deepEqual(a.gmDms, []);
  assert.match(a.at, /^\d{4}-\d{2}-\d{2}T/);
});

test('snapshots are stored per world and survive reopening', async () => {
  const dir = await tmpDir();
  const s1 = await createStore(dir);
  await s1.setSnapshot(snap('A'));
  await s1.setSnapshot(snap('B'));
  await s1.addRoll({ worldId: 'A', kind: 'free', total: 3 });
  await s1.addRequest({ worldId: 'A', key: 'skill:athletics', dc: 20 });
  const s2 = await createStore(dir);
  assert.equal(s2.getSnapshot('A').worldId, 'A');
  assert.equal(s2.getSnapshot('B').worldId, 'B');
  assert.deepEqual(s2.listSnapshots().map((s) => s.worldId).sort(), ['A', 'B']);
  assert.equal(s2.getRoll(1).total, 3);
  assert.equal(s2.getRequest(1).dc, 20);
  assert.equal((await s2.addRoll({ worldId: 'A', kind: 'free' })).id, 2);
});

test('unknown world has no snapshot', async () => {
  const store = await createStore(await tmpDir());
  assert.equal(store.getSnapshot('nope'), null);
});

test('setSnapshot rejects non-v2 snapshots', async () => {
  const store = await createStore(await tmpDir());
  await assert.rejects(store.setSnapshot({ worldId: 'A', actors: [] }), /version/);
});

test('worldForChannel resolves channel, then thread parent', async () => {
  const store = await createStore(await tmpDir());
  await store.setSnapshot(snap('A', ['c1']));
  await store.setSnapshot(snap('B', ['c2']));
  assert.deepEqual(store.worldForChannel('c2', null), { worldId: 'B' });
  assert.deepEqual(store.worldForChannel('thread9', 'c1'), { worldId: 'A' });
  assert.deepEqual(store.worldForChannel('zzz', null), { error: 'not-linked-channel' });
});

test('worldForChannel: two worlds claim a channel → newest sync wins', async () => {
  const store = await createStore(await tmpDir());
  await store.setSnapshot(snap('A', ['c1'], '2026-11-27T10:00:00.000Z'));
  await store.setSnapshot(snap('B', ['c1'], '2026-11-27T11:00:00.000Z'));
  assert.deepEqual(store.worldForChannel('c1', null), { worldId: 'B' });
});

test('worldForChannel: single world is used for any channel; none → no-worlds', async () => {
  const empty = await createStore(await tmpDir());
  assert.deepEqual(empty.worldForChannel('c1', null), { error: 'no-worlds' });
  const one = await createStore(await tmpDir());
  await one.setSnapshot(snap('A'));
  assert.deepEqual(one.worldForChannel('anything', null), { worldId: 'A' });
});

test('import and ack are scoped to a world', async () => {
  const store = await createStore(await tmpDir());
  const a1 = await store.addRoll({ worldId: 'A', kind: 'roll' });
  const b1 = await store.addRoll({ worldId: 'B', kind: 'roll' });
  const a2 = await store.addRoll({ worldId: 'A', kind: 'roll' });
  assert.deepEqual(store.rollsForImport('A', 0).map((r) => r.id), [a1.id, a2.id]);
  await store.ack('A', a2.id);
  assert.deepEqual(store.rollsForImport('A', a2.id), []);
  assert.equal(store.getRoll(a1.id).imported, true);
  assert.deepEqual(store.rollsForImport('B', 0).map((r) => r.id), [b1.id]);
  assert.equal(store.getRoll(b1.id).imported, false);
});

test('update after ack re-includes; update landing between GET and ack stays flagged', async () => {
  const store = await createStore(await tmpDir());
  const r = await store.addRoll({ worldId: 'A', kind: 'roll' });
  await store.ack('A', r.id);
  await store.updateRoll(r.id, { dc: 20 });
  assert.deepEqual(store.rollsForImport('A', r.id).map((x) => x.id), [r.id]);
  const fetched = store.rollsForImport('A', r.id).map(({ id, version }) => ({ id, version }));
  await store.updateRoll(r.id, { degree: 2 });
  await store.ack('A', r.id, fetched);
  assert.equal(store.getRoll(r.id).updatedAfterImport, true);
  await store.ack('A', r.id, store.rollsForImport('A', r.id).map(({ id, version }) => ({ id, version })));
  assert.equal(store.getRoll(r.id).updatedAfterImport, false);
});

test('ack prunes imported rolls older than 30 days', async () => {
  const store = await createStore(await tmpDir());
  const old = await store.addRoll({ worldId: 'A', kind: 'roll' });
  await store.updateRoll(old.id, { at: new Date(Date.now() - 31 * 86400000).toISOString() });
  const fresh = await store.addRoll({ worldId: 'A', kind: 'roll' });
  await store.ack('A', fresh.id);
  assert.equal(store.getRoll(old.id), undefined);
  assert.ok(store.getRoll(fresh.id));
});

test('legacy v1 data is discarded on open', async () => {
  const dir = await tmpDir();
  await fs.writeFile(
    path.join(dir, 'store.json'),
    JSON.stringify({ snapshot: { worldId: 'kingmaker', actors: [] }, nextRollId: 5, nextRequestId: 3, rolls: [{ id: 4, kind: 'check' }], requests: [{ id: 2 }] }),
  );
  const store = await createStore(dir);
  assert.deepEqual(store.listSnapshots(), []);
  assert.equal(store.getRoll(4), undefined);
  assert.equal(store.getRequest(2), undefined);
  assert.equal((await store.addRoll({ worldId: 'A', kind: 'roll' })).id, 5);
});

test('concurrent writes all persist, no temp files left', async () => {
  const dir = await tmpDir();
  const store = await createStore(dir);
  await Promise.all(Array.from({ length: 50 }, (_, i) => store.addRoll({ worldId: 'A', kind: 'free', total: i })));
  const data = JSON.parse(await fs.readFile(path.join(dir, 'store.json'), 'utf8'));
  assert.equal(data.rolls.length, 50);
  assert.deepEqual((await fs.readdir(dir)).filter((f) => f.endsWith('.tmp')), []);
});

test('updateRequest patches', async () => {
  const store = await createStore(await tmpDir());
  const req = await store.addRequest({ worldId: 'A', key: 'skill:stealth' });
  await store.updateRequest(req.id, { rolledRollId: 7 });
  assert.equal(store.getRequest(req.id).rolledRollId, 7);
});

test('unclaimed channel falls back to the one world with no channels configured', async () => {
  const store = await createStore(await tmpDir());
  await store.setSnapshot(snap('kingmaker', []));
  await store.setSnapshot(snap('dandd', ['c5e']));
  assert.deepEqual(store.worldForChannel('anything', null), { worldId: 'kingmaker' });
  assert.deepEqual(store.worldForChannel('c5e', null), { worldId: 'dandd' });
  await store.setSnapshot(snap('drawsteel', []));
  assert.deepEqual(store.worldForChannel('anything', null), { error: 'not-linked-channel' });
});

test('removeSnapshot disconnects a world', async () => {
  const store = await createStore(await tmpDir());
  await store.setSnapshot(snap('A'));
  await store.setSnapshot(snap('B'));
  assert.equal(await store.removeSnapshot('B'), true);
  assert.equal(store.getSnapshot('B'), null);
  assert.equal(await store.removeSnapshot('B'), false);
  assert.deepEqual(store.worldForChannel('x', null), { worldId: 'A' });
});

test('thread targets are stored per channel and survive reopening', async () => {
  const dir = await tmpDir();
  const s1 = await createStore(dir);
  await s1.setChannelTarget('thread1', { worldId: 'A', tokenId: 't1', offGuard: true });
  const s2 = await createStore(dir);
  assert.deepEqual(s2.getChannelTarget('thread1'), { worldId: 'A', tokenId: 't1', offGuard: true });
  assert.equal(s2.getChannelTarget('other'), null);
  await s2.setChannelTarget('thread1', null);
  assert.equal(s2.getChannelTarget('thread1'), null);
});

test('actions queue: add, list pending per world, ack results', async () => {
  const store = await createStore(await tmpDir());
  const a = await store.addAction({ worldId: 'A', type: 'applyDamage', rollId: 3 });
  await store.addAction({ worldId: 'B', type: 'heroPoint', actorId: 'x' });
  assert.equal(a.state, 'pending');
  assert.deepEqual(store.pendingActions('A').map((x) => x.id), [a.id]);
  const done = await store.ackActions('A', [{ id: a.id, ok: true }]);
  assert.equal(done[0].state, 'applied');
  assert.ok(done[0].appliedAt);
  assert.deepEqual(store.pendingActions('A'), []);
  assert.equal(store.pendingActions('B').length, 1);
  const f = await store.addAction({ worldId: 'A', type: 'applyDamage', rollId: 4 });
  const [failed] = await store.ackActions('A', [{ id: f.id, ok: false, error: 'token gone' }]);
  assert.equal(failed.state, 'failed');
  assert.equal(failed.error, 'token gone');
  assert.deepEqual(await store.ackActions('A', [{ id: 999, ok: true }]), []);
});

test('actionsFor lists an actor\'s actions of a type', async () => {
  const store = await createStore(await tmpDir());
  await store.addAction({ worldId: 'A', type: 'heroPoint', actorId: 'x' });
  await store.addAction({ worldId: 'A', type: 'heroPoint', actorId: 'y' });
  assert.equal(store.actionsFor('A', 'heroPoint', 'x').length, 1);
});
