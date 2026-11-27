import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkRoll, strikeRoll, damageRoll, spellAttackRoll, freeRoll } from '../src/rolls.js';

const snapshot = JSON.parse(readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));
const valeros = snapshot.actors[0];
const ezren = snapshot.actors[1];
const mid = () => 0.5; // d20 -> 11

test('check uses stat modifier plus extra modifier', () => {
  const r = checkRoll(valeros, 'athletics', { modifier: 2, rng: mid });
  assert.equal(r.kind, 'check');
  assert.equal(r.actorId, 'actorA');
  assert.equal(r.label, 'Athletics');
  assert.equal(r.natural, 11);
  assert.equal(r.total, 11 + 12 + 2);
  assert.equal(r.modifier, 2);
  assert.equal(r.dc, undefined);
  assert.equal(r.degree, undefined);
});

test('check with dc computes degree', () => {
  const r = checkRoll(valeros, 'athletics', { dc: 20, rng: mid });
  assert.equal(r.dc, 20);
  assert.equal(r.degree, 2);
});

test('unknown stat throws', () => {
  assert.throws(() => checkRoll(valeros, 'nope', { rng: mid }), /unknown-stat/);
});

test('strike uses MAP variant', () => {
  const r = strikeRoll(valeros, 'longsword', { map: 2, rng: mid });
  assert.equal(r.kind, 'strike');
  assert.equal(r.total, 11 + 8);
  assert.equal(r.strikeSlug, 'longsword');
  assert.match(r.label, /Longsword/);
  assert.match(r.label, /MAP/);
});

test('unknown strike throws', () => {
  assert.throws(() => strikeRoll(valeros, 'axe', { rng: mid }), /unknown-strike/);
});

test('damage rolls formula and keeps damage type in label', () => {
  const r = damageRoll(valeros, 'longsword', { rng: () => 0 });
  assert.equal(r.kind, 'damage');
  assert.equal(r.total, 5);
  assert.match(r.label, /slashing/);
});

test('critical uses critDamage', () => {
  const r = damageRoll(valeros, 'longsword', { critical: true, rng: () => 0 });
  assert.equal(r.kind, 'critical');
  assert.equal(r.total, 2 + 8);
});

test('damage handles PF2e multi-part formulas', () => {
  const actor = { ...valeros, strikes: [{ slug: 'flame', label: 'Flaming Sword', attack: [10], damage: '(1d8 + 4) slashing + 1d6 fire', critDamage: '' }] };
  const r = damageRoll(actor, 'flame', { rng: () => 0 });
  assert.equal(r.total, 1 + 4 + 1);
  assert.match(r.label, /slashing/);
  assert.match(r.label, /fire/);
});

test('spell attack uses first entry by default', () => {
  const r = spellAttackRoll(ezren, { rng: mid });
  assert.equal(r.kind, 'spell');
  assert.equal(r.total, 11 + 13);
});

test('spell attack without spellcasting throws', () => {
  assert.throws(() => spellAttackRoll(valeros, { rng: mid }), /no-spellcasting/);
});

test('free roll has no actor', () => {
  const r = freeRoll('2d6+1', { rng: () => 0 });
  assert.equal(r.kind, 'free');
  assert.equal(r.actorId, undefined);
  assert.equal(r.total, 3);
});

test('critical damage with PF2e doubling formula', () => {
  const actor = { ...valeros, strikes: [{ slug: 'bow', label: 'Longbow', attack: [14], damage: '1d8 + 1 + 1d4 piercing', critDamage: '2 * (1d8 + 1 + 1d4) + 1d10 piercing' }] };
  const r = damageRoll(actor, 'bow', { critical: true, rng: () => 0 });
  assert.equal(r.total, 7);
  assert.match(r.label, /piercing/);
  assert.equal(r.parts[0].text, '2 * (1d8 [1] + 1 + 1d4 [1]) + 1d10 [1]');
});
