import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daggerheartRollables, maxOfDice } from './daggerheart-build.js';

const ADV = ['advantage', 'disadvantage'];
const data = {
  traits: { agility: { label: 'Agility', value: 2 }, presence: { label: 'Presence', value: -1 } },
  experiences: [{ id: 'e1', name: 'Acrobat', value: 2 }],
  attacks: [{ id: 'w1', name: 'Shortbow', mod: 2, damage: '1d6+2', type: 'physical' }],
  spellcast: { label: 'Spellcast (Presence)', value: -1 },
};
const byKey = (list) => Object.fromEntries(list.map((r) => [r.key, r]));

test('trait rolls are duality with advantage', () => {
  assert.deepEqual(byKey(daggerheartRollables(data))['trait:agility'], { key: 'trait:agility', label: 'Agility', group: 'Trait', dice: 'duality', mod: 2, rule: 'duality', modes: ADV });
});

test('reaction rolls per trait', () => {
  const r = byKey(daggerheartRollables(data))['reaction:presence'];
  assert.equal(r.rule, 'duality-reaction');
  assert.equal(r.group, 'Reaction');
  assert.equal(r.mod, -1);
  assert.equal(r.label, 'Presence Reaction');
});

test('trait + experience pairs', () => {
  const r = byKey(daggerheartRollables(data))['trait:agility:exp:e1'];
  assert.equal(r.mod, 4);
  assert.equal(r.label, 'Agility + Acrobat');
  assert.equal(r.group, 'Experience');
});

test('attacks with damage and max-dice critical', () => {
  const a = byKey(daggerheartRollables(data))['attack:w1'];
  assert.equal(a.rule, 'duality');
  assert.equal(a.group, 'Attack');
  assert.deepEqual(a.damage, { normal: '1d6+2 physical', critical: '6 + 1d6+2 physical' });
});

test('spellcast roll', () => {
  const s = byKey(daggerheartRollables(data)).spellcast;
  assert.equal(s.label, 'Spellcast (Presence)');
  assert.equal(s.group, 'Spell');
  assert.equal(s.mod, -1);
});

test('maxOfDice sums dice maxima only', () => {
  assert.equal(maxOfDice('2d8+3'), 16);
  assert.equal(maxOfDice('1d12+1d6'), 18);
  assert.equal(maxOfDice('d10'), 10);
});

test('empty data gives nothing', () => {
  assert.deepEqual(daggerheartRollables({}), []);
});
