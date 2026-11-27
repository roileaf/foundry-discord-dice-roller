import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawSteelRollables } from './draw-steel-build.js';

const DS_MODES = ['edge', 'bane', 'double-edge', 'double-bane'];
const data = {
  characteristics: { might: { label: 'Might', value: 2 }, agility: { label: 'Agility', value: 1 } },
  skills: [{ key: 'climb', label: 'Climb' }],
  abilities: [{ id: 'a1', name: 'Mind Spike', mod: 2, tiers: ['2 damage', '4 damage', '6 damage; slowed'] }],
};
const byKey = (list) => Object.fromEntries(list.map((r) => [r.key, r]));

test('characteristic tests', () => {
  assert.deepEqual(byKey(drawSteelRollables(data))['test:might'], { key: 'test:might', label: 'Might Test', group: 'Test', dice: '2d10', mod: 2, rule: 'ds-tiers', modes: DS_MODES, test: true });
});

test('characteristic + skill tests add +2', () => {
  const r = byKey(drawSteelRollables(data));
  assert.equal(r['test:agility:climb'].mod, 3);
  assert.equal(r['test:agility:climb'].label, 'Agility Test (Climb)');
  assert.equal(r['test:might:climb'].mod, 4);
});

test('abilities are power rolls with tier texts, not tests', () => {
  const a = byKey(drawSteelRollables(data))['ability:a1'];
  assert.deepEqual(a, { key: 'ability:a1', label: 'Mind Spike', group: 'Ability', dice: '2d10', mod: 2, rule: 'ds-tiers', modes: DS_MODES, tiers: ['2 damage', '4 damage', '6 damage; slowed'] });
});

test('empty data gives nothing', () => {
  assert.deepEqual(drawSteelRollables({}), []);
});
