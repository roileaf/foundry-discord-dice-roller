import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveActor, findRollable, listRollables, snapshotAgeDays } from '../src/actors.js';

const [kingmaker] = JSON.parse(readFileSync(new URL('./fixtures/worlds.json', import.meta.url)));
const A = '111111111111111111';
const GM = '999999999999999999';
const gmIds = new Set([GM]);

test('owner resolves to their PC', () => {
  assert.equal(resolveActor(kingmaker, A, { gmIds }).actor.name, 'Valeros');
});

test('stranger is not linked; no snapshot', () => {
  assert.deepEqual(resolveActor(kingmaker, '444', { gmIds }), { error: 'not-linked' });
  assert.deepEqual(resolveActor(null, A, { gmIds }), { error: 'no-snapshot' });
});

test('GM picks any PC; player cannot; bogus id', () => {
  assert.equal(resolveActor(kingmaker, GM, { gmIds, pcActorId: 'ezren' }).actor.name, 'Ezren');
  assert.deepEqual(resolveActor(kingmaker, A, { gmIds, pcActorId: 'ezren' }), { error: 'not-gm' });
  assert.deepEqual(resolveActor(kingmaker, GM, { gmIds, pcActorId: 'nope' }), { error: 'unknown-pc' });
});

test('findRollable by key', () => {
  const v = kingmaker.actors[0];
  assert.equal(findRollable(v, 'skill:athletics').mod, 12);
  assert.equal(findRollable(v, 'nope'), null);
});

test('listRollables names as Group: Label', () => {
  const names = listRollables(kingmaker.actors[0]).map((r) => r.name);
  assert.deepEqual(names.slice(0, 3), ['Perception: Perception', 'Skill: Athletics', 'Skill: Stealth']);
  assert.deepEqual(listRollables(kingmaker.actors[2]), []);
});

test('snapshotAgeDays', () => {
  assert.equal(snapshotAgeDays(kingmaker, Date.parse('2026-11-29T12:00:00.000Z')), 2);
});

test('autocomplete names are capped at 100 characters', () => {
  const long = { rollables: [{ key: 'k', label: 'x'.repeat(150), group: 'Experience' }] };
  const [choice] = listRollables(long);
  assert.equal(choice.name.length, 100);
  assert.ok(choice.name.endsWith('…'));
});

test('previewChoices: with no query, every group is represented within 25, in list order', async () => {
  const { previewChoices } = await import('../src/actors.js');
  const group = (g, n) => Array.from({ length: n }, (_, k) => ({ name: `${g}: ${g}${k}`, value: `${g}${k}` }));
  const choices = [...group('Skill', 16), ...group('Save', 3), ...group('Strike', 6), ...group('Spell', 8), ...group('Skill Action', 8)];
  const out = previewChoices(choices, 25);
  assert.equal(out.length, 25);
  for (const g of ['Skill', 'Save', 'Strike', 'Spell', 'Skill Action']) assert.ok(out.some((c) => c.name.startsWith(`${g}:`)), g);
  // the list keeps its original order
  const idx = out.map((c) => choices.indexOf(c));
  assert.deepEqual(idx, [...idx].sort((a, b) => a - b));
  // short lists are returned untouched
  assert.deepEqual(previewChoices(choices.slice(0, 10), 25), choices.slice(0, 10));
});
