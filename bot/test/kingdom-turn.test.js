import { test } from 'node:test';
import assert from 'node:assert/strict';
import { turnSummary, turnRolls } from '../src/kingdom-turn.js';

const kingdom = {
  name: 'Testland',
  activities: [{ id: 'collect-taxes', title: 'Collect Taxes' }, { id: 'claim-hex', title: 'Claim Hex' }, { id: 'build-structure', title: 'Build Structure' }],
  leaders: { ruler: { name: 'Valeros' }, treasurer: { name: 'Seoni' } },
};
let id = 0;
const r = (kind, extra = {}) => ({ id: ++id, kind, ...extra });
const text = (e) => JSON.stringify(e);

test('summary of a turn: upkeep, two leaders, event', () => {
  id = 0;
  const rolls = [
    r('kingdom-upkeep'),
    r('kingdom', { activityId: 'claim-hex', leader: 'treasurer', degree: 1 }),
    r('kingdom', { activityId: 'build-structure', leader: 'ruler', degree: 3 }),
    r('kingdom', { activityId: 'collect-taxes', leader: 'ruler', degree: 2 }),
    r('kingdom-event', { event: { id: 'e', title: 'Bandits' } }),
  ];
  const e = turnSummary(rolls, kingdom);
  assert.match(e.description, /✅ Upkeep/);
  assert.match(e.description, /⏳ Collect/);
  assert.match(e.description, /happened: Bandits/);
  assert.match(e.description, /⏳ End turn/);
  const commerce = e.fields.find((f) => f.name === 'Commerce').value;
  assert.match(commerce, /✅ Collect Taxes/);
  assert.match(commerce, /⏳ Improve Lifestyle/);
  assert.match(commerce, /⏳ Trade Commodities/);
  const names = e.fields.map((f) => f.name);
  assert.deepEqual(names.slice(1), ['Ruler: Valeros', 'Treasurer: Seoni']); // role order
  assert.equal(e.fields[1].value, '✨ Build Structure');
  assert.equal(e.fields[2].value, '❌ Claim Hex');
});

test('event states: none rolled yet, rolled without an event; End turn closes the turn', () => {
  id = 0;
  assert.match(turnSummary([], kingdom).description, /Event: ⏳ not rolled/);
  const rolls = [r('kingdom-event'), r('kingdom-endturn')];
  const e = turnSummary(rolls, kingdom);
  assert.match(e.description, /no event/);
  assert.match(e.description, /✅ End turn/);
});

test('a rerolled roll is replaced by its reroll; earlier turns are left out', () => {
  id = 0;
  const rolls = [
    r('kingdom', { activityId: 'claim-hex', leader: 'ruler', degree: 2 }),
    r('kingdom-endturn'),
    r('kingdom', { activityId: 'claim-hex', leader: 'ruler', degree: 1, rerolled: true }),
    r('kingdom', { activityId: 'claim-hex', leader: 'ruler', degree: 3, rerollOf: 3 }),
  ];
  const e = turnSummary(rolls, kingdom);
  assert.equal(e.fields[1].value, '✨ Claim Hex');
  assert.equal(turnRolls(rolls).since, 2);
});

test('Discord limits: long field values are clipped, at most 25 fields', () => {
  id = 0;
  const many = Array.from({ length: 300 }, () => r('kingdom', { activityId: 'claim-hex', leader: 'ruler', degree: 2 }));
  const e = turnSummary(many, kingdom);
  assert.ok(e.fields.every((f) => f.value.length <= 1024));
  assert.ok(e.fields.length <= 25);
  assert.ok(e.description.length <= 4096);
  assert.ok(text(e).length < 6000);
});

test('a secret, unrevealed roll shows 🤫 and no outcome icon; revealed shows it', () => {
  id = 0;
  const secret = r('kingdom', { activityId: 'claim-hex', leader: 'ruler', degree: 3, secret: true, revealed: false });
  const hidden = turnSummary([secret], kingdom);
  assert.equal(hidden.fields[1].value, '🤫 Claim Hex');
  assert.doesNotMatch(text(hidden), /✨|✅ Claim|❌|💥|💀/);
  const tax = r('kingdom', { activityId: 'collect-taxes', leader: 'ruler', degree: 2, secret: true, revealed: false });
  assert.doesNotMatch(turnSummary([tax], kingdom).fields[0].value, /✅ Collect Taxes/);
  assert.match(turnSummary([tax], kingdom).fields[0].value, /🤫 Collect Taxes/);
  const shown = turnSummary([{ ...secret, revealed: true }], kingdom);
  assert.equal(shown.fields[1].value, '✨ Claim Hex');
});
