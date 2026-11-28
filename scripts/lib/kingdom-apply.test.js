import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyKingdomOps } from './kingdom-apply.js';

function makeK(extra = {}) {
  return {
    size: 30,
    unrest: 1,
    fame: { now: 1, next: 2 },
    resourcePoints: { now: 3, next: 5 },
    resourceDice: { now: 3, next: 5 },
    consumption: { now: 3, next: 5 },
    commodities: {
      now: { food: 2, lumber: 10, luxuries: 0, ore: 0, stone: 0 },
      next: { food: 1, lumber: 0, luxuries: 0, ore: 0, stone: 0 },
    },
    ruin: {
      corruption: { value: 0, threshold: 10, penalty: 0 },
      crime: { value: 9, threshold: 10, penalty: 1 },
      decay: { value: 0, threshold: 10, penalty: 0 },
      strife: { value: 0, threshold: 10, penalty: 0 },
    },
    modifiers: [],
    ...extra,
  };
}

test('delta and clamp at zero', () => {
  assert.equal(applyKingdomOps(makeK(), [{ path: 'unrest', delta: 2 }]).kingdom.unrest, 3);
  assert.equal(applyKingdomOps(makeK(), [{ path: 'unrest', delta: -5 }]).kingdom.unrest, 0);
});

test('set works and input is not mutated', () => {
  const k = makeK();
  const out = applyKingdomOps(k, [{ path: 'unrest', set: 7 }]);
  assert.equal(out.kingdom.unrest, 7);
  assert.equal(k.unrest, 1);
});

test('non-whitelisted path throws', () => {
  assert.throws(() => applyKingdomOps(makeK(), [{ path: 'items', delta: 1 }]), /not allowed/);
});

test('storage clamp on commodity gains', () => {
  const up = (lumber, delta) =>
    applyKingdomOps(makeK({ commodities: { now: { food: 0, lumber, luxuries: 0, ore: 0, stone: 0 }, next: {} } }), [
      { path: 'commodities.now.lumber', delta },
    ]).kingdom.commodities.now.lumber;
  assert.equal(up(10, 5), 12);
  assert.equal(up(15, 2), 15);
  assert.equal(up(15, -3), 12);
});

test('per-commodity storage clamps each commodity separately', () => {
  const k = makeK({
    commodities: {
      now: { food: 5, lumber: 5, luxuries: 0, ore: 0, stone: 0 },
      next: { food: 5, lumber: 5, luxuries: 0, ore: 0, stone: 0 },
    },
  });
  const storage = { food: 8, lumber: 6, luxuries: 4, ore: 4, stone: 4 };
  const gain = applyKingdomOps(k, [{ path: 'commodities.now.food', delta: 10 }, { path: 'commodities.now.lumber', delta: 10 }], { storage }).kingdom;
  assert.equal(gain.commodities.now.food, 8);
  assert.equal(gain.commodities.now.lumber, 6);
  const turn = applyKingdomOps(k, [{ op: 'endTurn' }], { storage }).kingdom;
  assert.equal(turn.commodities.now.food, 8);
  assert.equal(turn.commodities.now.lumber, 6);
  // a missing commodity falls back to the size band; a number still applies to all
  assert.equal(applyKingdomOps(k, [{ path: 'commodities.now.ore', delta: 99 }], { storage: { food: 8 } }).kingdom.commodities.now.ore, 12);
  assert.equal(applyKingdomOps(k, [{ path: 'commodities.now.ore', delta: 99 }], { storage: 7 }).kingdom.commodities.now.ore, 7);
});

test('ruin overflow', () => {
  const r = applyKingdomOps(makeK(), [{ path: 'ruin.crime.value', delta: 4 }]);
  assert.equal(r.kingdom.ruin.crime.value, 0);
  assert.equal(r.kingdom.ruin.crime.penalty, 2);
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /Crime/);
});

test('ruin penalty at 4 does not overflow', () => {
  const k = makeK();
  k.ruin.crime = { value: 9, threshold: 10, penalty: 4 };
  const r = applyKingdomOps(k, [{ path: 'ruin.crime.value', delta: 4 }]);
  assert.equal(r.kingdom.ruin.crime.penalty, 4);
  assert.equal(r.kingdom.ruin.crime.value, 13);
});

test('endTurn rolls next into now', () => {
  const k = makeK();
  const m = [{ turns: 1 }, { turns: 2 }, { turns: 0 }, { turns: null }, {}];
  k.modifiers = m;
  const r = applyKingdomOps(k, [{ op: 'endTurn' }]).kingdom;
  assert.deepEqual(r.resourcePoints, { now: 5, next: 0 });
  assert.deepEqual(r.resourceDice, { now: 5, next: 0 });
  assert.deepEqual(r.consumption, { now: 5, next: 0 });
  assert.equal(r.fame.now, 2);
  assert.equal(r.fame.next, 0);
  assert.equal(r.commodities.now.food, 3);
  assert.equal(r.commodities.now.lumber, 10);
  assert.equal(r.commodities.next.food, 0);
  assert.deepEqual(r.modifiers.map((x) => x.turns), [1, 0, null, undefined]);
  assert.equal(m.length, 5);
});

test('endTurn clamps commodities to storage', () => {
  const k = makeK();
  k.commodities.now.lumber = 10;
  k.commodities.next.lumber = 9;
  assert.equal(applyKingdomOps(k, [{ op: 'endTurn' }]).kingdom.commodities.now.lumber, 12);
});

test('addModifier pushes a copy', () => {
  const k = makeK();
  const mod = { name: 'x', value: 1 };
  const r = applyKingdomOps(k, [{ op: 'addModifier', modifier: mod }]).kingdom;
  assert.equal(r.modifiers.length, 1);
  assert.notEqual(r.modifiers[0], mod);
  assert.deepEqual(r.modifiers[0], mod);
  assert.equal(k.modifiers.length, 0);
});

test('ruin exactly at threshold does not overflow', () => {
  const r = applyKingdomOps(makeK(), [{ path: 'ruin.crime.value', delta: 1 }]);
  assert.equal(r.kingdom.ruin.crime.value, 10);
  assert.equal(r.kingdom.ruin.crime.penalty, 1);
  assert.equal(r.notes.length, 0);
});

test('ruin overflow uses the computed thresholds Kingmaker Tools uses (automateStats)', () => {
  // stored threshold 10, computed 13: 9 + 3 = 12 stays below it
  const ctx = { ruinThresholds: { corruption: 10, crime: 13, decay: 10, strife: 10 } };
  const r = applyKingdomOps(makeK(), [{ path: 'ruin.crime.value', delta: 3 }], ctx);
  assert.equal(r.kingdom.ruin.crime.value, 12);
  assert.equal(r.kingdom.ruin.crime.penalty, 1);
  assert.equal(r.notes.length, 0);
  // and a lower computed threshold overflows where the stored one would not
  const low = applyKingdomOps(makeK(), [{ path: 'ruin.crime.value', delta: 1 }], { ruinThresholds: { crime: 8 } });
  assert.equal(low.kingdom.ruin.crime.penalty, 2);
  assert.equal(low.kingdom.ruin.crime.value, 0);
});

test('storage from the context (realm size) replaces the flag size', () => {
  const r = applyKingdomOps(makeK(), [{ path: 'commodities.now.lumber', delta: 9 }], { storage: 16 });
  assert.equal(r.kingdom.commodities.now.lumber, 16);
});

test('endTurn resets creative and supernatural solutions like Kingmaker Tools', () => {
  const r = applyKingdomOps(makeK({ creativeSolutions: 2, supernaturalSolutions: 1 }), [{ op: 'endTurn' }]).kingdom;
  assert.equal(r.creativeSolutions, 0);
  assert.equal(r.supernaturalSolutions, 0);
});

test('Fame gains are capped at settings.maximumFamePoints (default 3); never lowered by the cap', () => {
  const k = { fame: { now: 2, next: 0 } };
  assert.equal(applyKingdomOps(k, [{ path: 'fame.now', delta: 5 }]).kingdom.fame.now, 3);
  assert.equal(applyKingdomOps({ ...k, settings: { maximumFamePoints: 6 } }, [{ path: 'fame.now', delta: 5 }]).kingdom.fame.now, 6);
  assert.equal(applyKingdomOps(k, [{ path: 'fame.next', delta: 4 }]).kingdom.fame.next, 3);
  assert.equal(applyKingdomOps({ fame: { now: 5 } }, [{ path: 'fame.now', delta: 1 }]).kingdom.fame.now, 5);
  assert.equal(applyKingdomOps({ fame: { now: 5 } }, [{ path: 'fame.now', delta: -1 }]).kingdom.fame.now, 4);
});

test('addOngoingEvent adds an event at stage 0, once', () => {
  const ops = [{ op: 'addOngoingEvent', id: 'plague', settlementSceneId: 'A' }, { op: 'addOngoingEvent', id: 'plague', settlementSceneId: 'A' }];
  const r = applyKingdomOps(makeK(), ops).kingdom;
  assert.deepEqual(r.ongoingEvents, [{ id: 'plague', stage: 0, settlementSceneId: 'A' }]);
  // a different settlement is a different event; no scene for non-settlement events
  const more = applyKingdomOps(r, [{ op: 'addOngoingEvent', id: 'plague', settlementSceneId: 'B' }, { op: 'addOngoingEvent', id: 'feud' }]).kingdom;
  assert.deepEqual(more.ongoingEvents.map((e) => [e.id, e.stage, e.settlementSceneId]), [['plague', 0, 'A'], ['plague', 0, 'B'], ['feud', 0, undefined]]);
  assert.throws(() => applyKingdomOps(makeK(), [{ op: 'addOngoingEvent' }]), /event id/);
});

test('setEventStage and resolveEvent work by id; an unknown id throws "event not ongoing"', () => {
  const k = makeK({ ongoingEvents: [{ id: 'plague', stage: 0, settlementSceneId: 'A' }, { id: 'feud', stage: 0 }] });
  const staged = applyKingdomOps(k, [{ op: 'setEventStage', id: 'feud', stage: 2 }]).kingdom;
  assert.deepEqual(staged.ongoingEvents.map((e) => [e.id, e.stage]), [['plague', 0], ['feud', 2]]);
  const done = applyKingdomOps(staged, [{ op: 'resolveEvent', id: 'plague' }]).kingdom;
  assert.deepEqual(done.ongoingEvents, [{ id: 'feud', stage: 2 }]);
  assert.throws(() => applyKingdomOps(k, [{ op: 'setEventStage', id: 'nope', stage: 1 }]), /event not ongoing/);
  assert.throws(() => applyKingdomOps(k, [{ op: 'resolveEvent', id: 'nope' }]), /event not ongoing/);
  assert.throws(() => applyKingdomOps(k, [{ op: 'setEventStage', id: 'feud', stage: -1 }]), /stage/);
  // the input is not mutated; paths cannot touch ongoingEvents
  assert.equal(k.ongoingEvents.length, 2);
  assert.throws(() => applyKingdomOps(k, [{ path: 'ongoingEvents', set: 0 }]), /path not allowed/);
});
