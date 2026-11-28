import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollRollable, damagePartial, judge, RULES, MODES } from '../src/rules.js';

/** rng value that makes a d<faces> land on n. */
const face = (faces, n) => (n - 1) / faces + 0.001;
/** Deterministic rng from a list of [faces, value] pairs, in roll order. */
const dice = (...pairs) => {
  let i = 0;
  return () => {
    const p = pairs[Math.min(i++, pairs.length - 1)];
    return face(p[0], p[1]);
  };
};

const pf2 = { key: 'skill:athletics', label: 'Athletics', group: 'Skill', dice: 'd20', mod: 12, rule: 'pf2e-degrees', modes: [] };
const fiveSkill = { key: 'skill:ath', label: 'Athletics', group: 'Skill', dice: 'd20', mod: 5, rule: 'pass-fail', modes: ['advantage', 'disadvantage'] };
const fiveAttack = { ...fiveSkill, key: 'attack:x', label: 'Longsword', group: 'Attack', critOnNat: true, damage: { normal: '1d8+3 slashing', critical: '2d8+3 slashing' } };
const death = { key: 'death', label: 'Death Save', group: 'Save', dice: 'd20', mod: 0, rule: 'dnd5e-death-save', modes: ['advantage', 'disadvantage'], dc: 10 };
const flat = { key: 'flat:11', label: 'Flat Check DC 11', group: 'Other', dice: 'd20', mod: 0, rule: 'flat', modes: [], dc: 11 };
const dsTest = { key: 'test:might', label: 'Might Test', group: 'Test', dice: '2d10', mod: 2, rule: 'ds-tiers', modes: ['edge', 'bane', 'double-edge', 'double-bane'], test: true };
const dsAbility = { ...dsTest, key: 'ability:1', label: 'Mind Spike', group: 'Ability', test: undefined, tiers: ['2 damage', '4 damage', '6 damage; slowed'] };
const duality = { key: 'trait:agility', label: 'Agility', group: 'Trait', dice: 'duality', mod: 2, rule: 'duality', modes: ['advantage', 'disadvantage'] };
const reaction = { ...duality, key: 'reaction:agility', label: 'Agility Reaction', rule: 'duality-reaction' };

test('rule and mode names', () => {
  assert.deepEqual([...RULES].sort(), ['damage', 'dnd5e-death-save', 'ds-tiers', 'duality', 'duality-reaction', 'flat', 'info', 'pass-fail', 'pf2e-degrees', 'spell-save', 'total'].sort());
  assert.deepEqual([...MODES].sort(), ['advantage', 'bane', 'disadvantage', 'double-bane', 'double-edge', 'edge'].sort());
});

test('pf2e-degrees rolls d20 + mod, needs a DC, judged with degrees', () => {
  const r = rollRollable(pf2, { rng: dice([20, 11]) });
  assert.equal(r.natural, 11);
  assert.equal(r.total, 23);
  assert.equal(r.needs, 'dc');
  assert.equal(r.key, 'skill:athletics');
  assert.deepEqual(judge(r, 20), { outcome: 'Success', degree: 2, success: true });
  assert.deepEqual(judge(r, 33), { outcome: 'Critical Failure', degree: 0, success: false });
});

test('pf2e natural 20 is called out publicly', () => {
  assert.equal(rollRollable(pf2, { rng: dice([20, 20]) }).publicResult, 'Natural 20!');
});

test('situational modifier and variant', () => {
  const strike = { ...pf2, key: 'strike:x', variants: [{ label: 'MAP 2', mod: 7 }, { label: 'MAP 3', mod: 2 }] };
  const r = rollRollable(strike, { variant: 1, modifier: 1, rng: dice([20, 10]) });
  assert.equal(r.total, 10 + 7 + 1);
  assert.equal(r.variantLabel, 'MAP 2 (−5)');
  assert.equal(r.baseMod, 7);
  assert.equal(r.modifier, 1);
});

test('flat check is public pass/fail against its DC', () => {
  assert.equal(rollRollable(flat, { rng: dice([20, 11]) }).publicResult, 'Success (DC 11)');
  const f = rollRollable(flat, { rng: dice([20, 10]) });
  assert.equal(f.publicResult, 'Failure (DC 11)');
  assert.equal(f.needs, null);
});

test('5e advantage keeps highest, disadvantage lowest', () => {
  const a = rollRollable(fiveSkill, { mode: 'advantage', rng: dice([20, 4], [20, 15]) });
  assert.deepEqual(a.d20s, [4, 15]);
  assert.equal(a.natural, 15);
  assert.equal(a.total, 20);
  assert.equal(a.mode, 'advantage');
  const d = rollRollable(fiveSkill, { mode: 'disadvantage', rng: dice([20, 4], [20, 15]) });
  assert.equal(d.natural, 4);
  assert.equal(d.total, 9);
});

test('5e skill nat 20 is not highlighted; judged pass/fail', () => {
  const r = rollRollable(fiveSkill, { rng: dice([20, 20]) });
  assert.equal(r.publicResult, undefined);
  assert.equal(r.needs, 'dc');
  assert.deepEqual(judge(rollRollable(fiveSkill, { rng: dice([20, 10]) }), 15), { outcome: 'Success', degree: 2, success: true });
  assert.deepEqual(judge(rollRollable(fiveSkill, { rng: dice([20, 9]) }), 15), { outcome: 'Failure', degree: 1, success: false });
});

test('5e attack: nat 20 critical hit, nat 1 miss, auto hit/miss when judged', () => {
  const crit = rollRollable(fiveAttack, { rng: dice([20, 20]) });
  assert.equal(crit.critical, true);
  assert.equal(crit.publicResult, 'Critical hit!');
  assert.equal(judge(crit, 30).outcome, 'Critical hit');
  const miss = rollRollable(fiveAttack, { rng: dice([20, 1]) });
  assert.equal(miss.publicResult, 'Miss');
  assert.equal(judge(miss, 2).outcome, 'Miss');
  assert.equal(judge(rollRollable(fiveAttack, { rng: dice([20, 12]) }), 17).outcome, 'Hit');
});

test('5e death saves', () => {
  assert.equal(rollRollable(death, { rng: dice([20, 10]) }).publicResult, 'Success');
  assert.equal(rollRollable(death, { rng: dice([20, 9]) }).publicResult, 'Failure');
  assert.equal(rollRollable(death, { rng: dice([20, 20]) }).publicResult, 'Regain 1 HP');
  assert.equal(rollRollable(death, { rng: dice([20, 1]) }).publicResult, 'Two failures');
  assert.equal(rollRollable(death, { rng: dice([20, 10]) }).needs, null);
});

test('Draw Steel tier thresholds', () => {
  const tier = (a, b) => rollRollable({ ...dsTest, mod: 0 }, { rng: dice([10, a], [10, b]) }).tier;
  assert.equal(tier(5, 6), 1); // 11
  assert.equal(tier(6, 6), 2); // 12
  assert.equal(tier(8, 8), 2); // 16
  assert.equal(tier(8, 9), 3); // 17
});

test('Draw Steel natural 19-20 is tier 3 critical', () => {
  const r = rollRollable({ ...dsTest, mod: -5 }, { mode: 'bane', rng: dice([10, 9], [10, 10]) });
  assert.equal(r.tier, 3);
  assert.equal(r.critical, true);
  assert.deepEqual(r.d10s, [9, 10]);
});

test('Draw Steel edge/bane and double edge/bane', () => {
  assert.equal(rollRollable(dsTest, { mode: 'edge', rng: dice([10, 4], [10, 4]) }).total, 12);
  assert.equal(rollRollable(dsTest, { mode: 'bane', rng: dice([10, 4], [10, 4]) }).total, 8);
  assert.equal(rollRollable({ ...dsTest, mod: 0 }, { mode: 'double-edge', rng: dice([10, 2], [10, 3]) }).tier, 2);
  assert.equal(rollRollable({ ...dsTest, mod: 0 }, { mode: 'double-bane', rng: dice([10, 2], [10, 3]) }).tier, 1);
  assert.equal(rollRollable({ ...dsTest, mod: 0 }, { mode: 'double-edge', rng: dice([10, 9], [10, 9]) }).tier, 3);
});

test('Draw Steel public result shows tier and effect text', () => {
  const r = rollRollable(dsAbility, { rng: dice([10, 6], [10, 6]) });
  assert.equal(r.publicResult, 'Tier 2 — 4 damage');
  assert.equal(r.needs, null);
  assert.equal(rollRollable(dsTest, { rng: dice([10, 6], [10, 6]) }).needs, 'difficulty');
});

test('Draw Steel test outcomes by difficulty', () => {
  const at = (a, b) => rollRollable({ ...dsTest, mod: 0 }, { rng: dice([10, a], [10, b]) });
  const t1 = at(3, 3);
  const t2 = at(6, 7);
  const t3 = at(8, 9);
  assert.equal(judge(t1, 'easy').outcome, 'Success with a consequence');
  assert.equal(judge(t2, 'easy').outcome, 'Success');
  assert.equal(judge(t3, 'easy').outcome, 'Success with a reward');
  assert.equal(judge(t1, 'medium').outcome, 'Failure');
  assert.equal(judge(t2, 'medium').outcome, 'Success with a consequence');
  assert.equal(judge(t3, 'medium').outcome, 'Success');
  assert.equal(judge(t1, 'hard').outcome, 'Failure with a consequence');
  assert.equal(judge(t2, 'hard').outcome, 'Failure');
  assert.equal(judge(t3, 'hard').outcome, 'Success');
  assert.equal(judge(at(10, 10), 'hard').outcome, 'Success with a reward');
});

test('duality: Hope, Fear, critical', () => {
  const hope = rollRollable(duality, { rng: dice([12, 9], [12, 4]) });
  assert.equal(hope.hope, 9);
  assert.equal(hope.fear, 4);
  assert.equal(hope.total, 15);
  assert.equal(hope.publicResult, 'with Hope');
  assert.equal(rollRollable(duality, { rng: dice([12, 3], [12, 7]) }).publicResult, 'with Fear');
  const crit = rollRollable(duality, { rng: dice([12, 6], [12, 6]) });
  assert.equal(crit.critical, true);
  assert.equal(crit.publicResult, 'Critical Success');
  assert.equal(hope.needs, 'dc');
});

test('duality advantage and disadvantage add/subtract a d6', () => {
  const a = rollRollable(duality, { mode: 'advantage', rng: dice([12, 5], [12, 4], [6, 3]) });
  assert.equal(a.total, 5 + 4 + 2 + 3);
  const d = rollRollable(duality, { mode: 'disadvantage', rng: dice([12, 5], [12, 4], [6, 3]) });
  assert.equal(d.total, 5 + 4 + 2 - 3);
});

test('duality judged against Difficulty; crit always succeeds', () => {
  assert.equal(judge(rollRollable(duality, { rng: dice([12, 9], [12, 4]) }), 15).outcome, 'Success with Hope');
  assert.equal(judge(rollRollable(duality, { rng: dice([12, 3], [12, 7]) }), 15).outcome, 'Failure with Fear');
  assert.equal(judge(rollRollable(duality, { rng: dice([12, 1], [12, 1]) }), 30).outcome, 'Critical Success');
});

test('reaction rolls have no Hope or Fear', () => {
  const r = rollRollable(reaction, { rng: dice([12, 9], [12, 4]) });
  assert.equal(r.publicResult, undefined);
  assert.equal(rollRollable(reaction, { rng: dice([12, 6], [12, 6]) }).publicResult, 'Critical');
  assert.equal(judge(r, 10).outcome, 'Success');
});

test('damage and total rules roll a formula', () => {
  const hd = { key: 'hd:fighter', label: 'Hit Die (Fighter)', group: 'Other', dice: '1d10+2', mod: 0, rule: 'damage', modes: [] };
  const r = rollRollable(hd, { rng: dice([10, 4]) });
  assert.equal(r.total, 6);
  assert.equal(r.needs, null);
  const t = rollRollable({ ...hd, rule: 'total', dice: '1d6', mod: 1 }, { rng: dice([6, 3]) });
  assert.equal(t.total, 4);
});

test('bad mode and info rule throw', () => {
  assert.throws(() => rollRollable(fiveSkill, { mode: 'edge', rng: dice([20, 5]) }), /bad-mode/);
  assert.throws(() => rollRollable({ ...flat, rule: 'info' }, {}), /info-rule/);
});

test('damagePartial normal and critical', () => {
  const n = damagePartial(fiveAttack, { critical: false, rng: dice([8, 5]) });
  assert.equal(n.kind, 'damage');
  assert.equal(n.total, 8);
  const c = damagePartial(fiveAttack, { critical: true, rng: dice([8, 5], [8, 6]) });
  assert.equal(c.kind, 'critical');
  assert.equal(c.total, 14);
  assert.match(c.label, /Critical/);
});

import { parseDamage } from '../src/rules.js';

test('parseDamage splits typed groups, keeps PF2e crit doubling', () => {
  assert.deepEqual(parseDamage('(1d8 + 4) slashing + 1d6 fire'), [{ formula: '(1d8+4)', type: 'slashing' }, { formula: '1d6', type: 'fire' }]);
  assert.deepEqual(parseDamage('2 * (1d8 + 1 + 1d4) + 1d10 piercing'), [{ formula: '2*(1d8+1+1d4)+1d10', type: 'piercing' }]);
});

test('damagePartial handles multi-type damage', () => {
  const r = damagePartial({ key: 'k', label: 'Flaming Sword', group: 'Attack', damage: { normal: '(1d8 + 4) slashing + 1d6 fire' } }, { rng: () => 0 });
  assert.equal(r.total, 6);
  assert.match(r.label, /slashing, fire/);
});

test('damagePartial uses a damage variant when chosen', () => {
  const r = { key: 'k', label: 'Kris', group: 'Attack', damage: { normal: '2d4+3 piercing', critical: '2 * (2d4 + 3) piercing' }, damageVariants: [{ label: 'vs off-guard', normal: '2d4+3+1d4 piercing', critical: '2 * (2d4 + 3 + 1d4) piercing' }] };
  const n = damagePartial(r, { variant: 0, rng: () => 0 });
  assert.equal(n.total, 1 + 1 + 3 + 1);
  assert.match(n.label, /vs off-guard/);
  const c = damagePartial(r, { critical: true, variant: 0, rng: () => 0 });
  assert.equal(c.total, 2 * (1 + 1 + 3 + 1));
  const base = damagePartial(r, { rng: () => 0 });
  assert.equal(base.total, 5);
  assert.ok(!/off-guard/.test(base.label));
});
