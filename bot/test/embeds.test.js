import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicRollEmbed, gmDmEmbed, gmButtons, revealText, expression } from '../src/embeds.js';
import { rollRollable, damagePartial, judge } from '../src/rules.js';

const face = (faces, n) => (n - 1) / faces + 0.001;
const dice = (...pairs) => {
  let i = 0;
  return () => face(...pairs[Math.min(i++, pairs.length - 1)]);
};
const actor = { actorId: 'a1', name: 'Valeros', img: 'http://x/v.webp' };
const at = '2026-11-27T08:16:13.000Z';

const pf2 = { key: 'skill:athletics', label: 'Athletics', group: 'Skill', dice: 'd20', mod: 12, rule: 'pf2e-degrees', modes: [] };
const five = { key: 'skill:ath', label: 'Athletics', group: 'Skill', dice: 'd20', mod: 5, rule: 'pass-fail', modes: ['advantage', 'disadvantage'] };
const dsTest = { key: 'test:might', label: 'Might Test', group: 'Test', dice: '2d10', mod: 2, rule: 'ds-tiers', modes: ['edge'], test: true };
const dsAbility = { ...dsTest, key: 'ability:1', label: 'Mind Spike', group: 'Ability', test: undefined, tiers: ['2 damage', '4 damage', '6 damage'] };
const duality = { key: 'trait:agility', label: 'Agility', group: 'Trait', dice: 'duality', mod: 2, rule: 'duality', modes: ['advantage'] };
const attack = { key: 'attack:x', label: 'Longsword', group: 'Attack', dice: 'd20', mod: 5, rule: 'pass-fail', modes: [], critOnNat: true, damage: { normal: '1d8+3 slashing', critical: '2d8+3 slashing' } };

const stored = (partial, extra = {}) => ({ ...partial, id: 7, at, userName: 'Roi', ...extra });

test('public embed: portrait header, icon title, big total, small expression', () => {
  const e = publicRollEmbed(stored(rollRollable(pf2, { rng: dice([20, 11]) })), actor, 2);
  assert.equal(e.author.name, 'Valeros');
  assert.equal(e.author.icon_url, 'http://x/v.webp');
  assert.equal(e.title, '🎲 Athletics');
  assert.equal(e.description, '## 23\n-# 1d20 [11] + 12');
  assert.equal(e.footer.text, 'Stats synced 2 days ago');
  assert.equal(e.timestamp, at);
});

test('public embed never shows DC or judged outcome', () => {
  const roll = rollRollable(pf2, { rng: dice([20, 11]) });
  const judged = stored(roll, { dc: 31, ...judge(roll, 31) });
  const text = JSON.stringify(publicRollEmbed(judged, actor, 0));
  assert.ok(!text.includes('31'));
  assert.ok(!/failure|success/i.test(text));
});

test('advantage shows both d20s and a mode tag', () => {
  const e = publicRollEmbed(stored(rollRollable(five, { mode: 'advantage', rng: dice([20, 4], [20, 15]) })), actor, 0);
  assert.equal(e.description, '## 20\n-# 2d20 [~~4~~, 15] + 5 · Advantage');
});

test('Draw Steel ability shows tier and effect publicly', () => {
  const e = publicRollEmbed(stored(rollRollable(dsAbility, { rng: dice([10, 6], [10, 6]) })), actor, 0);
  assert.equal(e.title, '✨ Mind Spike');
  assert.match(e.description, /\n🏅 \*\*Tier 2 — 4 damage\*\*$/);
  assert.match(e.description, /-# 2d10 \[6, 6\] \+ 2/);
});

test('duality shows Hope and Fear dice and result', () => {
  const e = publicRollEmbed(stored(rollRollable(duality, { mode: 'advantage', rng: dice([12, 9], [12, 4], [6, 3]) })), actor, 0);
  assert.equal(e.title, '🌗 Agility');
  assert.match(e.description, /-# Hope \[9\] \+ Fear \[4\] \+ 1d6 \[3\] \+ 2 · Advantage/);
  assert.match(e.description, /🌕 \*\*with Hope\*\*/);
});

test('attack crit shows critical hit; damage embed uses parts', () => {
  const crit = publicRollEmbed(stored(rollRollable(attack, { rng: dice([20, 20]) })), actor, 0);
  assert.equal(crit.title, '🗡️ Longsword');
  assert.match(crit.description, /💥 \*\*Critical hit!\*\*/);
  const dmg = publicRollEmbed(stored(damagePartial(attack, { critical: true, rng: dice([8, 5], [8, 6]) })), actor, 0);
  assert.equal(dmg.title, '💥 Longsword Critical Damage (slashing)');
  assert.equal(dmg.description, '## 14\n-# 2d8 [5, 6] + 3 slashing');
});

test('variant label shows as a tag', () => {
  const strike = { ...pf2, key: 'strike:x', label: 'Longsword', group: 'Attack', variants: [{ label: 'MAP 2', mod: 7 }] };
  assert.match(publicRollEmbed(stored(rollRollable(strike, { variant: 1, rng: dice([20, 10]) })), actor, 0).description, /-# 1d20 \[10\] \+ 7 · MAP 2 \(−5\)$/);
});

test('stale snapshot footer warns', () => {
  assert.match(publicRollEmbed(stored(rollRollable(pf2, { rng: dice([20, 5]) })), actor, 15).footer.text, /^⚠️ Stats are 15 days old/);
});

test('GM DM for a DC roll: fields, campaign footer, Set DC button', () => {
  const roll = stored(rollRollable(pf2, { rng: dice([20, 11]) }));
  const e = gmDmEmbed(roll, actor, 'https://discord.com/channels/1/2/3', { campaign: 'Kingmaker' });
  assert.deepEqual(e.fields.map((f) => [f.name, f.value]), [['DC', '❔ Not set'], ['Outcome', '⏳ Waiting for DC']]);
  assert.match(e.footer.text, /Kingmaker/);
  assert.equal(e.url, 'https://discord.com/channels/1/2/3');
  const ids = JSON.stringify(gmButtons(roll));
  assert.ok(ids.includes('dr:setdc:7'));
  assert.ok(!ids.includes('dr:reveal'));
});

test('GM DM after judging shows outcome and Reveal', () => {
  const partial = rollRollable(pf2, { rng: dice([20, 11]) });
  const roll = stored(partial, { dc: 20, ...judge(partial, 20) });
  const e = gmDmEmbed(roll, actor, null, { campaign: 'K' });
  assert.deepEqual(e.fields.map((f) => f.value), ['**20**', '✅ **Success**']);
  const ids = JSON.stringify(gmButtons(roll));
  assert.ok(!ids.includes('dr:setdc'));
  assert.ok(ids.includes('dr:reveal:7'));
  assert.equal(revealText(roll), 'Outcome: Success');
});

test('Draw Steel test DM offers difficulty buttons; ability DM offers none', () => {
  const t = stored(rollRollable(dsTest, { rng: dice([10, 6], [10, 6]) }));
  const ids = JSON.stringify(gmButtons(t));
  for (const d of ['easy', 'medium', 'hard']) assert.ok(ids.includes(`dr:diff:7:${d}`));
  assert.deepEqual(gmDmEmbed(t, actor, null, {}).fields.map((f) => f.name), ['Difficulty', 'Outcome']);
  assert.deepEqual(gmButtons(stored(rollRollable(dsAbility, { rng: dice([10, 6], [10, 6]) }))), []);
});

test('secret roll: purple, footer note, no Reveal', () => {
  const partial = rollRollable(pf2, { rng: dice([20, 11]) });
  const roll = stored(partial, { secret: true, dc: 20, ...judge(partial, 20) });
  const e = gmDmEmbed(stored(partial, { secret: true }), actor, null, {});
  assert.equal(e.color, 0x9b59b6);
  assert.match(e.footer.text, /🤫 Secret roll/);
  assert.ok(!JSON.stringify(gmButtons(roll)).includes('dr:reveal'));
});

test('expression for a formula roll', () => {
  const hd = { key: 'hd', label: 'Hit Die', group: 'Other', dice: '1d10+2', mod: 0, rule: 'damage', modes: [] };
  assert.equal(expression(rollRollable(hd, { rng: dice([10, 4]) })), '1d10 [4] + 2');
});

test('attacks use AC wording; Daggerheart uses Difficulty', () => {
  const atk = stored(rollRollable({ ...pf2, key: 'strike:x', label: 'Kris', group: 'Attack' }, { rng: dice([20, 10]) }));
  assert.equal(gmDmEmbed(atk, actor, null, {}).fields[0].name, 'AC');
  assert.match(gmDmEmbed(atk, actor, null, {}).fields[1].value, /Waiting for AC/);
  assert.ok(JSON.stringify(gmButtons(atk)).includes('"label":"Set AC"'));
  const dh = stored(rollRollable(duality, { rng: dice([12, 9], [12, 4]) }));
  assert.equal(gmDmEmbed(dh, actor, null, {}).fields[0].name, 'Difficulty');
  assert.ok(JSON.stringify(gmButtons(dh)).includes('"label":"Set Difficulty"'));
});

test('after a hit, GM DM offers "ask for damage" buttons with the matching one highlighted', () => {
  const strike = { ...pf2, key: 'strike:x', label: 'Kris', group: 'Attack', damage: { normal: '1d4', critical: '2d4' } };
  const partial = rollRollable(strike, { rng: dice([20, 10]) }); // 22
  const hit = stored({ ...partial, hasDamage: true, hasCritical: true }, { dc: 20, ...judge(partial, 20) });
  const btns = gmButtons(hit)[0].components.filter((b) => b.custom_id.startsWith('dr:askdmg'));
  assert.deepEqual(btns.map((b) => [b.custom_id, b.label]), [['dr:askdmg:7:normal', 'Ask for damage']]);
  const critHit = stored({ ...partial, hasDamage: true, hasCritical: true }, { dc: 12, ...judge(partial, 12) });
  const cbtns = gmButtons(critHit)[0].components.filter((b) => b.custom_id.startsWith('dr:askdmg'));
  assert.deepEqual(cbtns.map((b) => [b.custom_id, b.label]), [['dr:askdmg:7:critical', 'Ask for critical damage']]);
  const critNoCritFormula = stored({ ...partial, hasDamage: true, hasCritical: false }, { dc: 12, ...judge(partial, 12) });
  assert.ok(JSON.stringify(gmButtons(critNoCritFormula)).includes('dr:askdmg:7:normal'));
  const miss = stored({ ...partial, hasDamage: true, hasCritical: true }, { dc: 30, ...judge(partial, 30) });
  assert.ok(!JSON.stringify(gmButtons(miss)).includes('askdmg'));
  const asked = stored({ ...partial, hasDamage: true, hasCritical: true }, { dc: 20, ...judge(partial, 20), damageAsked: true });
  assert.ok(!JSON.stringify(gmButtons(asked)).includes('askdmg'));
});

test('ordinal: 1st 2nd 3rd 4th 11th 12th 13th 21st 22nd', async () => {
  const { ordinal } = await import('../src/embeds.js');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
});

test('kingdom card names the settlement whose structure bonuses applied, and the leader bonus', () => {
  const base = { id: 1, worldId: 'w', kind: 'kingdom', label: 'Request Foreign Aid', total: 14, formula: '1d20+3', terms: [], needs: 'dc', settlement: 'Oakvale', leader: 'ruler', leaderBonus: 2 };
  const text = JSON.stringify(gmDmEmbed(base, null, null, {}));
  assert.match(text, /Oakvale: structure bonuses included; ruler bonus \+2/);
  assert.doesNotMatch(JSON.stringify(gmDmEmbed({ ...base, settlement: undefined }, null, null, {})), /structure bonuses/);
});
