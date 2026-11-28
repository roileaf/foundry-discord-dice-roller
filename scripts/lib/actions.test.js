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

test('dnd5eDamages maps type labels to 5e keys and keeps healing', async () => {
  const { dnd5eDamages } = await import('./actions.js');
  const types = { fire: 'Fire', slashing: 'Slashing', healing: 'Healing' };
  assert.deepEqual(dnd5eDamages([{ total: 9, type: 'Slashing' }, { total: 4, type: 'fire' }, { total: 2, type: 'weird' }], types), [
    { value: 9, type: 'slashing' },
    { value: 4, type: 'fire' },
    { value: 2, type: '' },
  ]);
  assert.deepEqual(dnd5eDamages([{ total: 7, type: 'healing' }], types), [{ value: 7, type: 'healing' }]);
  assert.deepEqual(dnd5eDamages([{ total: 0, type: 'fire' }], types), []);
});

test('deathSaveUpdates follows 5e: nat 20 revives, third success stabilizes, nat 1 is two failures', async () => {
  const { deathSaveUpdates } = await import('./actions.js');
  assert.deepEqual(deathSaveUpdates({ success: 1, failure: 0 }, { total: 22, natural: 20 }), { 'system.attributes.death.success': 0, 'system.attributes.death.failure': 0, 'system.attributes.hp.value': 1 });
  assert.deepEqual(deathSaveUpdates({ success: 2, failure: 1 }, { total: 12, natural: 12 }), { 'system.attributes.death.success': 0, 'system.attributes.death.failure': 0 });
  assert.deepEqual(deathSaveUpdates({ success: 0, failure: 0 }, { total: 15, natural: 15 }), { 'system.attributes.death.success': 1 });
  assert.deepEqual(deathSaveUpdates({ success: 0, failure: 2 }, { total: 1, natural: 1 }), { 'system.attributes.death.failure': 3 });
  assert.deepEqual(deathSaveUpdates({ success: 0, failure: 0 }, { total: 5, natural: 5 }), { 'system.attributes.death.failure': 1 });
});
