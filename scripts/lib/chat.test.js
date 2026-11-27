import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollChatData, findExisting } from './chat.js';

const base = {
  id: 4,
  at: '2026-11-26T18:30:00.000Z',
  kind: 'check',
  label: 'Athletics',
  formula: '1d20+12',
  terms: [
    { type: 'dice', count: 1, faces: 20, results: [14], kept: [true], sign: 1 },
    { type: 'number', value: 12, sign: 1 },
  ],
  total: 26,
  natural: 14,
  userName: 'Bob',
};

test('check with DC shows DC and degree', () => {
  const { flavor, content } = rollChatData({ ...base, dc: 20, degree: 2 }, 'Valeros');
  assert.match(flavor, /^🎲 Rolled in Discord · /);
  assert.match(content, /Athletics/);
  assert.match(content, /26/);
  assert.match(content, /DC 20/);
  assert.match(content, /Success/);
});

test('check without DC has no DC line', () => {
  const { content } = rollChatData(base, 'Valeros');
  assert.ok(!content.includes('DC'));
});

test('dropped dice are struck through', () => {
  const roll = { ...base, terms: [{ type: 'dice', count: 2, faces: 20, results: [3, 17], kept: [false, true], sign: 1, mod: 'kh', modCount: 1 }] };
  assert.match(rollChatData(roll, 'X').content, /<s>3<\/s>, 17/);
});

test('situational modifier is shown', () => {
  const roll = { ...base, modifier: 2, baseMod: 12, total: 28 };
  assert.match(rollChatData(roll, 'X').content, /\+2 situational/);
});

test('HTML in labels is escaped', () => {
  const { content } = rollChatData({ ...base, label: '<img src=x onerror=alert(1)>' }, 'X');
  assert.ok(!content.includes('<img'));
  assert.ok(content.includes('&lt;img'));
});

test('findExisting matches by roll id flag', () => {
  const msgs = [
    { id: 'a', flags: {} },
    { id: 'b', flags: { 'pf2e-discord-roller': { rollId: 3 } } },
    { id: 'c', flags: { 'pf2e-discord-roller': { rollId: 4 } } },
  ];
  assert.equal(findExisting(msgs, 4).id, 'c');
  assert.equal(findExisting(msgs, 9), undefined);
});

test('damage roll shows parts with types', () => {
  const roll = { id: 5, at: base.at, kind: 'critical', label: 'Longbow Critical Damage (piercing)', total: 7, terms: [], parts: [{ formula: '2*(1d8+1+1d4)+1d10', type: 'piercing', total: 7, text: '2 * (1d8 [1] + 1 + 1d4 [1]) + 1d10 [1]' }] };
  assert.match(rollChatData(roll, 'Flint').content, /2 \* \(1d8 \[1\] \+ 1 \+ 1d4 \[1\]\) \+ 1d10 \[1\] piercing/);
});

test('showOutcome:false hides DC and degree from the public card', () => {
  const { content } = rollChatData({ ...base, dc: 20, degree: 2 }, 'Valeros', { showOutcome: false });
  assert.ok(!content.includes('DC'));
  assert.ok(!content.includes('Success'));
});

test('outcomeHtml renders DC and degree', async () => {
  const { outcomeHtml } = await import('./chat.js');
  assert.match(outcomeHtml({ dc: 20, degree: 3 }), /DC 20 · <span class="criticalSuccess">Critical Success<\/span>/);
  assert.equal(outcomeHtml({}), '');
});
