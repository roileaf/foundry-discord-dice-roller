import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { createHandlers, EPHEMERAL } from '../src/handlers.js';
import { gmDmEmbed, gmButtons } from '../src/embeds.js';
import { makeClient, makeInteraction } from './fakes.js';

const worlds = JSON.parse(readFileSync(new URL('./fixtures/worlds.json', import.meta.url)));
const A = '111111111111111111'; // Valeros in Kingmaker
const GM = '999999999999999999';
const GM2 = '888888888888888888';
const STRANGER = '444444444444444444';
const mid = () => 0.5; // d20 -> 11, d8 -> 5, d4 -> 3

let store;
let client;
let h;

/** `tweak(kingdom)` may change the Kingmaker kingdom before it is stored. */
async function setup({ rng = mid, tweak } = {}) {
  store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-k-')));
  for (const w of worlds) {
    const snap = { ...structuredClone(w), syncedAt: new Date().toISOString() };
    if (snap.kingdom && tweak) tweak(snap.kingdom);
    await store.setSnapshot(snap);
  }
  client = makeClient();
  h = createHandlers({ store, gmIds: new Set([GM, GM2]), rng, client, log: { warn() {}, error() {} } });
}

const kingdom = (userId, sub, values = {}, extra = {}) =>
  makeInteraction({ commandName: 'kingdom', userId, values: { __sub: sub, ...values }, channelId: 'kchan', ...extra });
const btn = (customId, userId) => makeInteraction({ type: 'button', customId, userId, channelId: 'dm' });
const ac = (userId, values) => makeInteraction({ type: 'autocomplete', commandName: 'kingdom', userId, values: { __sub: 'roll', ...values }, channelId: 'kchan' });
const isEphemeral = (p) => p.flags === EPHEMERAL;
const allText = (x) => JSON.stringify(x);
const customIds = (payload) => (payload.components ?? []).flatMap((r) => r.components.map((c) => c.custom_id));
/** The embed without its timestamp (an ISO time can contain any digits). */
const noTime = (embed) => {
  const copy = structuredClone(embed);
  delete copy.timestamp;
  return copy;
};
const dmsTo = (userId) => client.sent.filter((s) => s.userId === userId);

beforeEach(() => setup());

test('/kingdom status shows Control DC, RP and Unrest publicly', async () => {
  const i = kingdom(A, 'status');
  await h.onCommand(i);
  const reply = i.calls.replies[0];
  assert.ok(!isEphemeral(reply));
  const text = allText(reply);
  assert.match(text, /Control DC 22/);
  assert.match(text, /Unrest 2/);
  assert.match(text, /Resource Points 3/);
});

test('/kingdom status works for anyone in a linked channel', async () => {
  const i = kingdom(STRANGER, 'status');
  await h.onCommand(i);
  assert.ok(!isEphemeral(i.calls.replies[0]));
  assert.match(allText(i.calls.replies[0]), /Control DC 22/);
});

test('/kingdom status lists what Discord does not apply', async () => {
  const i = kingdom(A, 'status');
  await h.onCommand(i);
  const field = i.calls.replies[0].embeds[0].fields.find((x) => x.name === 'Not applied by Discord');
  assert.ok(field);
  assert.doesNotMatch(field.value, /Structure bonuses/);
  assert.match(field.value, /Leader thing/);
  assert.ok(field.value.length <= 1024);
});

test('/kingdom in a world without a kingdom: ephemeral "No kingdom synced"', async () => {
  const i = kingdom(GM, 'status', {}, { channelId: 'echan' });
  await h.onCommand(i);
  assert.ok(isEphemeral(i.calls.replies[0]));
  assert.equal(
    i.calls.replies[0].content,
    'No kingdom synced for this campaign. The GM needs Kingmaker Tools active and **Sync the Kingmaker kingdom** on, then open the world.',
  );
});

test('GM /kingdom event on a 20: GM DM shows the event and an Apply for turnsWithoutEvent', async () => {
  await setup({ rng: () => 0.99 });
  const i = kingdom(GM, 'event');
  await h.onCommand(i);
  assert.match(allText(i.calls.replies[0]), /Event!/);
  const dm = dmsTo(GM)[0].payload;
  assert.match(allText(dm), /Bandit Activity/);
  assert.match(allText(dm), /Bandits raid the roads\./);
  assert.ok(customIds(dm).includes('dr:kapply:1:0'));
  const b = btn('dr:kapply:1:0', GM);
  await h.onButton(b);
  const [action] = store.pendingActions('kingmaker');
  assert.deepEqual(action.ops, [{ path: 'turnsWithoutEvent', set: 0 }]);
});

test('player roll with modifier 7: public card shows Success and its text, never the DC; GM DM has Apply', async () => {
  const i = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 });
  await h.onCommand(i);
  const embed = i.calls.replies[0].embeds[0];
  assert.equal(embed.author.name, 'Valeros');
  const pub = allText(noTime(embed));
  assert.match(pub, /## 23/);
  assert.match(pub, /Success/);
  assert.match(pub, /Unrest decreases by 1\./);
  assert.doesNotMatch(pub, /22/);
  const r = store.getRoll(1);
  assert.equal(r.kind, 'kingdom');
  assert.equal(r.actorId, 'valeros');
  for (const gm of [GM, GM2]) assert.ok(customIds(dmsTo(gm)[0].payload).includes('dr:kapply:1:0'));
  assert.ok(customIds(dmsTo(GM)[0].payload).includes('dr:kapplyall:1'));
  assert.match(allText(dmsTo(GM)[0].payload), /lose 1 Unrest/);
});

test('GM Apply queues the kingdom action once; the ack edits the GM DM with ✅', async () => {
  await h.onCommand(kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 }));
  const b = btn('dr:kapply:1:0', GM);
  await h.onButton(b);
  assert.ok(isEphemeral(b.calls.replies[0]));
  const actions = store.pendingActions('kingmaker');
  assert.equal(actions.length, 1);
  const { type, rollId, effectIndex, ops } = actions[0];
  assert.deepEqual({ type, rollId, effectIndex, ops }, { type: 'kingdom', rollId: 1, effectIndex: 0, ops: [{ path: 'unrest', delta: -1 }] });
  assert.deepEqual(store.getRoll(1).effectStates[0], { state: 'queued', label: 'lose 1 Unrest' });
  assert.match(allText(client.edits.at(-1).payload), /⏳/);
  assert.ok(!customIds(client.edits.at(-1).payload).includes('dr:kapply:1:0'));

  const again = btn('dr:kapply:1:0', GM);
  await h.onButton(again);
  assert.ok(isEphemeral(again.calls.replies[0]));
  assert.match(again.calls.replies[0].content, /Already sent/);
  assert.equal(store.pendingActions('kingmaker').length, 1);

  const edits = client.edits.length;
  await h.onActionsDone([{ rollId: 1, type: 'kingdom', effectIndex: 0, state: 'applied' }]);
  assert.ok(client.edits.length > edits);
  const effects = client.edits.at(-1).payload.embeds[0].fields.find((f) => f.name === 'Effects');
  assert.match(effects.value, /✅/);
});

test('a player cannot press Apply', async () => {
  await h.onCommand(kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 }));
  const b = btn('dr:kapply:1:0', A);
  await h.onButton(b);
  assert.match(b.calls.replies[0].content, /Only GMs/);
  assert.equal(store.pendingActions('kingmaker').length, 0);
});

test('a pre-judged Failure with no effects sends no GM DM', async () => {
  const i = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade' });
  await h.onCommand(i);
  assert.match(allText(i.calls.replies[0]), /Failure/);
  assert.equal(client.sent.length, 0);
});

test('a skill the activity does not allow is refused', async () => {
  const i = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'politics' });
  await h.onCommand(i);
  assert.ok(isEphemeral(i.calls.replies[0]));
  assert.match(i.calls.replies[0].content, /Pick one from the list/);
  assert.equal(store.getRoll(1), undefined);
});

test('/kingdom collect is GM only; the GM card totals 45 with an Apply in the DM', async () => {
  const p = kingdom(A, 'collect');
  await h.onCommand(p);
  assert.ok(isEphemeral(p.calls.replies[0]));
  assert.match(p.calls.replies[0].content, /Only GMs/);
  const g = kingdom(GM, 'collect');
  await h.onCommand(g);
  assert.match(g.calls.replies[0].embeds[0].description, /## 45/);
  // the card names what Discord leaves out
  assert.match(g.calls.replies[0].embeds[0].description, /Not counted: Resource dice modifier/);
  assert.ok(customIds(dmsTo(GM)[0].payload).includes('dr:kapply:1:0'));
});

test('/kingdom upkeep card names unsupported consumption modifiers as not counted', async () => {
  const g = kingdom(GM, 'upkeep');
  await h.onCommand(g);
  assert.match(g.calls.replies[0].embeds[0].description, /Not counted: Consumption modifier/);
});

test('/kingdom upkeep: Apply all queues every effect, rolling the shortfall', async () => {
  await h.onCommand(kingdom(GM, 'upkeep'));
  const dm = dmsTo(GM)[0].payload;
  assert.ok(customIds(dm).includes('dr:kapplyall:1'));
  const b = btn('dr:kapplyall:1', GM);
  await h.onButton(b);
  assert.ok(isEphemeral(b.calls.replies[0]));
  assert.deepEqual(
    store.pendingActions('kingmaker').map((a) => [a.effectIndex, a.ops]),
    [
      [0, [{ path: 'unrest', delta: 1 }]],
      [1, [{ path: 'commodities.now.food', delta: -2 }]],
      [2, [{ path: 'unrest', delta: 3 }]],
    ],
  );
  const again = btn('dr:kapplyall:1', GM);
  await h.onButton(again);
  assert.match(again.calls.replies[0].content, /Nothing left/);
});

test('Fame reroll: spends Fame, rerolls with the same settings; none left afterwards', async () => {
  const first = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 });
  await h.onCommand(first);
  assert.ok(customIds(first.calls.replies[0]).includes('dr:kfame:1'));
  const b = btn('dr:kfame:1', A);
  await h.onButton(b);
  const re = store.getRoll(2);
  assert.equal(re.rerollOf, 1);
  assert.equal(re.activityId, 'collect-taxes');
  assert.equal(re.skill, 'trade');
  assert.equal(re.modifier, 7);
  assert.equal(re.dc, 22);
  assert.equal(re.outcome, 'Success');
  assert.equal(store.getRoll(1).rerolled, true);
  assert.deepEqual(b.calls.messageEdits.at(-1), { components: [] });
  const spend = store.pendingActions('kingmaker').find((a) => a.rollId === 1);
  assert.deepEqual([spend.type, spend.ops], ['kingdom', [{ path: 'fame.now', delta: -1 }]]);
  // A reroll cannot be rerolled, nor can the original again.
  const twice = btn('dr:kfame:1', A);
  await h.onButton(twice);
  assert.match(twice.calls.replies[0].content, /already rerolled/);
  // Fame 1 was spent: no button on the next roll.
  const next = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade' });
  await h.onCommand(next);
  assert.ok(!customIds(next.calls.replies[0]).includes('dr:kfame:3'));
});

test('Fame reroll is refused for a fortune activity and for someone else', async () => {
  await setup({ tweak: (k) => (k.skills.folklore = { mod: 3, rank: 0, ability: 'culture', breakdown: [] }) });
  const i = kingdom(A, 'roll', { activity: 'celebrate-holiday', skill: 'folklore' });
  await h.onCommand(i);
  assert.ok(!customIds(i.calls.replies[0]).includes('dr:kfame:1'));
  const b = btn('dr:kfame:1', A);
  await h.onButton(b);
  assert.ok(isEphemeral(b.calls.replies[0]));
  assert.match(b.calls.replies[0].content, /fortune/);
  assert.equal(store.getRoll(2), undefined);

  await h.onCommand(kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade' }));
  const other = btn('dr:kfame:2', '222222222222222222');
  await h.onButton(other);
  assert.match(other.calls.replies[0].content, /Only the person who rolled/);
});

test('a once-per-turn activity rolled again before End Turn is flagged in the GM DM', async () => {
  await setup({ tweak: (k) => (k.activities[0].oncePerRound = true) });
  const roll = () => h.onCommand(kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 }));
  await roll();
  assert.doesNotMatch(allText(dmsTo(GM)[0].payload), /already done this turn/);
  await roll();
  assert.match(allText(dmsTo(GM)[1].payload), /already done this turn/);
  await h.onCommand(kingdom(GM, 'endturn'));
  await roll();
  assert.doesNotMatch(allText(dmsTo(GM).at(-1).payload), /already done this turn/);
});

test('a once-per-turn repeat DMs the GM even when nothing is left to apply', async () => {
  await setup({ tweak: (k) => (k.activities[0].oncePerRound = true) });
  const roll = () => h.onCommand(kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade' })); // Failure, no effects
  await roll();
  assert.equal(dmsTo(GM).length, 0);
  await roll();
  assert.equal(dmsTo(GM).length, 1);
  assert.match(allText(dmsTo(GM)[0].payload), /already done this turn/);
});

test('autocomplete: activities with a check only; skills for Collect Taxes', async () => {
  await setup({
    tweak: (k) => k.activities.push({ id: 'claim-hex', title: 'Claim Hex', dc: 'none', skills: { trade: 0 }, outcomes: {} }),
  });
  const a = ac(A, { __focused: { name: 'activity', value: '' } });
  await h.onAutocomplete(a);
  const ids = a.calls.responds[0].map((c) => c.value);
  assert.ok(ids.includes('collect-taxes'));
  assert.ok(!ids.includes('claim-hex'));
  const s = ac(A, { activity: 'collect-taxes', __focused: { name: 'skill', value: '' } });
  await h.onAutocomplete(s);
  assert.deepEqual(s.calls.responds[0], [{ name: 'Trade (+5)', value: 'trade' }]);
  const g = ac(A, { activity: 'request-foreign-aid', __focused: { name: 'group', value: '' } });
  await h.onAutocomplete(g);
  assert.deepEqual(g.calls.responds[0], [{ name: 'Pitax', value: '0' }]);
});

test('GM DM marks manual effects "apply in Foundry" without an Apply button', () => {
  const roll = { id: 7, kind: 'kingdom-upkeep', rule: 'info', label: 'X', effects: [{ label: 'claim a hex', manual: true }, { label: 'gain 1 Unrest', resource: 'Unrest', amount: 1, sign: 1 }], effectStates: [null, { state: 'failed', label: 'gain 1 Unrest', error: 'boom' }] };
  const field = gmDmEmbed(roll, null, null).fields.find((f) => f.name === 'Effects');
  assert.match(field.value, /claim a hex.*apply in Foundry/);
  assert.match(field.value, /⚠️ gain 1 Unrest.*boom/);
  const ids = gmButtons(roll).flatMap((r) => r.components.map((c) => c.custom_id));
  assert.deepEqual(ids, ['dr:kapply:7:1', 'dr:kapplyall:7']);
});

// --- leaders ---

const withLeaders = (k) => {
  k.leaders = {
    ruler: { vacant: false, invested: true, uuid: 'Actor.valeros', actorId: 'valeros', name: 'Valeros' },
    counselor: { vacant: false, invested: false, uuid: 'Actor.j', actorId: 'jamandi', name: 'Jamandi' },
    treasurer: { vacant: true, invested: false, uuid: null, actorId: null, name: null },
  };
};

test('a player rolls as the leader role their character holds; the card names it', async () => {
  await setup({ tweak: withLeaders });
  const r = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 });
  await h.onCommand(r);
  const roll = store.getRoll(1);
  assert.equal(roll.leader, 'ruler');
  assert.match(roll.label, /Ruler: Valeros/);
  assert.match(allText(r.calls.replies[0].embeds), /Ruler: Valeros/);
});

test('leader option picks another role; a vacant or unknown role is refused', async () => {
  await setup({ tweak: withLeaders });
  await h.onCommand(kingdom(GM, 'roll', { activity: 'collect-taxes', skill: 'trade', leader: 'counselor' }));
  assert.equal(store.getRoll(1).leader, 'counselor');
  assert.match(store.getRoll(1).label, /Counselor: Jamandi/);
  const bad = kingdom(GM, 'roll', { activity: 'collect-taxes', skill: 'trade', leader: 'treasurer' });
  await h.onCommand(bad);
  assert.ok(isEphemeral(bad.calls.replies[0]));
  assert.match(bad.calls.replies[0].content, /vacant|leader/i);
});

test('a GM without a character and no leader option rolls with no leader', async () => {
  await setup({ tweak: withLeaders });
  await h.onCommand(kingdom(GM, 'roll', { activity: 'collect-taxes', skill: 'trade' }));
  assert.equal(store.getRoll(1).leader ?? null, null);
  assert.doesNotMatch(store.getRoll(1).label, /Ruler|Counselor/);
});

test('autocomplete: leader lists filled roles with their holder', async () => {
  await setup({ tweak: withLeaders });
  const l = ac(A, { activity: 'collect-taxes', __focused: { name: 'leader', value: '' } });
  await h.onAutocomplete(l);
  assert.deepEqual(l.calls.responds[0], [
    { name: 'Ruler: Valeros', value: 'ruler' },
    { name: 'Counselor: Jamandi', value: 'counselor' },
  ]);
});

test("a leader's second kingdom roll this turn is flagged in the GM DM", async () => {
  await setup({ tweak: withLeaders });
  await h.onCommand(kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 }));
  const sentBefore = client.sent.length;
  await h.onCommand(kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade' })); // a Failure with no effects
  assert.equal(store.getRoll(2).leaderRoll, 2);
  assert.ok(client.sent.length > sentBefore, 'GM still gets a DM');
  assert.match(allText(client.sent.at(-1).payload.embeds), /Ruler.*2nd kingdom roll this turn/);
});

test('the leader role feeds the roll: the ruler gets the leaderMods bonus', async () => {
  await setup({ tweak: withLeaders });
  await h.onCommand(kingdom(GM, 'roll', { activity: 'diplomatic-overture', skill: 'politics', leader: 'counselor', modifier: 0 }));
  const r2 = kingdom(GM, 'roll', { activity: 'diplomatic-overture', skill: 'politics', leader: 'ruler' });
  await h.onCommand(r2);
  assert.equal(store.getRoll(2).mod, store.getRoll(1).mod + 2);
  assert.equal(store.getRoll(2).baseMod, store.getRoll(1).baseMod + 2);
});

// --- events ---

const EZREN = '222222222222222222';
const eventLeaders = (k) => {
  withLeaders(k);
  k.leaders.general = { vacant: false, invested: true, uuid: 'Actor.ezren', actorId: 'ezren', name: 'Ezren' };
};
const ongoing = (...list) => (k) => {
  eventLeaders(k);
  k.ongoingEvents = list;
};
const evroll = (userId, values) => kingdom(userId, 'eventroll', values);
const acEvent = (values) => makeInteraction({ type: 'autocomplete', commandName: 'kingdom', userId: GM, values: { __sub: 'eventroll', ...values }, channelId: 'kchan' });

test('/kingdom event names the event; the GM DM has Ping <stage leader> and Add as ongoing event', async () => {
  await setup({ rng: () => 0.99, tweak: eventLeaders });
  const i = kingdom(GM, 'event');
  await h.onCommand(i);
  assert.match(allText(i.calls.replies[0]), /Bandit Activity/);
  const dm = dmsTo(GM)[0].payload;
  const ids = customIds(dm);
  assert.ok(ids.includes('dr:kevping:1'));
  assert.ok(ids.includes('dr:kevadd:1'));
  const labels = dm.components.flatMap((r) => r.components.map((c) => c.label));
  assert.ok(labels.includes('Ping General'));
  assert.ok(labels.includes('Add as ongoing event'));
  for (const r of dm.components) assert.ok(r.components.length <= 5);

  const add = btn('dr:kevadd:1', GM);
  await h.onButton(add);
  assert.ok(isEphemeral(add.calls.replies[0]));
  const action = store.pendingActions('kingmaker').at(-1);
  assert.deepEqual([action.type, action.rollId, action.ops], ['kingdom', 1, [{ op: 'addOngoingEvent', id: 'bandit-activity' }]]);
  assert.ok(!customIds(client.edits.at(-1).payload).includes('dr:kevadd:1'));
  const again = btn('dr:kevadd:1', GM);
  await h.onButton(again);
  assert.match(again.calls.replies[0].content, /Already sent/);
  await h.onActionsDone([{ ...action, state: 'applied' }]);
  assert.match(allText(client.edits.at(-1).payload.embeds), /✅ Added as an ongoing event/);
});

test('Ping posts in the event channel, mentioning the stage leader; players cannot press it', async () => {
  await setup({ rng: () => 0.99, tweak: eventLeaders });
  await h.onCommand(kingdom(GM, 'event'));
  const p = btn('dr:kevping:1', A);
  await h.onButton(p);
  assert.match(p.calls.replies[0].content, /Only GMs/);
  const b = btn('dr:kevping:1', GM);
  await h.onButton(b);
  assert.ok(isEphemeral(b.calls.replies[0]));
  const msg = client.channelMessages.at(-1);
  assert.equal(msg.channelId, 'kchan');
  assert.match(msg.payload.content, new RegExp(`<@${EZREN}>`));
  assert.match(msg.payload.content, /Bandit Activity/);
  assert.match(msg.payload.content, /eventroll/);
  assert.deepEqual(msg.payload.allowedMentions, { users: [EZREN] });
});

test('a non-continuous event gets Ping but no Add as ongoing event', async () => {
  await setup({ rng: () => 0.99, tweak: (k) => { eventLeaders(k); k.events = [k.events[0]]; k.leaders.treasurer = { vacant: false, actorId: 'ezren', name: 'Ezren' }; } });
  await h.onCommand(kingdom(GM, 'event'));
  const ids = customIds(dmsTo(GM)[0].payload);
  assert.ok(ids.includes('dr:kevping:1'));
  assert.ok(!ids.includes('dr:kevadd:1'));
});

test('event roll for the current event: DC = Control DC + event modifier, never shown publicly', async () => {
  await setup({ tweak: (k) => { eventLeaders(k); k.eventDC = 11; } });
  await h.onCommand(kingdom(GM, 'event')); // 11 vs 11: Bandit Activity
  const i = evroll(A, { event: 'bandit-activity', skill: 'trade', modifier: 9 });
  await h.onCommand(i);
  const r = store.getRoll(2);
  assert.equal(r.kind, 'kingdom-eventcheck');
  assert.equal(r.dc, 24);
  assert.equal(r.mod, 14); // trade 5, event -1, structure +1, modifier 9 (Valeros is ruler, not general)
  assert.equal(r.outcome, 'Success');
  assert.equal(r.leader, 'ruler');
  const pub = allText(noTime(i.calls.replies[0].embeds[0]));
  assert.match(pub, /Success/);
  assert.match(pub, /The bandits lie low\./);
  assert.doesNotMatch(pub, /24/);
  // not ongoing: no stage or resolve buttons
  const ids = dmsTo(GM).flatMap((d) => customIds(d.payload));
  assert.ok(!ids.some((id) => /kevstage|kevresolve/.test(id)));
});

test("the leader bonus applies for the stage's leader only", async () => {
  await setup({ tweak: ongoing({ id: 'bandit-activity', stage: 0 }) });
  await h.onCommand(evroll(GM, { event: 'bandit-activity', skill: 'trade', leader: 'general' }));
  await h.onCommand(evroll(GM, { event: 'bandit-activity', skill: 'trade', leader: 'counselor' }));
  assert.equal(store.getRoll(1).mod, store.getRoll(2).mod + 2);
});

test('ongoing event, further stage: Next stage queues setEventStage; the ack shows on the GM DM', async () => {
  await setup({ tweak: ongoing({ id: 'bandit-activity', stage: 0 }) });
  await h.onCommand(evroll(GM, { event: 'bandit-activity', skill: 'trade', modifier: 13 })); // 29: Success
  const ids = customIds(dmsTo(GM)[0].payload);
  assert.ok(ids.includes('dr:kevstage:1'));
  assert.ok(!ids.includes('dr:kevresolve:1'));
  const b = btn('dr:kevstage:1', GM);
  await h.onButton(b);
  assert.ok(isEphemeral(b.calls.replies[0]));
  const action = store.pendingActions('kingmaker').at(-1);
  assert.deepEqual(action.ops, [{ op: 'setEventStage', id: 'bandit-activity', stage: 1 }]);
  assert.ok(!customIds(client.edits.at(-1).payload).includes('dr:kevstage:1'));
  await h.onActionsDone([{ ...action, state: 'applied' }]);
  assert.match(allText(client.edits.at(-1).payload.embeds), /✅ Moved to stage 2/);
});

test('Next stage and Resolve are GM only', async () => {
  await setup({ tweak: ongoing({ id: 'bandit-activity', stage: 0 }) });
  await h.onCommand(evroll(GM, { event: 'bandit-activity', skill: 'trade', modifier: 13 }));
  const b = btn('dr:kevstage:1', A);
  await h.onButton(b);
  assert.match(b.calls.replies[0].content, /Only GMs/);
  assert.equal(store.pendingActions('kingmaker').length, 0);
});

test('last stage of a continuous event: Resolve only on a resolvedOn degree', async () => {
  await setup({ rng: () => 0.99, tweak: ongoing({ id: 'bandit-activity', stage: 1 }) });
  await h.onCommand(evroll(GM, { event: 'bandit-activity', skill: 'politics', leader: 'ruler', modifier: 10 })); // nat 20, 31: Critical Success
  assert.equal(store.getRoll(1).outcome, 'Critical Success');
  const ids = customIds(dmsTo(GM)[0].payload);
  assert.ok(ids.includes('dr:kevresolve:1'));
  assert.ok(!ids.includes('dr:kevstage:1'));
  const b = btn('dr:kevresolve:1', GM);
  await h.onButton(b);
  assert.deepEqual(store.pendingActions('kingmaker').at(-1).ops, [{ op: 'resolveEvent', id: 'bandit-activity' }]);

  await setup({ tweak: ongoing({ id: 'bandit-activity', stage: 1 }) });
  await h.onCommand(evroll(GM, { event: 'bandit-activity', skill: 'politics', leader: 'ruler', modifier: 13 })); // 25: Success
  assert.equal(store.getRoll(1).outcome, 'Success');
  // nothing for the GM to do: no stage or resolve button (and so no DM)
  assert.deepEqual(dmsTo(GM).flatMap((d) => customIds(d.payload)), []);
});

test('a non-continuous ongoing event can be resolved whatever the degree', async () => {
  await setup({ tweak: ongoing({ id: 'good-weather', stage: 0 }) });
  await h.onCommand(evroll(GM, { event: 'good-weather', skill: 'trade' })); // 17 vs 22: Failure
  assert.equal(store.getRoll(1).outcome, 'Failure');
  assert.ok(customIds(dmsTo(GM)[0].payload).includes('dr:kevresolve:1'));
});

test("a stale event (not current, not ongoing) is refused: That event isn't ongoing anymore.", async () => {
  await setup({ tweak: eventLeaders });
  const i = evroll(GM, { event: 'bandit-activity', skill: 'trade' });
  await h.onCommand(i);
  assert.ok(isEphemeral(i.calls.replies[0]));
  assert.equal(i.calls.replies[0].content, "That event isn't ongoing anymore.");
  assert.equal(store.getRoll(1), undefined);
});

test('an event resolved since the last sync is stale too', async () => {
  await setup({ rng: () => 0.99, tweak: ongoing({ id: 'bandit-activity', stage: 1 }) });
  await h.onCommand(evroll(GM, { event: 'bandit-activity', skill: 'politics', leader: 'ruler', modifier: 10 }));
  await h.onButton(btn('dr:kevresolve:1', GM)); // queued, not synced yet
  const i = evroll(GM, { event: 'bandit-activity', skill: 'politics' });
  await h.onCommand(i);
  assert.equal(i.calls.replies[0].content, "That event isn't ongoing anymore.");
  assert.equal(store.getRoll(2), undefined);
  const again = btn('dr:kevresolve:1', GM);
  await h.onButton(again);
  assert.match(again.calls.replies[0].content, /Already sent/);
});

test('the current event stops counting once an End Turn passes', async () => {
  await setup({ tweak: (k) => { eventLeaders(k); k.eventDC = 11; } });
  await h.onCommand(kingdom(GM, 'event'));
  await h.onCommand(kingdom(GM, 'endturn'));
  const i = evroll(GM, { event: 'bandit-activity', skill: 'trade' });
  await h.onCommand(i);
  assert.equal(i.calls.replies[0].content, "That event isn't ongoing anymore.");
});

test('a skill the stage does not allow is refused', async () => {
  await setup({ tweak: ongoing({ id: 'bandit-activity', stage: 1 }) });
  const i = evroll(GM, { event: 'bandit-activity', skill: 'trade' });
  await h.onCommand(i);
  assert.ok(isEphemeral(i.calls.replies[0]));
  assert.match(i.calls.replies[0].content, /Pick one from the list/);
});

test('autocomplete: events are the current one plus the ongoing ones; skills follow the stage', async () => {
  await setup({ tweak: (k) => { ongoing({ id: 'good-weather', stage: 0 })(k); k.eventDC = 11; } });
  await h.onCommand(kingdom(GM, 'event')); // current: Bandit Activity
  const e = acEvent({ __focused: { name: 'event', value: '' } });
  await h.onAutocomplete(e);
  const choices = e.calls.responds[0];
  assert.deepEqual(choices.map((c) => c.value).sort(), ['bandit-activity', 'good-weather']);
  assert.ok(choices.every((c) => c.name.length <= 100));
  assert.ok(choices.length <= 25);
  const s = acEvent({ event: 'bandit-activity', __focused: { name: 'skill', value: '' } });
  await h.onAutocomplete(s);
  assert.deepEqual(s.calls.responds[0].map((c) => c.value), ['trade', 'politics']);
  assert.match(s.calls.responds[0][0].name, /^Trade \(\+5\)$/);
});

// --- activity costs and choose-one options ---

const none = { text: '', effects: [], modifiers: [] };
const fx = (resource, amount, sign, extra = {}) => ({ resource, amount, sign, nextTurn: false, label: `${sign > 0 ? 'gain' : 'lose'} ${amount} ${resource === 'ResourcePoints' ? 'RP' : resource}`, ...extra });
const critFail = (outcome) => ({ criticalSuccess: none, success: none, failure: none, criticalFailure: { modifiers: [], ...outcome } });
const act = (id, title, extra) => ({ id, title, phase: 'region', fortune: false, oncePerRound: false, skills: { trade: 0 }, dc: 22, dcAdjustment: 0, mods: {}, costs: [], outcomes: critFail({ text: '', effects: [] }), ...extra });
const TERRAINS = ['Mountains', 'Swamps', 'Forests', 'Hills', 'Plains'];
const withChoices = (k) => {
  k.activities.push(
    act('capital-investment', 'Capital Investment', {
      outcomes: critFail({
        text: 'Choose one of the following: either gain 1 rolled RD and also increase your Crime by an equal amount, or gain 0 RP and gain 1 Crime',
        effects: [
          { ...fx('RolledResourceDice', 1, 1), also: 'Crime', label: 'gain 1 rolled RD and as much Crime', choice: { group: 1, option: 1 } },
          fx('Crime', 1, 1, { choice: { group: 1, option: 2 } }),
          fx('Unrest', 1, 1),
        ],
      }),
    }),
    act('establish-work-site-mine', 'Establish Work Site: Mine', {
      costs: [12, 8, 4, 2, 1].map((n, idx) => fx('ResourcePoints', n, -1, { situation: TERRAINS[idx], choice: { group: 0, option: idx + 1 } })),
      outcomes: critFail({ text: 'gain 1 Unrest', effects: [fx('Unrest', 1, 1)] }),
    }),
    act('claim-hex', 'Claim Hex', { costs: [fx('ResourcePoints', 1, -1)], outcomes: { ...critFail({ effects: [] }), success: { text: 'claimed', effects: [], modifiers: [] } } }),
    act('quell-unrest', 'Quell Unrest', {
      outcomes: critFail({ text: 'Choose one of the following: gain 1d4 Unrest or increase two Ruins', effects: [fx('Unrest', '1d4', 1), fx('Corruption', 1, 1)], possibleChoice: true }),
    }),
  );
};
/** A critical failure (11 + 0 - 20 vs DC 22) of `activity`, rolled by Valeros. */
const rollCritFail = (activity) => h.onCommand(kingdom(A, 'roll', { activity, skill: 'trade', modifier: -20 }));
const lastDm = () => dmsTo(GM).at(-1).payload;
const latest = () => client.edits.at(-1).payload;
const buttonsOf = (payload) => (payload.components ?? []).flatMap((r) => r.components);
const effectsField = (payload) => payload.embeds[0].fields.find((f) => f.name === 'Effects').value;

test('a choose-one outcome: one button per option, Apply for the other effects', async () => {
  await setup({ tweak: withChoices });
  await rollCritFail('capital-investment');
  const ids = customIds(lastDm());
  assert.ok(ids.includes('dr:kopt:1:1.1') && ids.includes('dr:kopt:1:1.2'));
  assert.ok(ids.includes('dr:kapply:1:2') && ids.includes('dr:kapplyall:1'));
  assert.ok(!ids.includes('dr:kapply:1:0') && !ids.includes('dr:kapply:1:1'));
  const labels = buttonsOf(lastDm()).map((b) => b.label);
  assert.ok(labels.includes('Option 1: gain 1 rolled RD and as much Crime'));
  assert.ok(labels.includes('Option 2: gain 1 Crime'));
  assert.match(effectsField(lastDm()), /Option 1: gain 1 rolled RD/);
});

test('choosing option 2 queues its effects and marks option 1 not chosen; option 1 afterwards is refused', async () => {
  await setup({ tweak: withChoices });
  await rollCritFail('capital-investment');
  const b = btn('dr:kopt:1:1.2', GM);
  await h.onButton(b);
  assert.ok(isEphemeral(b.calls.replies[0]));
  assert.deepEqual(store.pendingActions('kingmaker').map((a) => [a.effectIndex, a.ops]), [[1, [{ path: 'ruin.crime.value', delta: 1 }]]]);
  const states = store.getRoll(1).effectStates;
  assert.equal(states[0].state, 'notChosen');
  assert.equal(states[1].state, 'queued');
  assert.equal(states[2], null);
  assert.match(effectsField(latest()), /not chosen/);
  assert.ok(!customIds(latest()).some((id) => id.startsWith('dr:kopt:')));

  for (const id of ['dr:kopt:1:1.1', 'dr:kapply:1:0']) {
    const other = btn(id, GM);
    await h.onButton(other);
    assert.ok(isEphemeral(other.calls.replies[0]));
    assert.match(other.calls.replies[0].content, /Another option was chosen/);
  }
  const same = btn('dr:kopt:1:1.2', GM);
  await h.onButton(same);
  assert.match(same.calls.replies[0].content, /Already sent/);
  assert.equal(store.pendingActions('kingmaker').length, 1);
});

test('option 1 rolls the resource die and raises Crime by as much; options are GM only', async () => {
  await setup({ tweak: withChoices });
  await rollCritFail('capital-investment');
  const p = btn('dr:kopt:1:1.1', A);
  await h.onButton(p);
  assert.match(p.calls.replies[0].content, /Only GMs/);
  await h.onButton(btn('dr:kopt:1:1.1', GM));
  assert.deepEqual(store.pendingActions('kingmaker')[0].ops, [{ path: 'resourcePoints.now', delta: 5 }, { path: 'ruin.crime.value', delta: 5 }]);
  const bad = btn('dr:kopt:1:1.9', GM);
  await h.onButton(bad);
  assert.match(bad.calls.replies[0].content, /no longer exists/);
});

test('Apply all skips choice groups; Apply on an undecided option asks to pick one', async () => {
  await setup({ tweak: withChoices });
  await rollCritFail('capital-investment');
  const pick = btn('dr:kapply:1:0', GM);
  await h.onButton(pick);
  assert.match(pick.calls.replies[0].content, /Pick one of the options/);
  await h.onButton(btn('dr:kapplyall:1', GM));
  assert.deepEqual(store.pendingActions('kingmaker').map((a) => a.effectIndex), [2]);
  const ids = customIds(latest());
  assert.ok(ids.includes('dr:kopt:1:1.1') && ids.includes('dr:kopt:1:1.2'));
  assert.ok(!ids.includes('dr:kapplyall:1'));
  const again = btn('dr:kapplyall:1', GM);
  await h.onButton(again);
  assert.match(again.calls.replies[0].content, /Nothing left/);
});

test('an outcome that may be a choice shows the note and keeps independent Apply buttons', async () => {
  await setup({ tweak: withChoices });
  await rollCritFail('quell-unrest');
  assert.match(effectsField(lastDm()), /check the outcome text: it may be a choice/);
  const ids = customIds(lastDm());
  assert.ok(ids.includes('dr:kapply:1:0') && ids.includes('dr:kapply:1:1'));
  // no note on a clean outcome
  await rollCritFail('capital-investment');
  assert.doesNotMatch(effectsField(lastDm()), /may be a choice/);
});

test('Establish Work Site: one cost button per terrain, within Discord limits; choosing one pays it', async () => {
  await setup({ tweak: withChoices });
  await rollCritFail('establish-work-site-mine');
  const dm = lastDm();
  assert.deepEqual(customIds(dm).filter((id) => id.startsWith('dr:kopt:')), [1, 2, 3, 4, 5].map((n) => `dr:kopt:1:0.${n}`));
  assert.ok(buttonsOf(dm).some((b) => b.label === 'Cost (Mountains): lose 12 RP'));
  assert.ok(customIds(dm).includes('dr:kapply:1:5'));
  assert.ok(dm.components.length <= 5);
  for (const r of dm.components) assert.ok(r.components.length <= 5);
  for (const b of buttonsOf(dm)) {
    assert.ok(b.label.length <= 80);
    assert.ok(b.custom_id.length <= 100);
  }
  await h.onButton(btn('dr:kopt:1:0.3', GM));
  assert.deepEqual(store.pendingActions('kingmaker').map((a) => [a.effectIndex, a.ops]), [[2, [{ path: 'resourcePoints.now', delta: -4 }]]]);
  assert.match(effectsField(latest()), /Cost \(Forests\): lose 4 RP/);
});

test('Claim Hex: its single cost is a plain Apply; a Fame reroll after paying keeps it paid', async () => {
  await setup({ tweak: withChoices });
  await h.onCommand(kingdom(A, 'roll', { activity: 'claim-hex', skill: 'trade', modifier: 20 }));
  const dm = lastDm();
  assert.ok(buttonsOf(dm).some((b) => b.custom_id === 'dr:kapply:1:0' && b.label === 'Apply: Cost: lose 1 RP'));
  await h.onButton(btn('dr:kapply:1:0', GM));
  const re = btn('dr:kfame:1', A);
  await h.onButton(re);
  assert.equal(store.getRoll(2).rerollOf, 1);
  assert.equal(store.getRoll(2).effectStates[0].state, 'queued');
  assert.ok(!gmButtons(store.getRoll(2)).flatMap((r) => r.components.map((c) => c.custom_id)).includes('dr:kapply:2:0'));
  assert.equal(store.pendingActions('kingmaker').filter((a) => a.ops.some((o) => o.path === 'resourcePoints.now')).length, 1);
  // Foundry's ack of the cost (on the original roll) shows on the reroll too
  await h.onActionsDone([{ rollId: 1, type: 'kingdom', effectIndex: 0, state: 'applied' }]);
  assert.equal(store.getRoll(2).effectStates[0].state, 'applied');
});

test('an event check with a choose-one outcome gets option buttons too', () => {
  const effects = [fx('Crime', 1, 1, { choice: { group: 1, option: 1 } }), fx('Unrest', 1, 1, { choice: { group: 1, option: 2 } })];
  const roll = { id: 9, kind: 'kingdom-eventcheck', rule: 'pf2e-degrees', label: 'E', degree: 1, dc: 20, stage: 0, stageCount: 1, outcomes: { failure: { text: '', effects, modifiers: [] } } };
  const ids = gmButtons(roll).flatMap((r) => r.components.map((c) => c.custom_id));
  assert.ok(ids.includes('dr:kopt:9:1.1') && ids.includes('dr:kopt:9:1.2'));
});

test('Apply all never queues a cost: on Claim Hex it queues only the outcome effects', async () => {
  await setup({ tweak: (k) => { withChoices(k); k.activities.find((a) => a.id === 'claim-hex').outcomes.success.effects = [fx('Fame', 1, 1)]; } });
  await h.onCommand(kingdom(A, 'roll', { activity: 'claim-hex', skill: 'trade', modifier: 11 }));
  assert.ok(customIds(lastDm()).includes('dr:kapply:1:0'));
  assert.ok(customIds(lastDm()).includes('dr:kapplyall:1'));
  await h.onButton(btn('dr:kapplyall:1', GM));
  assert.deepEqual(store.pendingActions('kingmaker').map((a) => a.effectIndex), [1]);
  // the cost keeps its own button, with no Apply all beside it
  const ids = customIds(latest());
  assert.ok(ids.includes('dr:kapply:1:0'));
  assert.ok(!ids.includes('dr:kapplyall:1'));
});

test('a roll whose only pending item is a cost shows no Apply all button', async () => {
  await setup({ tweak: withChoices });
  await h.onCommand(kingdom(A, 'roll', { activity: 'claim-hex', skill: 'trade', modifier: 11 }));
  const ids = customIds(lastDm());
  assert.ok(ids.includes('dr:kapply:1:0'));
  assert.ok(!ids.includes('dr:kapplyall:1'));
  const all = btn('dr:kapplyall:1', GM);
  await h.onButton(all);
  assert.match(all.calls.replies[0].content, /Nothing left/);
  assert.equal(store.pendingActions('kingmaker').length, 0);
});

// --- "choose one" outcomes that don't split into options (maybeChoice) ---

// Collect Taxes critical failure, as scripts/lib/kingdom.js parses the real Kingmaker Tools text:
// "@gain2Unrest, and choose one Ruin to increase by 1 <ul><li>@gain1Corruption</li>…<li>@gain1Strife</li></ul>"
const RUINS = ['Corruption', 'Crime', 'Decay', 'Strife'];
const withTaxesCritFail = (k) => {
  k.activities.push(act('taxes-cf', 'Collect Taxes', {
    outcomes: critFail({
      text: 'Your tax collectors encounter resistance… gain 2 Unrest, and choose one Ruin to increase by 1',
      effects: [fx('Unrest', 2, 1), ...RUINS.map((r) => fx(r, 1, 1, { maybeChoice: true }))],
      possibleChoice: true,
    }),
  }));
};
const assertDiscordLimits = (components) => {
  assert.ok(components.length <= 5);
  for (const r of components) assert.ok(r.components.length >= 1 && r.components.length <= 5);
  for (const b of components.flatMap((r) => r.components)) {
    assert.ok(b.label.length <= 80);
    assert.ok(b.custom_id.length <= 100);
  }
  const ids = components.flatMap((r) => r.components.map((c) => c.custom_id));
  assert.equal(new Set(ids).size, ids.length);
};

test('Collect Taxes critical failure: Apply all queues the 2 Unrest only; each Ruin has its own Apply button', async () => {
  await setup({ tweak: withTaxesCritFail });
  await rollCritFail('taxes-cf');
  const dm = lastDm();
  assert.match(effectsField(dm), /check the outcome text: it may be a choice/);
  const ids = customIds(dm);
  for (const n of [0, 1, 2, 3, 4]) assert.ok(ids.includes(`dr:kapply:1:${n}`), `Apply for effect ${n}`);
  assert.ok(ids.includes('dr:kapplyall:1'));
  assertDiscordLimits(dm.components);
  // the Ruins share a row of their own, apart from the Unrest's Apply / Apply all row
  const ruinRow = dm.components.find((r) => r.components.some((c) => c.custom_id === 'dr:kapply:1:1'));
  assert.deepEqual(ruinRow.components.map((c) => c.custom_id), [1, 2, 3, 4].map((n) => `dr:kapply:1:${n}`));
  assert.ok(ruinRow.components.some((c) => c.label === 'Apply: gain 1 Strife'));

  await h.onButton(btn('dr:kapplyall:1', GM));
  assert.deepEqual(store.pendingActions('kingmaker').map((a) => [a.effectIndex, a.ops]), [[0, [{ path: 'unrest', delta: 2 }]]]);
  const after = customIds(latest());
  assert.ok(!after.includes('dr:kapplyall:1'));
  for (const n of [1, 2, 3, 4]) assert.ok(after.includes(`dr:kapply:1:${n}`));

  await h.onButton(btn('dr:kapply:1:2', GM));
  assert.deepEqual(store.pendingActions('kingmaker').map((a) => [a.effectIndex, a.ops]), [[0, [{ path: 'unrest', delta: 2 }]], [2, [{ path: 'ruin.crime.value', delta: 1 }]]]);
});

test('a roll whose pending effects are all maybe-choices shows no Apply all; Apply all refuses', async () => {
  await setup({ tweak: withTaxesCritFail });
  await rollCritFail('taxes-cf');
  await h.onButton(btn('dr:kapply:1:0', GM));
  assert.ok(!customIds(latest()).includes('dr:kapplyall:1'));
  const all = btn('dr:kapplyall:1', GM);
  await h.onButton(all);
  assert.match(all.calls.replies[0].content, /Nothing left/);
  assert.equal(store.pendingActions('kingmaker').length, 1);
});

// Diplomatic Overture stage 1 success, as parsed from the real text: "choose one of the following benefits:
// gain 5 Commodities of your choice <ul>@gain5Food … @gain5Luxuries</ul> @gain2ResourceDiceNextTurn, or …"
const OVERTURE = [
  ...['Food', 'Ore', 'Lumber', 'Stone', 'Luxuries'].map((r) => fx(r, 5, 1, { maybeChoice: true })),
  { resource: 'ResourceDice', amount: 2, sign: 1, nextTurn: true, label: 'gain 2 RD next turn', maybeChoice: true },
];
const overtureCheck = (extra = {}) => ({
  id: 9, kind: 'kingdom-eventcheck', rule: 'pf2e-degrees', label: 'Diplomatic Overture', degree: 2, dc: 20, stage: 0, stageCount: 1, resolvedOn: ['success'],
  outcomes: { success: { text: 'The diplomatic meeting is successful…', effects: OVERTURE, modifiers: [], possibleChoice: true } },
  ...extra,
});

test('Diplomatic Overture success: all 6 alternatives have an Apply button, no Apply all, within Discord limits', () => {
  for (const roll of [overtureCheck(), overtureCheck({ revealed: false, secret: false })]) {
    const rows = gmButtons(roll);
    const ids = rows.flatMap((r) => r.components.map((c) => c.custom_id));
    for (const n of [0, 1, 2, 3, 4, 5]) assert.ok(ids.includes(`dr:kapply:9:${n}`), `Apply for alternative ${n}`);
    assert.ok(!ids.includes('dr:kapplyall:9'));
    assertDiscordLimits(rows);
  }
  const field = gmDmEmbed(overtureCheck(), null, null).fields.find((f) => f.name === 'Effects').value;
  assert.match(field, /check the outcome text: it may be a choice/);
  assert.doesNotMatch(field, /apply in Foundry/);
});

test('maybe-choices beyond the row budget keep the note and are listed as "apply in Foundry"', () => {
  const effects = [
    fx('Crime', 1, 1, { choice: { group: 1, option: 1 } }),
    fx('Unrest', 1, 1, { choice: { group: 1, option: 2 } }),
    fx('Fame', 1, 1),
    ...OVERTURE,
  ];
  const roll = overtureCheck({ outcomes: { success: { text: '', effects, modifiers: [], possibleChoice: true } } });
  const rows = gmButtons(roll);
  assertDiscordLimits(rows);
  const ids = rows.flatMap((r) => r.components.map((c) => c.custom_id));
  assert.ok(ids.includes('dr:kopt:9:1.1') && ids.includes('dr:kapply:9:2') && ids.includes('dr:kapplyall:9'));
  // one row left for the 6 alternatives: the first 5 get buttons, the 6th is for Foundry
  for (const n of [3, 4, 5, 6, 7]) assert.ok(ids.includes(`dr:kapply:9:${n}`));
  assert.ok(!ids.includes('dr:kapply:9:8'));
  const lines = gmDmEmbed(roll, null, null).fields.find((f) => f.name === 'Effects').value.split('\n');
  assert.match(lines[0], /may be a choice/);
  assert.match(lines.find((l) => l.includes('gain 2 RD next turn')), /apply in Foundry/);
  assert.doesNotMatch(lines.find((l) => l.includes('gain 5 Luxuries')), /apply in Foundry/);
});

// --- double clicks queue once ---

test('two concurrent presses of Apply, Apply all or an option queue the effects once', async () => {
  for (const [activity, id, count] of [['taxes-cf', 'dr:kapply:1:0', 1], ['taxes-cf', 'dr:kapplyall:1', 1], ['capital-investment', 'dr:kopt:1:1.2', 1]]) {
    await setup({ tweak: (k) => { withChoices(k); withTaxesCritFail(k); } });
    await rollCritFail(activity);
    const a = btn(id, GM);
    const b = btn(id, GM);
    await Promise.all([h.onButton(a), h.onButton(b)]);
    assert.equal(store.pendingActions('kingmaker').length, count, id);
    assert.ok([a, b].some((x) => /Already sent|Nothing left|Another option/.test(x.calls.replies[0]?.content ?? '')), id);
  }
});

test('a press whose queueing fails releases its claim, so it can be pressed again', async () => {
  for (const [activity, id, idx] of [['taxes-cf', 'dr:kapply:1:0', 0], ['taxes-cf', 'dr:kapplyall:1', 0], ['capital-investment', 'dr:kopt:1:1.2', 1]]) {
    await setup({ tweak: (k) => { withChoices(k); withTaxesCritFail(k); } });
    await rollCritFail(activity);
    const addAction = store.addAction;
    store.addAction = async () => { throw new Error('disk full'); };
    await h.onButton(btn(id, GM)).catch(() => {});
    store.addAction = addAction;
    assert.ok(!['queued', 'notChosen', 'chosen'].includes(store.getRoll(1).effectStates?.[idx]?.state), id);
    assert.ok(!(store.getRoll(1).effectStates ?? []).some((s) => s?.state === 'queued' || s?.state === 'notChosen'), id);
    await h.onButton(btn(id, GM));
    assert.equal(store.pendingActions('kingmaker').length, 1, id);
  }
});

// ---- turn tracker ----

const trackerPosts = () => client.channelMessages.filter((m) => m.channelId === 'kchan');
const rollTaxes = () => h.onCommand(kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 }));

test('the tracker is posted after a kingdom action and edited by the next one', async () => {
  await setup();
  await h.onCommand(kingdom(GM, 'upkeep'));
  assert.equal(trackerPosts().length, 1);
  assert.match(allText(trackerPosts()[0].payload), /✅ Upkeep/);
  await rollTaxes();
  assert.equal(trackerPosts().length, 1);
  assert.equal(client.edits.length, 1);
  assert.equal(client.edits[0].messageId, trackerPosts()[0].id);
  assert.match(allText(client.edits[0].payload), /Collect Taxes/);
});

test('after End Turn the tracker closes, and the next kingdom action starts a new one', async () => {
  await setup();
  await rollTaxes();
  await h.onCommand(kingdom(GM, 'endturn'));
  assert.match(allText(client.edits.at(-1).payload), /✅ End turn/);
  assert.equal(trackerPosts().length, 1);
  await rollTaxes();
  assert.equal(trackerPosts().length, 2);
  assert.match(allText(trackerPosts()[1].payload), /⏳ End turn/);
});

test('a deleted tracker message is reposted silently and the roll still succeeds', async () => {
  await setup();
  await rollTaxes();
  const warns = [];
  client = makeClient({ editError: Object.assign(new Error('Unknown Message'), { code: 10008 }) });
  h = createHandlers({ store, gmIds: new Set([GM, GM2]), rng: mid, client, log: { warn: (...a) => warns.push(a), error() {} } });
  // the stored tracker now points at a message the new client can't edit
  const worldId = store.listSnapshots().find((s) => s.kingdom).worldId;
  const i = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 });
  await h.onCommand(i);
  assert.equal(i.calls.replies.length, 1);
  assert.equal(trackerPosts().length, 1);
  assert.ok(warns.length >= 1);
  assert.equal(store.getKingdomTurn(worldId).messageId, trackerPosts()[0].id);
});

test('a transient edit error (no code / 500) keeps the stored tracker: no repost, the roll succeeds', async () => {
  await setup();
  await rollTaxes();
  const worldId = store.listSnapshots().find((s) => s.kingdom).worldId;
  const before = store.getKingdomTurn(worldId);
  for (const editError of [new Error('network'), Object.assign(new Error('boom'), { code: 0, status: 500 }), Object.assign(new Error('rate'), { status: 429 })]) {
    client = makeClient({ editError });
    h = createHandlers({ store, gmIds: new Set([GM, GM2]), rng: mid, client, log: { warn() {}, error() {} } });
    const i = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 });
    await h.onCommand(i);
    assert.equal(i.calls.replies.length, 1);
    assert.equal(trackerPosts().length, 0);
    assert.deepEqual(store.getKingdomTurn(worldId), before);
  }
});

test('a tracker failure (no channel access) never fails the roll', async () => {
  await setup();
  client = makeClient({ channelError: new Error('Missing Access') });
  h = createHandlers({ store, gmIds: new Set([GM, GM2]), rng: mid, client, log: { warn() {}, error() {} } });
  const i = kingdom(A, 'roll', { activity: 'collect-taxes', skill: 'trade', modifier: 7 });
  await h.onCommand(i);
  assert.equal(i.calls.replies.length, 1);
});

test('/kingdom turn posts a fresh tracker message', async () => {
  await setup();
  await rollTaxes();
  const i = kingdom(A, 'turn');
  await h.onCommand(i);
  assert.equal(trackerPosts().length, 2);
  assert.equal(client.edits.length, 0);
  assert.match(i.calls.replies[0].content, /tracker/i);
  await rollTaxes();
  assert.equal(client.edits.at(-1).messageId, trackerPosts()[1].id);
});
