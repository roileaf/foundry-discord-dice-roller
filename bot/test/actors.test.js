import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveActor, getStat, listStats, snapshotAgeDays } from '../src/actors.js';

const snapshot = JSON.parse(readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));
const A = '111111111111111111';
const B = '222222222222222222';
const C = '333333333333333333'; // mapped, but no PC in snapshot
const GM = '999999999999999999';
const gmIds = new Set([GM]);

test('owner resolves to their PC', () => {
  assert.equal(resolveActor(snapshot, A, { gmIds }).actor.name, 'Valeros');
});

test('stranger is not linked', () => {
  assert.deepEqual(resolveActor(snapshot, '444', { gmIds }), { error: 'not-linked' });
});

test('mapped user whose PC is missing is not linked', () => {
  assert.deepEqual(resolveActor(snapshot, C, { gmIds }), { error: 'not-linked' });
});

test('no snapshot', () => {
  assert.deepEqual(resolveActor(null, A, { gmIds }), { error: 'no-snapshot' });
});

test('GM can pick any PC', () => {
  assert.equal(resolveActor(snapshot, GM, { gmIds, pcActorId: 'actorB' }).actor.name, 'Ezren');
});

test('player cannot pick a PC', () => {
  assert.deepEqual(resolveActor(snapshot, A, { gmIds, pcActorId: 'actorB' }), { error: 'not-gm' });
});

test('GM with bogus PC id', () => {
  assert.deepEqual(resolveActor(snapshot, GM, { gmIds, pcActorId: 'nope' }), { error: 'unknown-pc' });
});

test('GM without pc option and no own PC is not linked', () => {
  assert.deepEqual(resolveActor(snapshot, GM, { gmIds }), { error: 'not-linked' });
});

test('getStat finds perception, saves, skills, lores', () => {
  const a = snapshot.actors[0];
  assert.deepEqual(getStat(a, 'perception'), { key: 'perception', label: 'Perception', mod: 11 });
  assert.equal(getStat(a, 'will').mod, 9);
  assert.equal(getStat(a, 'athletics').mod, 12);
  assert.equal(getStat(a, 'warfare-lore').label, 'Warfare Lore');
  assert.equal(getStat(a, 'nope'), null);
});

test('listStats lists perception, saves, then skills', () => {
  const keys = listStats(snapshot.actors[0]).map((s) => s.key);
  assert.deepEqual(keys, ['perception', 'fortitude', 'reflex', 'will', 'athletics', 'stealth', 'warfare-lore']);
});

test('snapshotAgeDays', () => {
  const now = Date.parse('2026-11-27T12:00:00.000Z');
  assert.equal(snapshotAgeDays(snapshot, now), 2);
});
