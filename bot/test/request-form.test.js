import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createStore } from '../src/store.js';
import { createHandlers } from '../src/handlers.js';
import { makeClient, makeInteraction } from './fakes.js';

const worlds = JSON.parse(readFileSync(new URL('./fixtures/worlds.json', import.meta.url)));
const A = '111111111111111111'; // Valeros
const B = '222222222222222222'; // Ezren
const GM = '999999999999999999';
const EPHEMERAL = 64;
const mid = () => 0.5;

let store;
let client;
let h;

beforeEach(async () => {
  store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-rf-')));
  for (const w of worlds) await store.setSnapshot({ ...structuredClone(w), syncedAt: new Date().toISOString() });
  client = makeClient();
  h = createHandlers({ store, gmIds: new Set([GM]), rng: mid, client, log: { warn() {}, error() {} } });
});

const cmd = (userId, values = {}) => makeInteraction({ commandName: 'request', userId, values, channelId: 'kchan' });
const sel = (customId, values, userId = GM) => Object.assign(makeInteraction({ type: 'select', customId, userId, channelId: 'kchan' }), { values });
const btn = (customId, userId = GM) => makeInteraction({ type: 'button', customId, userId, channelId: 'kchan' });
const modal = (customId, fields) => makeInteraction({ type: 'modal', customId, userId: GM, channelId: 'kchan', fields });
const comps = (payload) => (payload.components ?? []).flatMap((r) => r.components);
const byId = (payload, suffix) => comps(payload).find((c) => c.custom_id === `dr:rqf:1:${suffix}`);
const last = (i) => i.calls.updates.at(-1);

async function openForm(values = {}) {
  const i = cmd(GM, values);
  await h.onCommand(i);
  return i.calls.replies[0];
}

test('/request with no roll opens a private form; players can not open it', async () => {
  const p = cmd(A);
  await h.onCommand(p);
  assert.equal(p.calls.replies[0].flags, EPHEMERAL);
  assert.ok(!comps(p.calls.replies[0]).length);

  const form = await openForm();
  assert.equal(form.flags, EPHEMERAL);
  const player = byId(form, 'player');
  assert.deepEqual(player.options.map((o) => o.value), ['*', A, B, '333333333333333333']);
  assert.ok(!byId(form, 'rolls'), 'no roll list before a player is picked');
  assert.equal(byId(form, 'send').disabled, true);
});

test('form: pick player, category and rolls, set DCs, pick one, send', async () => {
  await openForm();
  const p = sel('dr:rqf:1:player', [A]);
  await h.onSelect(p);
  assert.deepEqual(byId(last(p), 'group').options.map((o) => o.value), ['Perception', 'Skill', 'Skill Action', 'Attack', 'Other', 'Spell']);

  const g = sel('dr:rqf:1:group', ['Skill']);
  await h.onSelect(g);
  assert.deepEqual(byId(last(g), 'rolls').options.map((o) => o.value), ['skill:athletics', 'skill:stealth']);

  const r = sel('dr:rqf:1:rolls', ['skill:athletics', 'skill:stealth']);
  await h.onSelect(r);
  assert.match(last(r).content, /Athletics · Stealth/);
  assert.deepEqual(byId(last(r), 'rolls').options.filter((o) => o.default).map((o) => o.value), ['skill:athletics', 'skill:stealth']);

  // Rolls from another category are added, not replaced.
  await h.onSelect(sel('dr:rqf:1:group', ['Perception']));
  const per = sel('dr:rqf:1:rolls', ['perception']);
  await h.onSelect(per);
  assert.match(last(per).content, /Athletics · Stealth · Perception/);

  const d = btn('dr:rqf:1:dcs');
  await h.onButton(d);
  const m = d.calls.modals[0];
  assert.equal(m.custom_id, 'dr:rqfdc:1');
  assert.equal(m.components.length, 3);
  assert.match(JSON.stringify(m.components[0]), /Athletics/);
  const submit = modal('dr:rqfdc:1', { dc0: '15', dc1: '', dc2: '20' });
  await h.onModal(submit);
  assert.match(last(submit).content, /Athletics \(DC 15\) · Stealth · Perception \(DC 20\)/);

  const bad = modal('dr:rqfdc:1', { dc0: 'abc', dc1: '', dc2: '' });
  await h.onModal(bad);
  assert.equal(bad.calls.replies[0].flags, EPHEMERAL);

  const t = btn('dr:rqf:1:pickone');
  await h.onButton(t);
  assert.match(byId(last(t), 'pickone').label, /Pick one: On/);

  const send = btn('dr:rqf:1:send');
  await h.onButton(send);
  assert.match(last(send).content, /sent/i);
  assert.deepEqual(last(send).components, []);
  const posted = send.calls.replies.at(-1);
  assert.ok(!posted.flags, 'the request itself is public');
  assert.match(posted.content, /one of \*\*Athletics\*\* or \*\*Stealth\*\* or \*\*Perception\*\*/);
  assert.ok(!/15|20/.test(posted.content), 'DCs stay hidden');
  const req = store.getRequest(1);
  assert.equal(req.targetDiscordId, A);
  assert.deepEqual(req.keys, ['skill:athletics', 'skill:stealth', 'perception']);
  assert.deepEqual(req.dcs, [15, null, 20]);
  assert.equal(req.pickOne, true);
  assert.ok(req.messageId);

  // The player's button rolls with its DC.
  await h.onButton(makeInteraction({ type: 'button', customId: 'dr:req:1:2', userId: A, channelId: 'kchan' }));
  assert.equal(store.getRoll(1).dc, 20);
});

test('form: at most four rolls', async () => {
  await openForm({ player: A });
  await h.onSelect(sel('dr:rqf:1:group', ['Skill']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['skill:athletics', 'skill:stealth']));
  await h.onSelect(sel('dr:rqf:1:group', ['Perception']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['perception']));
  await h.onSelect(sel('dr:rqf:1:group', ['Attack']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['strike:longsword']));
  await h.onSelect(sel('dr:rqf:1:group', ['Other']));
  const r = sel('dr:rqf:1:rolls', ['initiative']);
  await h.onSelect(r);
  assert.equal(r.calls.replies[0]?.flags, EPHEMERAL);
  assert.match(r.calls.replies[0].content, /four/);
});

test('form: everyone, with a target and secret', async () => {
  await openForm();
  await h.onSelect(sel('dr:rqf:1:player', ['*']));
  await h.onSelect(sel('dr:rqf:1:group', ['Perception']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['perception']));
  const t = sel('dr:rqf:1:target', ['t1']);
  await h.onSelect(t);
  assert.match(last(t).content, /Goblin Warrior/);
  await h.onButton(btn('dr:rqf:1:secret'));
  const send = btn('dr:rqf:1:send');
  await h.onButton(send);
  const req = store.getRequest(1);
  assert.equal(req.group, true);
  assert.equal(req.targetTokenId, 't1');
  assert.equal(req.secret, true);
  assert.match(send.calls.replies.at(-1).content, /everyone roll \*\*Perception\*\*/);
});

test('form: switching player drops rolls they lack; cancel and expired forms', async () => {
  await openForm({ player: A });
  await h.onSelect(sel('dr:rqf:1:group', ['Skill']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['skill:athletics']));
  const p = sel('dr:rqf:1:player', [B]);
  await h.onSelect(p);
  assert.doesNotMatch(last(p).content, /Athletics/);

  const c = btn('dr:rqf:1:cancel');
  await h.onButton(c);
  assert.deepEqual(last(c).components, []);
  const gone = btn('dr:rqf:1:send');
  await h.onButton(gone);
  assert.match(gone.calls.replies[0].content, /expired/);
});

// ---- Only the players in this thread/channel ----

const roll = (userId, what) => makeInteraction({ commandName: 'roll', userId, values: { what }, channelId: 'kchan' });

test('form lists the players who rolled here first; "Show all players" brings back the rest', async () => {
  await h.onCommand(roll(A, 'skill:athletics'));
  const form = await openForm();
  const opts = byId(form, 'player').options;
  assert.deepEqual(opts.map((o) => o.value), ['*', A, '+all']);
  assert.equal(opts[0].label, 'Everyone here');

  const all = sel('dr:rqf:1:player', ['+all']);
  await h.onSelect(all);
  assert.deepEqual(byId(last(all), 'player').options.map((o) => o.value), ['*', A, B, '333333333333333333', '+here']);
  assert.equal(byId(last(all), 'player').options[0].label, 'Everyone');

  const back = sel('dr:rqf:1:player', ['+here']);
  await h.onSelect(back);
  assert.deepEqual(byId(last(back), 'player').options.map((o) => o.value), ['*', A, '+all']);
});

test('"Everyone here" only asks the players here', async () => {
  await h.onCommand(roll(A, 'skill:athletics'));
  await openForm();
  await h.onSelect(sel('dr:rqf:1:player', ['*']));
  await h.onSelect(sel('dr:rqf:1:group', ['Perception']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['perception']));
  await h.onButton(btn('dr:rqf:1:send'));
  assert.deepEqual(store.getRequest(1).members.map((m) => m.actorId), ['valeros']);
});

test('in a thread, its Discord members count as here', async () => {
  const i = cmd(GM);
  i.channel = {
    id: 'kchan',
    isThread: () => true,
    members: { fetch: async ({ member }) => (member === B ? { id: B } : Promise.reject(new Error('Unknown Member'))) },
  };
  await h.onCommand(i);
  assert.deepEqual(byId(i.calls.replies[0], 'player').options.map((o) => o.value), ['*', B, '+all']);
});

test('nobody known here: every player is listed', async () => {
  const form = await openForm();
  assert.deepEqual(byId(form, 'player').options.map((o) => o.value), ['*', A, B, '333333333333333333']);
  assert.equal(byId(form, 'player').options[0].label, 'Everyone');
});

test('everyone is here: no filter and no "Show all" option', async () => {
  const i = cmd(GM);
  i.channel = { id: 'kchan', isThread: () => true, members: { fetch: async ({ member }) => ({ id: member }) } };
  await h.onCommand(i);
  const form = i.calls.replies[0];
  assert.deepEqual(byId(form, 'player').options.map((o) => o.value), ['*', A, B, '333333333333333333']);
});

// ---- Attacks: AC, not DC ----

test('form: an attack says AC; with a target the target sets it and Set AC is greyed out', async () => {
  await openForm({ player: A });
  await h.onSelect(sel('dr:rqf:1:group', ['Attack']));
  const r = sel('dr:rqf:1:rolls', ['strike:longsword']);
  await h.onSelect(r);
  assert.equal(byId(last(r), 'dcs').label, 'Set AC');
  assert.equal(byId(last(r), 'dcs').disabled, false);

  const d = btn('dr:rqf:1:dcs');
  await h.onButton(d);
  assert.match(JSON.stringify(d.calls.modals[0].components[0]), /AC: Longsword/);
  assert.equal(d.calls.modals[0].title, 'Hidden AC');
  const m = modal('dr:rqfdc:1', { dc0: '30' });
  await h.onModal(m);
  assert.match(last(m).content, /Longsword \(AC 30\)/);

  // A target covers the attack: its AC is used, the typed one is dropped.
  const t = sel('dr:rqf:1:target', ['t1']);
  await h.onSelect(t);
  assert.match(last(t).content, /Longsword \(vs Goblin Warrior's AC 18\)/);
  assert.equal(byId(last(t), 'dcs').label, 'AC from target');
  assert.equal(byId(last(t), 'dcs').disabled, true);
  const none = btn('dr:rqf:1:dcs');
  await h.onButton(none);
  assert.equal(none.calls.modals.length, 0);
  assert.equal(none.calls.replies[0].flags, EPHEMERAL);
  await h.onButton(btn('dr:rqf:1:send'));
  assert.deepEqual(store.getRequest(1).dcs, [null]);
});

test('form: with a target, Set DCs only asks for the rolls it does not cover', async () => {
  await openForm({ player: A });
  await h.onSelect(sel('dr:rqf:1:group', ['Skill Action']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['action:trip']));
  await h.onSelect(sel('dr:rqf:1:group', ['Attack']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['strike:longsword']));
  const mixed = sel('dr:rqf:1:group', ['Perception']);
  await h.onSelect(mixed);
  assert.equal(byId(last(mixed), 'dcs').label, 'Set DCs'); // mixed rolls: the pop-up says AC or DC per roll
  await h.onSelect(sel('dr:rqf:1:rolls', ['perception']));
  const t = sel('dr:rqf:1:target', ['t1']);
  await h.onSelect(t);
  assert.match(last(t).content, /Trip \(Athletics\) \(vs Goblin Warrior's Reflex DC 17\) · Longsword \(vs Goblin Warrior's AC 18\) · Perception/);
  assert.equal(byId(last(t), 'dcs').label, 'Set DCs'); // only Perception is left

  const d = btn('dr:rqf:1:dcs');
  await h.onButton(d);
  const boxes = d.calls.modals[0].components;
  assert.equal(boxes.length, 1);
  assert.match(JSON.stringify(boxes[0]), /DC: Perception/);
  const m = modal('dr:rqfdc:1', { dc0: '18' });
  await h.onModal(m);
  assert.match(last(m).content, /Perception \(DC 18\)/);
  await h.onButton(btn('dr:rqf:1:send'));
  assert.deepEqual(store.getRequest(1).dcs, [null, null, 18]);
});

test('form: the attack list picks one attack; other kinds pick several', async () => {
  await openForm({ player: A });
  const g = sel('dr:rqf:1:group', ['Attack']);
  await h.onSelect(g);
  assert.equal(byId(last(g), 'rolls').max_values, 1);
  assert.equal(byId(last(g), 'rolls').min_values, 0);
  const s = sel('dr:rqf:1:group', ['Skill']);
  await h.onSelect(s);
  assert.equal(byId(last(s), 'rolls').max_values, 2);
});

test('pickRolls refuses a second attack', async () => {
  const { pickRolls } = await import('../src/request-form.js');
  const rollables = [{ key: 'strike:a', group: 'Attack' }, { key: 'strike:b', group: 'Attack' }, { key: 'skill:x', group: 'Skill' }];
  assert.deepEqual(pickRolls({ keys: ['skill:x'], group: 'Attack' }, rollables, ['strike:a']), { keys: ['skill:x', 'strike:a'] });
  assert.match(pickRolls({ keys: [], group: 'Attack' }, rollables, ['strike:a', 'strike:b']).error, /one attack/);
});

// ---- Skill actions in requests ----

test('form: Skill Action comes right after Skill in the kind list', async () => {
  await openForm({ player: A });
  const g = sel('dr:rqf:1:group', ['Skill']);
  await h.onSelect(g);
  const kinds = byId(last(g), 'group').options.map((o) => o.value);
  assert.equal(kinds[kinds.indexOf('Skill') + 1], 'Skill Action');
});

test('/request everyone autocomplete offers skill actions', async () => {
  const a = makeInteraction({ type: 'autocomplete', commandName: 'request', userId: GM, values: { everyone: true, __focused: { name: 'what', value: 'trip' } }, channelId: 'kchan' });
  await h.onAutocomplete(a);
  assert.ok(a.calls.responds[0].some((c) => c.value === 'action:trip'));
});

test('group request with a skill action and a target: the GM gets the Apply button', async () => {
  await h.onCommand(cmd(GM, { everyone: true, what: 'action:trip', target: 't1' }));
  const sentBefore = client.sent.length;
  await h.onButton(makeInteraction({ type: 'button', customId: 'dr:req:1', userId: A, channelId: 'kchan' }));
  assert.equal(store.getRoll(1).dc, 17);
  const dm = client.sent.slice(sentBefore).find((s) => /Apply Prone to Goblin Warrior/.test(JSON.stringify(s.payload)));
  assert.ok(dm, 'GM DM with Apply Prone');
});

test('form: a target without the needed defense says the GM sets the DC after the roll', async () => {
  await openForm({ player: A });
  await h.onSelect(sel('dr:rqf:1:group', ['Skill Action']));
  await h.onSelect(sel('dr:rqf:1:rolls', ['action:grapple']));
  const t = sel('dr:rqf:1:target', ['t1']); // the goblin has no synced Fortitude
  await h.onSelect(t);
  assert.match(last(t).content, /Grapple \(Athletics\) \(vs Goblin Warrior's Fortitude DC: not synced, you set it after the roll\)/);
});
