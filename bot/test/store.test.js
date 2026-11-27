import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';

async function tmpDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dr-store-'));
}

test('roll ids increase and defaults applied', async () => {
  const store = await createStore(await tmpDir());
  const a = await store.addRoll({ kind: 'check', total: 10 });
  const b = await store.addRoll({ kind: 'check', total: 12 });
  assert.equal(b.id, a.id + 1);
  assert.equal(a.imported, false);
  assert.equal(a.revealed, false);
  assert.deepEqual(a.gmDms, []);
  assert.match(a.at, /^\d{4}-\d{2}-\d{2}T/);
});

test('data survives reopening', async () => {
  const dir = await tmpDir();
  const s1 = await createStore(dir);
  await s1.setSnapshot({ worldId: 'w', actors: [] });
  await s1.addRoll({ kind: 'free', total: 3 });
  await s1.addRequest({ stat: 'athletics', dc: 20 });
  const s2 = await createStore(dir);
  assert.equal(s2.getSnapshot().worldId, 'w');
  assert.equal(s2.getRoll(1).total, 3);
  assert.equal(s2.getRequest(1).dc, 20);
  const next = await s2.addRoll({ kind: 'free', total: 4 });
  assert.equal(next.id, 2);
});

test('empty store has null snapshot', async () => {
  const store = await createStore(await tmpDir());
  assert.equal(store.getSnapshot(), null);
});

test('ack excludes rolls from import; update after ack re-includes', async () => {
  const store = await createStore(await tmpDir());
  const r1 = await store.addRoll({ kind: 'check' });
  const r2 = await store.addRoll({ kind: 'check' });
  await store.ack(r1.id);
  assert.deepEqual(store.rollsForImport(r1.id).map((r) => r.id), [r2.id]);
  await store.updateRoll(r1.id, { dc: 20, degree: 2 });
  assert.equal(store.getRoll(r1.id).updatedAfterImport, true);
  assert.deepEqual(store.rollsForImport(r1.id).map((r) => r.id), [r1.id, r2.id]);
  await store.ack(r2.id);
  assert.deepEqual(store.rollsForImport(r2.id), []);
  assert.equal(store.getRoll(r1.id).updatedAfterImport, false);
});

test('update before import does not flag', async () => {
  const store = await createStore(await tmpDir());
  const r = await store.addRoll({ kind: 'check' });
  const u = await store.updateRoll(r.id, { revealed: true });
  assert.equal(u.revealed, true);
  assert.ok(!u.updatedAfterImport);
});

test('ack prunes imported rolls older than 30 days', async () => {
  const store = await createStore(await tmpDir());
  const old = await store.addRoll({ kind: 'check' });
  await store.updateRoll(old.id, { at: new Date(Date.now() - 31 * 86400000).toISOString() });
  const fresh = await store.addRoll({ kind: 'check' });
  await store.ack(fresh.id);
  assert.equal(store.getRoll(old.id), undefined);
  assert.ok(store.getRoll(fresh.id));
});

test('concurrent writes all persist, no temp files left', async () => {
  const dir = await tmpDir();
  const store = await createStore(dir);
  await Promise.all(Array.from({ length: 50 }, (_, i) => store.addRoll({ kind: 'free', total: i })));
  const data = JSON.parse(await fs.readFile(path.join(dir, 'store.json'), 'utf8'));
  assert.equal(data.rolls.length, 50);
  const files = await fs.readdir(dir);
  assert.deepEqual(files.filter((f) => f.endsWith('.tmp')), []);
});

test('updateRequest patches', async () => {
  const store = await createStore(await tmpDir());
  const req = await store.addRequest({ stat: 'stealth' });
  await store.updateRequest(req.id, { rolledRollId: 7 });
  assert.equal(store.getRequest(req.id).rolledRollId, 7);
});

test('update landing between import GET and ack stays flagged', async () => {
  const store = await createStore(await tmpDir());
  const r = await store.addRoll({ kind: 'check' });
  await store.ack(r.id);
  await store.updateRoll(r.id, { dc: 20 });
  const fetched = store.rollsForImport(r.id).map(({ id, version }) => ({ id, version }));
  await store.updateRoll(r.id, { degree: 2 }); // lands after the GET
  await store.ack(r.id, fetched);
  assert.equal(store.getRoll(r.id).updatedAfterImport, true);
  const again = store.rollsForImport(r.id).map(({ id, version }) => ({ id, version }));
  await store.ack(r.id, again);
  assert.equal(store.getRoll(r.id).updatedAfterImport, false);
});
