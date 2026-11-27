import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { publicRollEmbed, gmDmEmbed, revealText, breakdown } from '../src/embeds.js';
import { checkRoll, freeRoll } from '../src/rolls.js';

const snapshot = JSON.parse(readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));
const valeros = snapshot.actors[0];
const mid = () => 0.5;

test('public embed never shows DC or degree', () => {
  const roll = checkRoll(valeros, 'athletics', { dc: 27, rng: mid });
  const e = publicRollEmbed(roll, valeros, 2);
  const text = JSON.stringify(e);
  assert.ok(!text.includes('27'));
  assert.ok(!/success|failure/i.test(text));
  assert.match(e.title, /Valeros/);
  assert.match(e.title, /Athletics/);
  assert.equal(e.footer.text, 'Stats synced 2 days ago');
});

test('stale snapshot footer warns', () => {
  const roll = checkRoll(valeros, 'athletics', { rng: mid });
  assert.match(publicRollEmbed(roll, valeros, 15).footer.text, /^⚠️ Stats are 15 days old/);
});

test('fresh snapshot footer says today', () => {
  const roll = checkRoll(valeros, 'athletics', { rng: mid });
  assert.equal(publicRollEmbed(roll, valeros, 0).footer.text, 'Stats synced today');
});

test('breakdown for d20 roll with situational modifier', () => {
  const roll = checkRoll(valeros, 'athletics', { modifier: 2, rng: mid });
  assert.equal(breakdown(roll), '1d20 [11] + 12 + 2 (situational) = **25**');
});

test('breakdown for free roll marks dropped dice', () => {
  const roll = freeRoll('3d6kh2+1', { rng: (() => { const v = [0, 0.5, 0.99]; let i = 0; return () => v[i++]; })() });
  assert.equal(breakdown(roll), '3d6kh2 [~~1~~, 4, 6] + 1 = **11**');
});

test('free roll embed uses user name and has no footer', () => {
  const roll = freeRoll('1d6', { rng: () => 0 });
  const e = publicRollEmbed(roll, null, null, { userName: 'Bob' });
  assert.match(e.title, /Bob/);
  assert.equal(e.footer, undefined);
});

test('GM DM shows DC and degree when known', () => {
  const roll = checkRoll(valeros, 'athletics', { dc: 20, rng: mid });
  const e = gmDmEmbed(roll, valeros, 'https://discord.com/channels/1/2/3');
  const text = JSON.stringify(e);
  assert.ok(text.includes('20'));
  assert.ok(text.includes('Success'));
  assert.equal(e.url, 'https://discord.com/channels/1/2/3');
});

test('GM DM without DC says DC not set', () => {
  const roll = checkRoll(valeros, 'athletics', { rng: mid });
  const e = gmDmEmbed(roll, valeros, null);
  assert.ok(JSON.stringify(e).includes('not set'));
});

test('revealText shows outcome only', () => {
  assert.equal(revealText({ degree: 2, dc: 20 }), 'Outcome: Success');
});

import { damageRoll } from '../src/rolls.js';

test('breakdown for damage shows parts with types', () => {
  const actor = { ...valeros, strikes: [{ slug: 'bow', label: 'Longbow', attack: [14], damage: '1d8 + 1 piercing + 1d6 fire', critDamage: '' }] };
  const roll = damageRoll(actor, 'bow', { rng: () => 0 });
  assert.equal(breakdown(roll), '1d8 [1] + 1 piercing + 1d6 [1] fire = **3**');
});
