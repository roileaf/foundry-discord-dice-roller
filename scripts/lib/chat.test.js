import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollChatData, findExisting, outcomeHtml } from './chat.js';

const base = {
  id: 4,
  at: '2026-11-26T18:30:00.000Z',
  kind: 'roll',
  rule: 'pf2e-degrees',
  group: 'Skill',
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
  assert.match(content, /<span class="dr-kind">Skill<\/span>/);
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
  const { content } = rollChatData({ ...base, dc: 20, outcome: 'Success', degree: 2 }, 'Valeros');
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
  const { content } = rollChatData({ ...base, dc: 20, outcome: 'Success', degree: 2 }, 'Valeros', { showOutcome: false });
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
  const roll = { ...base, kind: 'free', group: undefined, label: '2d20kh1', natural: undefined, baseMod: undefined, terms: [{ type: 'dice', count: 2, faces: 20, results: [3, 17], kept: [false, true], sign: 1, mod: 'kh', modCount: 1 }] };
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
  assert.match(outcomeHtml({ dc: 20, outcome: 'Critical Success', degree: 3 }), /<div class="dr-outcome criticalSuccess"><span class="dr-dc">DC 20<\/span><span class="dr-degree">Critical Success<\/span><\/div>/);
  assert.equal(outcomeHtml({}), '');
});

test('outcomeHtml gmOnly marks the block', () => {
  assert.match(outcomeHtml({ dc: 20, outcome: 'Failure', degree: 1 }, { gmOnly: true }), /class="dr-outcome failure dr-gm-outcome"/);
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

test('duality card: Hope and Fear chips and result', () => {
  const roll = {
    ...base, rule: 'duality', group: 'Trait', label: 'Agility', natural: undefined, baseMod: 2, total: 15, hope: 9, fear: 4,
    terms: [{ type: 'dice', count: 1, faces: 12, results: [9], kept: [true], sign: 1, hope: true }, { type: 'dice', count: 1, faces: 12, results: [4], kept: [true], sign: 1, fear: true }, { type: 'number', value: 2, sign: 1 }],
    publicResult: 'with Hope',
  };
  const { content } = rollChatData(roll, 'X');
  assert.match(content, /<span class="dr-die d12 hope">9<\/span>/);
  assert.match(content, /<span class="dr-die d12 fear">4<\/span>/);
  assert.match(content, /<div class="dr-result hope">with Hope<\/div>/);
});

test('duality advantage d6 chip is shown with its sign', () => {
  const roll = {
    ...base, rule: 'duality', natural: undefined, baseMod: 0, total: 10, hope: 5, fear: 4, mode: 'disadvantage',
    terms: [{ type: 'dice', count: 1, faces: 12, results: [5], kept: [true], sign: 1, hope: true }, { type: 'dice', count: 1, faces: 12, results: [4], kept: [true], sign: 1, fear: true }, { type: 'dice', count: 1, faces: 6, results: [3], kept: [true], sign: -1 }, { type: 'number', value: 0, sign: 1 }],
  };
  assert.match(rollChatData(roll, 'X').content, /<span class="dr-op">−<\/span><span class="dr-die d6">3<\/span>/);
});

test('Draw Steel card: d10 chips, tier badge and effect; difficulty hidden', () => {
  const roll = {
    ...base, rule: 'ds-tiers', group: 'Ability', label: 'Mind Spike', natural: 12, baseMod: 2, total: 14, d10s: [6, 6], tier: 2,
    terms: [{ type: 'dice', count: 2, faces: 10, results: [6, 6], kept: [true, true], sign: 1 }, { type: 'number', value: 2, sign: 1 }],
    publicResult: 'Tier 2 — 4 damage', difficulty: 'hard', outcome: 'Failure', degree: 1,
  };
  const { content } = rollChatData(roll, 'X', { showOutcome: false });
  assert.match(content, /<span class="dr-die d10">6<\/span><span class="dr-die d10">6<\/span>/);
  assert.match(content, /<div class="dr-tier tier-2">Tier 2<\/div>/);
  assert.match(content, /<div class="dr-result">4 damage<\/div>/);
  assert.ok(!content.includes('Hard'));
  assert.ok(!content.includes('Failure'));
});

test('advantage card shows both d20s and a mode tag', () => {
  const roll = { ...base, rule: 'pass-fail', d20s: [4, 15], natural: 15, baseMod: 5, total: 20, mode: 'advantage', terms: [{ type: 'dice', count: 2, faces: 20, results: [4, 15], kept: [false, true], sign: 1 }, { type: 'number', value: 5, sign: 1 }] };
  const { content } = rollChatData(roll, 'X');
  assert.match(content, /<span class="dr-die d20 discarded">4<\/span><span class="dr-die d20">15<\/span>/);
  assert.match(content, /<span class="dr-tag">Advantage<\/span>/);
});

test('public result line (death save)', () => {
  assert.match(rollChatData({ ...base, rule: 'dnd5e-death-save', natural: 20, total: 20, baseMod: 0, publicResult: 'Regain 1 HP' }, 'X').content, /<div class="dr-result">Regain 1 HP<\/div>/);
});

test('outcomeHtml for a difficulty, and legacy v1 flags', () => {
  assert.match(outcomeHtml({ difficulty: 'hard', outcome: 'Failure', degree: 1 }), /<span class="dr-dc">Hard<\/span><span class="dr-degree">Failure<\/span>/);
  assert.match(outcomeHtml({ dc: 20, degree: 2 }), /<span class="dr-degree">Success<\/span>/);
});

import { rollFlags } from './chat.js';

test('cards from before the rename (old module id) are still found and read', () => {
  const msgs = [
    { id: 'old', flags: { 'pf2e-discord-roller': { rollId: 7, dc: 20, degree: 2 } } },
    { id: 'new', flags: { 'discord-roller': { rollId: 8 } } },
    { id: 'squire', flags: { squire: { rollId: 9 } } },
  ];
  assert.equal(findExisting(msgs, 7).id, 'old');
  assert.equal(findExisting(msgs, 8).id, 'new');
  assert.equal(findExisting(msgs, 9).id, 'squire');
  assert.deepEqual(rollFlags(msgs[0]), { rollId: 7, dc: 20, degree: 2 });
  assert.deepEqual(rollFlags(msgs[1]), { rollId: 8 });
  assert.equal(rollFlags({ flags: {} }), null);
});

test('outcome says AC for attacks, Difficulty for Daggerheart, DC otherwise', () => {
  assert.match(outcomeHtml({ group: 'Attack', rule: 'pf2e-degrees', dc: 11, outcome: 'Critical Success', degree: 3 }), /<span class="dr-dc">AC 11<\/span>/);
  assert.match(outcomeHtml({ group: 'Trait', rule: 'duality', dc: 15, outcome: 'Success with Hope', degree: 2 }), /<span class="dr-dc">Difficulty 15<\/span>/);
  assert.match(outcomeHtml({ group: 'Skill', rule: 'pf2e-degrees', dc: 20, outcome: 'Success', degree: 2 }), /<span class="dr-dc">DC 20<\/span>/);
});

test('attack card shows AC when the outcome is visible', () => {
  const { content } = rollChatData({ ...base, group: 'Attack', label: 'Kris', dc: 11, outcome: 'Critical Success', degree: 3 }, 'X');
  assert.match(content, /AC 11/);
});

test('save-only spell (no damage) has no total line', () => {
  const { content } = rollChatData({ id: 9, label: 'Fear (Will, DC 20)', rule: 'spell-save', kind: 'spell-save', total: null, publicResult: 'Saves rolled for 1 creature — the GM has the results', at: '2026-01-01T00:00:00Z' }, 'Ezren');
  assert.ok(!content.includes('dr-total'));
  assert.ok(!content.includes('null'));
});

test('kingdom kinds are labelled Kingdom', () => {
  const { content } = rollChatData({ ...base, kind: 'kingdom', group: undefined, label: 'Collect Taxes (Trade)' }, null);
  assert.match(content, /<span class="dr-kind">Kingdom<\/span>/);
  assert.match(rollChatData({ ...base, kind: 'kingdom-activity', group: undefined }, null).content, /<span class="dr-kind">Kingdom<\/span>/);
});
