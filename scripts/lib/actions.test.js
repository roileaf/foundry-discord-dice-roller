import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scaleParts, damageRollFormula } from './actions.js';

test('scaleParts keeps a whole-number total, halving rounds the total down', () => {
  assert.deepEqual(scaleParts([{ total: 7, type: 'piercing' }, { total: 4, type: 'fire' }], 0.5), [{ total: 3, type: 'piercing' }, { total: 2, type: 'fire' }]);
  assert.deepEqual(scaleParts([{ total: 7, type: 'piercing' }, { total: 3, type: 'fire' }], 0.5).reduce((a, p) => a + p.total, 0), 5);
  assert.deepEqual(scaleParts([{ total: 5, type: 'slashing' }], 2), [{ total: 10, type: 'slashing' }]);
  assert.deepEqual(scaleParts([{ total: 5, type: '' }], 1), [{ total: 5, type: '' }]);
});

test('damageRollFormula builds a PF2e DamageRoll formula with types', () => {
  assert.equal(damageRollFormula([{ total: 8, type: 'piercing' }, { total: 4, type: 'fire' }]), '{8[piercing], 4[fire]}');
  assert.equal(damageRollFormula([{ total: 5, type: '' }]), '{5[untyped]}');
  assert.equal(damageRollFormula([{ total: 3, type: 'persistent fire' }]), '{3[persistent,fire]}');
  assert.equal(damageRollFormula([{ total: 6, type: 'piercing' }, { total: 0, type: 'fire' }]), '{6[piercing]}');
});
