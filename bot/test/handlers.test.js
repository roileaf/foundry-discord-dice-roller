import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { createHandlers, EPHEMERAL } from '../src/handlers.js';
import { makeClient, makeInteraction } from './fakes.js';

const snapshot = JSON.parse(readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));
snapshot.syncedAt = new Date().toISOString();
const A = '111111111111111111';
const B = '222222222222222222';
const GM = '999999999999999999';
const GM2 = '888888888888888888';
const mid = () => 0.5; // d20 -> 11

let store;
let client;
let h;

async function setup({ withSnapshot = true, failDmFor, allowedChannels = null } = {}) {
  store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-h-')));
  if (withSnapshot) await store.setSnapshot(structuredClone(snapshot));
  client = makeClient({ failDmFor });
  h = createHandlers({ store, gmIds: new Set([GM, GM2]), allowedChannels, rng: mid, client });
}

const cmd = (commandName, userId, values = {}, extra = {}) => makeInteraction({ commandName, userId, values, ...extra });
const btn = (customId, userId) => makeInteraction({ type: 'button', customId, userId });
const isEphemeral = (p) => p.flags === EPHEMERAL;
const allText = (x) => JSON.stringify(x);

beforeEach(() => setup());

test('player /check posts public embed without DC and DMs each GM once', async () => {
  const i = cmd('check', A, { stat: 'athletics' });
  await h.onCommand(i);
  const reply = i.calls.replies[0];
  assert.ok(!isEphemeral(reply));
  assert.match(reply.embeds[0].author.name, /Valeros/);
  const roll = store.getRoll(1);
  assert.equal(roll.discordId, A);
  assert.equal(roll.total, 23);
  assert.equal(roll.messageId, i._replyId);
  assert.deepEqual(client.sent.map((s) => s.userId).sort(), [GM, GM2].sort());
  assert.equal(store.getRoll(1).gmDms.length, 2);
  const dmButtons = allText(client.sent[0].payload.components);
  assert.ok(dmButtons.includes('dr:setdc:1'));
  assert.ok(dmButtons.includes('dr:reveal:1'));
  assert.ok(dmButtons.includes('🎯') && dmButtons.includes('📢'));
});

test('secret /check replies ephemeral with exact text and posts nothing public', async () => {
  const i = cmd('check', A, { stat: 'perception', secret: true });
  await h.onCommand(i);
  assert.equal(i.calls.replies.length, 1);
  assert.ok(isEphemeral(i.calls.replies[0]));
  assert.equal(i.calls.replies[0].content, '🤫 Rolled secretly; the GM has the result.');
  assert.equal(i.calls.replies[0].embeds, undefined);
  assert.equal(store.getRoll(1).secret, true);
  assert.ok(!allText(client.sent[0].payload.components).includes('dr:reveal'));
});

test('no snapshot gives friendly ephemeral error', async () => {
  await setup({ withSnapshot: false });
  const i = cmd('check', A, { stat: 'athletics' });
  await h.onCommand(i);
  assert.ok(isEphemeral(i.calls.replies[0]));
  assert.equal(i.calls.replies[0].content, 'No character data yet — your GM needs to open Foundry once with the Discord Roller module enabled.');
});

test('unlinked user gets their ID', async () => {
  const i = cmd('check', '444444444444444444', { stat: 'athletics' });
  await h.onCommand(i);
  assert.equal(i.calls.replies[0].content, "You're not linked to a character. Ask your GM to link Discord ID `444444444444444444`.");
});

test('GM DM failure does not block the roll', async () => {
  await setup({ failDmFor: new Set([GM]) });
  const i = cmd('check', A, { stat: 'athletics' });
  await h.onCommand(i);
  assert.ok(!isEphemeral(i.calls.replies[0]));
  assert.ok(store.getRoll(1));
  assert.deepEqual(client.sent.map((s) => s.userId), [GM2]);
});

test('GM can roll as any PC with pc option; player cannot', async () => {
  const g = cmd('check', GM, { stat: 'arcana', pc: 'actorB' });
  await h.onCommand(g);
  assert.match(g.calls.replies[0].embeds[0].author.name, /Ezren/);
  const p = cmd('check', A, { stat: 'arcana', pc: 'actorB' });
  await h.onCommand(p);
  assert.ok(isEphemeral(p.calls.replies[0]));
  assert.match(p.calls.replies[0].content, /Only GMs/);
});

test('/strike posts damage buttons; only roller can press them', async () => {
  const i = cmd('strike', A, { weapon: 'longsword', map: 2 });
  await h.onCommand(i);
  assert.equal(store.getRoll(1).total, 19);
  const comps = allText(i.calls.replies[0].components);
  assert.ok(comps.includes('dr:dmg:1') && comps.includes('dr:crit:1'));
  const other = btn('dr:dmg:1', B);
  await h.onButton(other);
  assert.ok(isEphemeral(other.calls.replies[0]));
  const mine = btn('dr:crit:1', A);
  await h.onButton(mine);
  assert.ok(!isEphemeral(mine.calls.replies[0]));
  assert.equal(store.getRoll(2).kind, 'critical');
});

test('/r free roll is public and stored; bad formula is ephemeral', async () => {
  const i = cmd('r', A, { formula: '2d6+1' });
  await h.onCommand(i);
  assert.ok(!isEphemeral(i.calls.replies[0]));
  assert.equal(store.getRoll(1).kind, 'free');
  assert.equal(client.sent.length, 0);
  const bad = cmd('r', A, { formula: '1000d1000' });
  await h.onCommand(bad);
  assert.ok(isEphemeral(bad.calls.replies[0]));
  assert.match(bad.calls.replies[0].content, /^Bad formula/);
});

test('/request flow: GM only, target only, DC hidden, degree to GM', async () => {
  const p = cmd('request', A, { player: B, stat: 'arcana', dc: 20 });
  await h.onCommand(p);
  assert.ok(isEphemeral(p.calls.replies[0]));

  const g = cmd('request', GM, { player: B, stat: 'arcana', dc: 20 });
  await h.onCommand(g);
  const post = g.calls.replies[0];
  assert.ok(!isEphemeral(post));
  assert.ok(allText(post.components).includes('dr:req:1'));
  assert.ok(!allText(post).includes('20'));

  const wrong = btn('dr:req:1', A);
  await h.onButton(wrong);
  assert.ok(isEphemeral(wrong.calls.replies[0]));

  const right = btn('dr:req:1', B);
  await h.onButton(right);
  const roll = store.getRoll(1);
  assert.equal(roll.dc, 20);
  assert.equal(roll.degree, 2); // 11 + 14 = 25 vs 20
  assert.equal(roll.requestId, 1);
  assert.ok(!allText(right.calls.replies[0]).includes('Success'));
  assert.deepEqual(right.calls.messageEdits[0].components, []);
  const dm = client.sent.find((s) => s.userId === GM);
  assert.ok(allText(dm.payload.embeds).includes('Success'));
  assert.ok(!allText(dm.payload.components).includes('dr:setdc'));

  const again = btn('dr:req:1', B);
  await h.onButton(again);
  assert.ok(isEphemeral(again.calls.replies[0]));
  assert.equal(store.getRoll(2), undefined);
});

test('Set DC modal computes degree and edits GM DMs; reveal posts outcome only', async () => {
  await h.onCommand(cmd('check', A, { stat: 'athletics' }));

  const notGm = btn('dr:setdc:1', A);
  await h.onButton(notGm);
  assert.equal(notGm.calls.modals.length, 0);

  const open = btn('dr:setdc:1', GM);
  await h.onButton(open);
  assert.equal(open.calls.modals[0].custom_id, 'dr:dc:1');

  const early = btn('dr:reveal:1', GM);
  await h.onButton(early);
  assert.match(early.calls.replies[0].content, /Set a DC first/);

  const submit = makeInteraction({ type: 'modal', customId: 'dr:dc:1', userId: GM, fields: { dc: '20' } });
  await h.onModal(submit);
  assert.equal(store.getRoll(1).degree, 2);
  assert.equal(client.edits.length, 2);
  assert.ok(allText(client.edits[0].payload).includes('Success'));

  const reveal = btn('dr:reveal:1', GM);
  await h.onButton(reveal);
  const posted = client.channelMessages[0];
  assert.equal(posted.channelId, 'chan1');
  assert.equal(posted.payload.content, 'Outcome: Success');
  assert.ok(!allText(posted.payload).includes('20'));
  assert.equal(store.getRoll(1).revealed, true);
});

test('bad DC in modal is rejected', async () => {
  await h.onCommand(cmd('check', A, { stat: 'athletics' }));
  const submit = makeInteraction({ type: 'modal', customId: 'dr:dc:1', userId: GM, fields: { dc: 'abc' } });
  await h.onModal(submit);
  assert.ok(isEphemeral(submit.calls.replies[0]));
  assert.equal(store.getRoll(1).dc, undefined);
});

test('allowed channels restrict commands, threads inherit parent', async () => {
  await setup({ allowedChannels: new Set(['ok']) });
  const blocked = cmd('check', A, { stat: 'athletics' }, { channelId: 'other' });
  await h.onCommand(blocked);
  assert.ok(isEphemeral(blocked.calls.replies[0]));
  const thread = cmd('check', A, { stat: 'athletics' }, { channelId: 'thread1', parentId: 'ok' });
  await h.onCommand(thread);
  assert.ok(!isEphemeral(thread.calls.replies[0]));
});

test('/link shows ID and PC', async () => {
  const i = cmd('link', A);
  await h.onCommand(i);
  assert.ok(isEphemeral(i.calls.replies[0]));
  assert.match(i.calls.replies[0].content, /111111111111111111/);
  assert.match(i.calls.replies[0].content, /Valeros/);
});

test('/spell dc shows DC without storing a roll', async () => {
  const i = cmd('spell', B, { mode: 'dc' });
  await h.onCommand(i);
  assert.ok(allText(i.calls.replies[0]).includes('23'));
  assert.equal(store.getRoll(1), undefined);
});

test('autocomplete stats for caller PC', async () => {
  const i = makeInteraction({ type: 'autocomplete', commandName: 'check', userId: A, values: { __focused: { name: 'stat', value: 'ath' } } });
  await h.onAutocomplete(i);
  assert.deepEqual(i.calls.responds[0], [{ name: 'Athletics', value: 'athletics' }]);
});

test('autocomplete pc lists all PCs for GM only', async () => {
  const g = makeInteraction({ type: 'autocomplete', commandName: 'check', userId: GM, values: { __focused: { name: 'pc', value: '' } } });
  await h.onAutocomplete(g);
  assert.equal(g.calls.responds[0].length, 2);
  const p = makeInteraction({ type: 'autocomplete', commandName: 'check', userId: A, values: { __focused: { name: 'pc', value: '' } } });
  await h.onAutocomplete(p);
  assert.deepEqual(p.calls.responds[0], []);
});

test('reveal defers, posts once even when clicked twice', async () => {
  await h.onCommand(cmd('check', A, { stat: 'athletics' }));
  await h.onModal(makeInteraction({ type: 'modal', customId: 'dr:dc:1', userId: GM, fields: { dc: '20' } }));
  const first = btn('dr:reveal:1', GM);
  await h.onButton(first);
  assert.equal(first.calls.defers.length, 1);
  assert.equal(first.calls.edits[0].content, 'Posted: Outcome: Success');
  const second = btn('dr:reveal:1', GM2);
  await h.onButton(second);
  assert.equal(client.channelMessages.length, 1);
  assert.match(allText(second.calls.edits[0] ?? second.calls.replies[0]), /already revealed/i);
});

test('set DC modal defers before editing DMs', async () => {
  await h.onCommand(cmd('check', A, { stat: 'athletics' }));
  const submit = makeInteraction({ type: 'modal', customId: 'dr:dc:1', userId: GM, fields: { dc: '20' } });
  await h.onModal(submit);
  assert.equal(submit.calls.defers.length, 1);
  assert.match(submit.calls.edits[0].content, /Success/);
});

test('GM can roll /spell as any PC; player cannot', async () => {
  const g = cmd('spell', GM, { mode: 'attack', pc: 'actorB' });
  await h.onCommand(g);
  assert.ok(!isEphemeral(g.calls.replies[0]));
  assert.match(g.calls.replies[0].embeds[0].author.name, /Ezren/);
  const p = cmd('spell', A, { mode: 'dc', pc: 'actorB' });
  await h.onCommand(p);
  assert.ok(isEphemeral(p.calls.replies[0]));
});

test('GM can press damage buttons on a player strike', async () => {
  await h.onCommand(cmd('strike', A, { weapon: 'longsword' }));
  const g = btn('dr:dmg:1', GM);
  await h.onButton(g);
  assert.ok(!isEphemeral(g.calls.replies[0]));
  assert.equal(store.getRoll(2).kind, 'damage');
  assert.equal(store.getRoll(2).actorId, 'actorA');
});

test('GM entry autocomplete follows pc option', async () => {
  const i = makeInteraction({ type: 'autocomplete', commandName: 'spell', userId: GM, values: { pc: 'actorB', __focused: { name: 'entry', value: '' } } });
  await h.onAutocomplete(i);
  assert.deepEqual(i.calls.responds[0], [{ name: 'Arcane Prepared', value: 'Arcane Prepared' }]);
});

test('/spell command definition has a pc option', async () => {
  const { commands } = await import('../src/commands.js');
  assert.ok(commands.find((c) => c.name === 'spell').options.some((o) => o.name === 'pc'));
});

test('GM can press a request Roll button for the player', async () => {
  await h.onCommand(cmd('request', GM, { player: B, stat: 'arcana', dc: 20 }));
  const g = btn('dr:req:1', GM2);
  await h.onButton(g);
  assert.ok(!isEphemeral(g.calls.replies[0]));
  const roll = store.getRoll(1);
  assert.equal(roll.actorId, 'actorB');
  assert.equal(roll.degree, 2);
  const again = btn('dr:req:1', B);
  await h.onButton(again);
  assert.match(again.calls.replies[0].content, /already rolled/);
});

test('reveal without channel access explains the permission problem and stays unrevealed', async () => {
  store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-h-')));
  await store.setSnapshot(structuredClone(snapshot));
  client = makeClient({ channelError: Object.assign(new Error('Missing Access'), { code: 50001 }) });
  h = createHandlers({ store, gmIds: new Set([GM, GM2]), rng: mid, client, log: { warn() {}, error() {} } });
  await h.onCommand(cmd('check', A, { stat: 'athletics' }));
  await h.onModal(makeInteraction({ type: 'modal', customId: 'dr:dc:1', userId: GM, fields: { dc: '20' } }));
  const r = btn('dr:reveal:1', GM);
  await h.onButton(r);
  assert.match(r.calls.edits.at(-1).content, /can't post in that channel/);
  assert.match(r.calls.edits.at(-1).content, /Read Message History/);
  assert.equal(store.getRoll(1).revealed, false);
});
