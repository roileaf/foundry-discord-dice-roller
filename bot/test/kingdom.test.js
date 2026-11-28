import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RESOURCE_PATHS, DEGREE_KEYS, activityChoices, skillChoices, kingdomRoll, effectsOf, effectOps,
  statusLines, collectPartial, upkeepPartial, eventPartial, endTurnPartial, notAppliedText, eventRoll,
} from '../src/kingdom.js';

const K = JSON.parse(readFileSync(new URL('./fixtures/worlds.json', import.meta.url), 'utf8'))[0].kingdom;
const rng = () => 0.5; // d20 -> 11, d8 -> 5, d4 -> 3

test('kingdomRoll judges a numeric DC (Failure at total 16 vs DC 22)', () => {
  const r = kingdomRoll(K, 'collect-taxes', 'trade', { rng });
  assert.equal(r.kind, 'kingdom');
  assert.equal(r.rule, 'pf2e-degrees');
  assert.equal(r.key, 'kingdom:collect-taxes:trade');
  assert.equal(r.label, 'Collect Taxes (Trade)');
  assert.equal(r.natural, 11);
  assert.equal(r.total, 16);
  assert.equal(r.dc, 22);
  assert.equal(r.presetDc, true);
  assert.equal(r.degree, 1);
  assert.equal(r.outcome, 'Failure');
  assert.equal(r.needs, null);
  assert.equal(r.terms[0].results[0], 11);
});

test('kingdomRoll with modifier 6 succeeds and effectsOf gives the Unrest effect', () => {
  const r = kingdomRoll(K, 'collect-taxes', 'trade', { modifier: 6, rng });
  assert.equal(r.total, 22);
  assert.equal(r.degree, 2);
  assert.equal(r.modifier, 6);
  const fx = effectsOf(r);
  assert.equal(fx.length, 1);
  assert.deepEqual([fx[0].resource, fx[0].amount, fx[0].sign], ['Unrest', 1, -1]);
});

test('effectsOf prefers roll.effects and adds modifier effects', () => {
  assert.deepEqual(DEGREE_KEYS, ['criticalFailure', 'failure', 'success', 'criticalSuccess']);
  assert.deepEqual(effectsOf({ effects: [{ label: 'x' }] }), [{ label: 'x' }]);
  const modifier = { name: 'm', value: 1 };
  const roll = { degree: 2, outcomes: { success: { effects: [], modifiers: [{ modifier, label: 'Bonus' }] } } };
  assert.deepEqual(effectsOf(roll), [{ label: 'Bonus', ops: [{ op: 'addModifier', modifier }] }]);
});

test('custom DC needs a GM-set dc and has no outcome', () => {
  const r = kingdomRoll(K, 'celebrate-holiday', 'folklore', { rng });
  assert.equal(r.needs, 'dc');
  assert.equal(r.outcome, undefined);
  assert.equal(r.dc, undefined);
  assert.equal(r.fortune, true);
});

test('negotiation DC comes from the group, or needs dc without one', () => {
  const r = kingdomRoll(K, 'request-foreign-aid', 'statecraft', { groupIndex: 0, rng });
  assert.equal(r.dc, 25);
  assert.equal(r.presetDc, true);
  assert.equal(kingdomRoll(K, 'request-foreign-aid', 'statecraft', { rng }).needs, 'dc');
});

test('negotiationOrControl uses max(control, group) plus adjustment', () => {
  // control 22 < group 25 -> 25 + 2
  assert.equal(kingdomRoll(K, 'diplomatic-overture', 'politics', { groupIndex: 0, rng }).dc, 27);
  const K2 = { ...K, groups: [{ name: 'Weak', negotiationDC: 15 }] };
  assert.equal(kingdomRoll(K2, 'diplomatic-overture', 'politics', { groupIndex: 0, rng }).dc, 24);
});

test('kingdomRoll throws on unknown activity or skill', () => {
  assert.throws(() => kingdomRoll(K, 'nope', 'trade', { rng }), /activity/);
  assert.throws(() => kingdomRoll(K, 'collect-taxes', 'nope', { rng }), /skill/);
});

test('skillChoices lists only skills meeting the minimum rank', () => {
  assert.deepEqual(skillChoices(K, 'collect-taxes'), [{ name: 'Trade (+5)', value: 'trade' }]);
  assert.deepEqual(skillChoices(K, 'request-foreign-aid'), []);
});

test('activityChoices filters by query', () => {
  assert.equal(activityChoices(K, '').length, K.activities.length);
  assert.deepEqual(activityChoices(K, 'taxes'), [{ name: 'Collect Taxes', value: 'collect-taxes' }]);
});

test('RESOURCE_PATHS maps resources', () => {
  assert.deepEqual(RESOURCE_PATHS.Unrest, { now: 'unrest', next: 'unrest' });
  assert.equal(RESOURCE_PATHS.Crime.now, 'ruin.crime.value');
  assert.equal(RESOURCE_PATHS.Infamy.now, 'fame.now');
  assert.equal(RESOURCE_PATHS.Food.now, 'commodities.now.food');
});

test('effectOps rolls dice amounts', () => {
  assert.deepEqual(
    effectOps({ resource: 'Unrest', amount: '1d4', sign: 1 }, K, rng),
    { ops: [{ path: 'unrest', delta: 3 }], label: 'gain 1d4 Unrest → 3' },
  );
  assert.deepEqual(effectOps({ resource: 'Fame', amount: 1, sign: -1 }, K, rng).ops, [{ path: 'fame.now', delta: -1 }]);
  assert.deepEqual(effectOps({ resource: 'ResourcePoints', amount: 2, sign: 1, nextTurn: true }, K, rng).ops, [{ path: 'resourcePoints.next', delta: 2 }]);
});

test('effectOps for RolledResourceDice and manual effects', () => {
  assert.deepEqual(
    effectOps({ resource: 'RolledResourceDice', amount: 2, sign: 1 }, K, rng),
    { ops: [{ path: 'resourcePoints.now', delta: 10 }], label: 'gain 2 resource dice → 10 RP' },
  );
  assert.throws(() => effectOps({ manual: true, label: 'gain 1 Event' }, K, rng), /manual/);
});

test('collectPartial rolls the resource dice and gains worksite commodities, never food', () => {
  const p = collectPartial(K, rng);
  assert.equal(p.kind, 'kingdom-collect');
  assert.equal(p.total, 45);
  const ops = p.effects[0].ops;
  assert.deepEqual(ops, [
    { path: 'resourcePoints.now', delta: 45 },
    { path: 'commodities.now.lumber', delta: 2 },
    { path: 'commodities.now.ore', delta: 1 },
    { path: 'resourceDice.now', set: 0 },
  ]);
  // an older module snapshot with a food worksite still gains no food
  const old = collectPartial({ ...K, worksites: { food: 3, lumber: 0 } }, rng);
  assert.ok(!old.effects[0].ops.some((o) => /food/.test(o.path)));
});

test('collectPartial names what Discord does not count', () => {
  assert.deepEqual(collectPartial(K, rng).notes, ['Resource dice modifier "Bounty" (unsupported)']);
  assert.equal(collectPartial({ ...K, collectUnknown: undefined }, rng).notes, undefined);
});

test('upkeepPartial pays food and adds shortfall unrest', () => {
  const p = upkeepPartial(K);
  assert.equal(p.kind, 'kingdom-upkeep');
  const ops = p.effects.flatMap((e) => e.ops ?? []);
  assert.deepEqual(ops.find((o) => o.path === 'commodities.now.food'), { path: 'commodities.now.food', delta: -2 });
  assert.ok(p.effects.some((e) => e.resource === 'Unrest' && e.amount === '1d4' && /shortfall/.test(e.label)));
  assert.ok(p.effects.some((e) => e.resource === 'Unrest' && e.amount === 1 && e.sign === 1));
  const fed = upkeepPartial({ ...K, commodities: { ...K.commodities, food: 5 } });
  assert.ok(!fed.effects.some((e) => /shortfall/.test(e.label)));
});

test('upkeepPartial pays Kingmaker Tools consumption (farmlands and food sources off) and names unknown parts', () => {
  const p = upkeepPartial({ ...K, consumption: { now: 5, armies: 1, farmlands: 2, food: 2, total: 2, unknown: ['Consumption modifier "Famine"'] } });
  const ops = p.effects.flatMap((e) => e.ops ?? []);
  assert.deepEqual(ops.find((o) => o.path === 'commodities.now.food'), { path: 'commodities.now.food', delta: -2 });
  assert.ok(!p.effects.some((e) => /shortfall/.test(e.label)));
  assert.deepEqual(p.notes, ['Consumption modifier "Famine"']);
  // nothing to pay
  const none = upkeepPartial({ ...K, unrestIncrease: { total: 0 }, consumption: { now: 1, farmlands: 3, total: 0, unknown: [] } });
  assert.deepEqual(none.effects, []);
  // an older snapshot without a total: now + armies
  const old = upkeepPartial({ ...K, consumption: { now: 1, armies: 1 } });
  assert.deepEqual(old.effects.flatMap((e) => e.ops ?? []).find((o) => o.path === 'commodities.now.food'), { path: 'commodities.now.food', delta: -2 });
});

test('eventPartial: no event when the d20 is under the DC', () => {
  const p = eventPartial(K, rng);
  assert.equal(p.kind, 'kingdom-event');
  assert.equal(p.natural, 11);
  assert.equal(p.event, undefined);
  assert.deepEqual(p.effects[0].ops, [{ path: 'turnsWithoutEvent', delta: 1 }]);
});

test('eventPartial: an event resets the counter', () => {
  const p = eventPartial({ ...K, eventDC: 11 }, rng);
  assert.equal(p.event.title, 'Bandit Activity');
  assert.match(p.publicResult, /Event! Bandit Activity/);
  assert.equal(p.effects[0].label, 'event: Bandit Activity');
  assert.deepEqual(p.effects[0].ops, [{ path: 'turnsWithoutEvent', set: 0 }]);
});

test('endTurnPartial and statusLines', () => {
  const p = endTurnPartial();
  assert.equal(p.kind, 'kingdom-endturn');
  assert.deepEqual(p.effects, [{ label: 'End the turn', ops: [{ op: 'endTurn' }] }]);
  const lines = statusLines(K);
  assert.ok(Array.isArray(lines) && lines.length > 0);
  assert.ok(lines.some((l) => /Unrest/.test(l)));
  assert.ok(lines.some((l) => l.includes('Food 2/8 · 3 consumed (+ modifiers)')));
});

test('notAppliedText: the fixed v1 list plus what the module skipped, within an embed field', () => {
  const text = notAppliedText(K);
  for (const part of [/Feat and feature modifiers/, /Leadership-modifier mode/, /Army penalties/, /Leader thing/]) assert.match(text, part);
  const many = notAppliedText({ ...K, skipped: Array.from({ length: 60 }, (_, i) => `Modifier "Something long number ${i}" not applied (unsupported condition @leader)`) });
  assert.ok(many.length <= 1024);
  assert.match(many, /more$/);
});

test('a ruler rolling a leadership activity adds the ruler bonus; other leaders and other phases do not', () => {
  const base = kingdomRoll(K, 'request-foreign-aid', 'statecraft', { rng });
  const ruler = kingdomRoll(K, 'request-foreign-aid', 'statecraft', { leader: 'ruler', rng });
  assert.equal(ruler.mod, base.mod + 2);
  assert.equal(ruler.total, base.total + 2);
  assert.equal(ruler.modifier, 0); // the bonus is part of the base, not the situational modifier
  assert.equal(kingdomRoll(K, 'request-foreign-aid', 'statecraft', { leader: 'counselor', rng }).mod, base.mod);
  const tax = kingdomRoll(K, 'collect-taxes', 'trade', { rng });
  assert.equal(kingdomRoll(K, 'collect-taxes', 'trade', { leader: 'ruler', rng }).mod, tax.mod);
  assert.equal(kingdomRoll({ ...K, leaderMods: undefined }, 'request-foreign-aid', 'statecraft', { leader: 'ruler', rng }).mod, base.mod);
});

test('statusLines names the settlement and shows storage per commodity', () => {
  const lines = statusLines(K);
  assert.ok(lines.includes('Settlement: Oakvale (capital)'));
  assert.ok(lines.some((l) => l.includes('Food 2/8') && l.includes('Lumber 0/8') && l.includes('Stone 0/8')));
  assert.ok(!statusLines({ ...K, settlement: null }).some((l) => /^Settlement:/.test(l)));
  assert.ok(statusLines({ ...K, storage: 8 }).some((l) => l.includes('Food 2/8'))); // an older numeric snapshot
});

test('the not-applied list no longer names structure bonuses', () => {
  assert.doesNotMatch(notAppliedText(K), /Structure bonuses/);
});

// --- event checks ---

test('eventRoll: DC is Control DC + the event modifier; mod adds event mods and the structure bonus', () => {
  const r = eventRoll(K, 'bandit-activity', 'trade', { rng });
  assert.equal(r.kind, 'kingdom-eventcheck');
  assert.equal(r.eventId, 'bandit-activity');
  assert.equal(r.stage, 0);
  assert.equal(r.skill, 'trade');
  assert.equal(r.dc, 24); // 22 + 2
  assert.equal(r.presetDc, true);
  assert.equal(r.mod, 5); // trade 5, event -1, structure +1
  assert.equal(r.total, 16);
  assert.equal(r.outcome, 'Failure');
  assert.equal(r.outcomes.failure.text, 'Bandits raid a caravan.');
  assert.deepEqual(effectsOf(r).map((e) => e.label), ['lose 2 RP']);
  assert.equal(r.continuous, true);
  assert.deepEqual(r.resolvedOn, ['criticalSuccess']);
  assert.equal(r.stageCount, 2);
});

test("eventRoll: the leader bonus applies only for the stage's leader", () => {
  const base = eventRoll(K, 'bandit-activity', 'trade', { rng }).mod;
  assert.equal(eventRoll(K, 'bandit-activity', 'trade', { leader: 'general', rng }).mod, base + 2);
  assert.equal(eventRoll(K, 'bandit-activity', 'trade', { leader: 'ruler', rng }).mod, base);
  // stage 2 is the ruler's
  const s1 = eventRoll(K, 'bandit-activity', 'politics', { stage: 1, rng }).mod;
  assert.equal(eventRoll(K, 'bandit-activity', 'politics', { stage: 1, leader: 'ruler', rng }).mod, s1 + 2);
  assert.equal(eventRoll(K, 'bandit-activity', 'politics', { stage: 1, modifier: 3, rng }).mod, s1 + 3);
  assert.equal(eventRoll(K, 'bandit-activity', 'politics', { stage: 1, rng }).outcomes.success.text, 'The bandits scatter.');
});

test("eventRoll refuses a skill the stage doesn't allow, an unknown event or stage", () => {
  assert.throws(() => eventRoll(K, 'bandit-activity', 'trade', { stage: 1, rng }), /bad-skill/);
  assert.throws(() => eventRoll(K, 'nope', 'trade', { rng }), /bad-event/);
  assert.throws(() => eventRoll(K, 'bandit-activity', 'trade', { stage: 5, rng }), /bad-stage/);
});

test('kingdomRoll carries the activity costs; effectsOf lists them first, tagged cost', () => {
  const cost = { resource: 'ResourcePoints', amount: 1, sign: -1, nextTurn: false, label: 'lose 1 RP' };
  const k = { ...K, activities: [{ ...K.activities[0], costs: [cost] }] };
  const r = kingdomRoll(k, 'collect-taxes', 'trade', { modifier: 7, rng });
  assert.deepEqual(r.costs, [cost]);
  assert.deepEqual(effectsOf(r).map((e) => [e.label, !!e.cost]), [['lose 1 RP', true], ['lose 1 Unrest', false]]);
  // costs come first whatever the degree, so their indices never move
  assert.deepEqual(effectsOf({ ...r, degree: undefined }).map((e) => e.label), ['lose 1 RP']);
  assert.equal(kingdomRoll(K, 'collect-taxes', 'trade', { rng }).costs, undefined);
});

test('effectOps: a rolled RD gain that also raises Crime by as much', () => {
  const done = effectOps({ resource: 'RolledResourceDice', amount: 1, sign: 1, nextTurn: false, also: 'Crime', label: 'x' }, K, rng);
  assert.deepEqual(done.ops, [{ path: 'resourcePoints.now', delta: 5 }, { path: 'ruin.crime.value', delta: 5 }]);
  assert.equal(done.label, 'gain 1 resource die → 5 RP and 5 Crime');
});

test('effectsOf: an event check keeps the choice groups of its stage outcome', () => {
  const effects = [{ resource: 'Crime', amount: 1, sign: 1, label: 'a', choice: { group: 1, option: 1 } }, { resource: 'Unrest', amount: 1, sign: 1, label: 'b', choice: { group: 1, option: 2 } }];
  const roll = { kind: 'kingdom-eventcheck', degree: 1, outcomes: { failure: { effects, modifiers: [] } } };
  assert.deepEqual(effectsOf(roll).map((e) => e.choice.option), [1, 2]);
});
