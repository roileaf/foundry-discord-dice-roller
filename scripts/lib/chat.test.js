import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollChatData, findExisting, outcomeHtml } from './chat.js';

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
  baseMod: 12,
  modifier: 0,
  userName: 'Bob',
};

test('card has header, die chip, modifier and framed total', () => {
  const { flavor, content } = rollChatData(base, 'Valeros');
  assert.match(flavor, /Rolled in Discord · /);
  assert.match(content, /<h3>Athletics<\/h3>/);
  assert.match(content, /<span class="dr-kind">Check<\/span>/);
  assert.match(content, /<span class="dr-die d20">14<\/span>/);
  assert.match(content, /<span class="dr-mod">\+12<\/span>/);
  assert.match(content, /<div class="dr-total">26<\/div>/);
});

test('speaker name is not repeated inside the card', () => {
  assert.ok(!rollChatData(base, 'Valeros').content.includes('Valeros'));
});

test('natural 20 and 1 get max/min chips', () => {
  assert.match(rollChatData({ ...base, natural: 20 }, 'X').content, /dr-die d20 max">20</);
  assert.match(rollChatData({ ...base, natural: 1 }, 'X').content, /dr-die d20 min">1</);
});

test('outcome shows DC and colored degree', () => {
  const { content } = rollChatData({ ...base, dc: 20, degree: 2 }, 'Valeros');
  assert.match(content, /<div class="dr-outcome success">/);
  assert.match(content, /DC 20/);
  assert.match(content, /Success/);
});

test('no DC means no outcome block', () => {
  const { content } = rollChatData(base, 'Valeros');
  assert.ok(!content.includes('DC'));
  assert.ok(!content.includes('dr-outcome'));
});

test('showOutcome:false hides DC and degree from the public card', () => {
  const { content } = rollChatData({ ...base, dc: 20, degree: 2 }, 'Valeros', { showOutcome: false });
  assert.ok(!content.includes('DC'));
  assert.ok(!content.includes('Success'));
});

test('situational modifier gets its own chip and tag', () => {
  const { content } = rollChatData({ ...base, modifier: 2, total: 28 }, 'X');
  assert.match(content, /<span class="dr-mod situational">\+2<\/span>/);
  assert.match(content, /<span class="dr-tag">Situational \+2<\/span>/);
});

test('secret tag', () => {
  assert.match(rollChatData({ ...base, secret: true }, 'X').content, /<span class="dr-tag secret">Secret<\/span>/);
});

test('free roll dice chips mark dropped dice', () => {
  const roll = { ...base, kind: 'free', label: '2d20kh1', natural: undefined, baseMod: undefined, terms: [{ type: 'dice', count: 2, faces: 20, results: [3, 17], kept: [false, true], sign: 1, mod: 'kh', modCount: 1 }] };
  const { content } = rollChatData(roll, 'X');
  assert.match(content, /<span class="dr-die d20 discarded">3<\/span><span class="dr-die d20">17<\/span>/);
  assert.match(content, /<span class="dr-kind">Roll<\/span>/);
});

test('damage parts render as chips with damage type', () => {
  const roll = { id: 5, at: base.at, kind: 'critical', label: 'Longbow Critical Damage (piercing)', total: 7, terms: [], parts: [{ formula: '2*(1d8+1+1d4)+1d10', type: 'piercing', total: 7, text: '2 * (1d8 [1] + 1 + 1d4 [1]) + 1d10 [1]' }] };
  const { content } = rollChatData(roll, 'Flint');
  assert.match(content, /2 × \(<span class="dr-die d8">1<\/span> \+ 1 \+ <span class="dr-die d4">1<\/span>\) \+ <span class="dr-die d10">1<\/span>/);
  assert.match(content, /<span class="dr-dmg-type">piercing<\/span>/);
  assert.match(content, /<span class="dr-kind">Critical Damage<\/span>/);
});

test('HTML in labels is escaped', () => {
  const { content } = rollChatData({ ...base, label: '<img src=x onerror=alert(1)>' }, 'X');
  assert.ok(!content.includes('<img'));
  assert.ok(content.includes('&lt;img'));
});

test('outcomeHtml renders DC and degree, empty when unknown', () => {
  assert.match(outcomeHtml({ dc: 20, degree: 3 }), /<div class="dr-outcome criticalSuccess"><span class="dr-dc">DC 20<\/span><span class="dr-degree">Critical Success<\/span><\/div>/);
  assert.equal(outcomeHtml({}), '');
});

test('outcomeHtml gmOnly marks the block', () => {
  assert.match(outcomeHtml({ dc: 20, degree: 1 }, { gmOnly: true }), /class="dr-outcome failure dr-gm-outcome"/);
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
