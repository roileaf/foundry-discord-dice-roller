import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { createMapStore } from '../src/map-store.js';
import { createHandlers, EPHEMERAL } from '../src/handlers.js';
import { makeClient, makeInteraction } from './fakes.js';

const worlds = JSON.parse(readFileSync(new URL('./fixtures/worlds.json', import.meta.url)));
const A = '111111111111111111'; // Valeros
const B = '222222222222222222'; // Ezren
const GM = '999999999999999999';
let store;
let maps;
let h;
let client;

const tok = (tokenId, col, row, extra = {}) => ({ tokenId, name: tokenId, x: col * 100, y: row * 100, w: 1, h: 1, disposition: 1, ...extra });
const scene = () => ({
  sceneId: 's1',
  name: 'Warrens Altar',
  grid: { size: 100, distance: 5, units: 'ft', diagonals: 4 },
  rect: { x: 0, y: 0, width: 1000, height: 800 },
  walls: [[400, 0, 400, 500]],
  tokens: [
    tok('tv', 1, 1, { actorId: 'valeros', name: 'Valeros', pc: true, speed: 25, owners: [A] }),
    // No owners: an upload from an older module; the linked character still counts.
    tok('te', 8, 5, { actorId: 'ezren', name: 'Ezren', pc: true, speed: 25 }),
    tok('orc', 6, 1, { name: 'Creature', gmName: 'Orc Warchief', disposition: -1, speed: 25, owners: [] }),
    tok('fam', 1, 6, { actorId: 'familiar', name: 'Familiar', speed: 25, owners: [A] }),
  ],
  bgKey: null,
});

beforeEach(async () => {
  store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-mh-')));
  for (const w of worlds) await store.setSnapshot({ ...structuredClone(w), syncedAt: new Date().toISOString() });
  maps = await createMapStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-mh-m-')));
  await maps.setScene('kingmaker', scene());
  h = createHandlers({ store, maps, gmIds: new Set([GM]), rng: () => 0.5, client: (client = makeClient()), log: { warn() {}, error() {} } });
});

const press = (action, userId, messageId = 'm1') => {
  const i = makeInteraction({ type: 'button', customId: `dr:map:${action}`, userId, channelId: 'kchan' });
  i.message.id = messageId;
  return i;
};
const at = (tokenId) => {
  const t = maps.get('kingmaker').tokens.find((x) => x.tokenId === tokenId);
  return [t.x / 100, t.y / 100];
};
/** A pick in the private token panel opened from public message m1. */
const pick = (customId, userId, value) => {
  const i = makeInteraction({ type: 'select', customId, userId, channelId: 'kchan' });
  i.message.id = 'panel';
  i.values = [value];
  return i;
};
const panelOf = async (userId) => {
  const i = press('token', userId);
  await h.onButton(i);
  return i.calls.replies[0];
};
const moves = () => store.pendingActions('kingmaker').filter((a) => a.type === 'moveToken');

test('/map posts the map image with the controls, in the channel', async () => {
  const i = makeInteraction({ commandName: 'map', userId: A, channelId: 'kchan' });
  await h.onCommand(i);
  const p = i.calls.replies[0];
  assert.notEqual(p.flags, EPHEMERAL);
  assert.equal(p.files[0].name, 'map.jpg');
  assert.equal(p.files[0].attachment[0], 0xff);
  assert.equal(p.embeds[0].image.url, 'attachment://map.jpg');
  assert.match(p.embeds[0].title, /Warrens Altar/);
  const ids = p.components.flatMap((r) => r.components.map((c) => c.custom_id));
  for (const id of ['dr:map:token', 'dr:map:n', 'dr:map:se', 'dr:map:goto', 'dr:map:undo', 'dr:map:zoom', 'dr:map:refresh']) assert.ok(ids.includes(id), id);
  // No menus in the public message: real names stay out of it.
  assert.ok(!p.components.some((r) => r.components.some((c) => c.type === 3)));
  assert.doesNotMatch(JSON.stringify(p.components), /Orc Warchief/);
});

test('Token… shows the GM every token by its real name, privately', async () => {
  const panel = await panelOf(GM);
  assert.equal(panel.flags, EPHEMERAL);
  const menu = panel.components[0].components[0];
  assert.equal(menu.custom_id, 'dr:mapgm:token:m1');
  const orc = menu.options.find((o) => o.value === 'orc');
  assert.equal(orc.label, 'Orc Warchief (G2)');
  assert.match(orc.description, /Hostile.*Creature/);
});

test('Token… shows a player only the tokens they own', async () => {
  const panel = await panelOf(A);
  assert.equal(panel.flags, EPHEMERAL);
  const menu = panel.components[0].components[0];
  assert.equal(menu.custom_id, 'dr:mapmine:m1');
  assert.deepEqual(menu.options.map((o) => o.value), ['tv', 'fam']);
  const none = await panelOf('333333333333333333');
  assert.match(none.content, /don't own a token/);
});

test('a player picks a token they own and moves it; never one they don\'t', async () => {
  const p = pick('dr:mapmine:m1', A, 'fam');
  await h.onSelect(p);
  assert.match(p.calls.updates[0].content, /Familiar/);
  assert.equal(client.edits.at(-1).messageId, 'm1');
  await h.onButton(press('n', A));
  assert.deepEqual(at('fam'), [1, 5]);
  assert.deepEqual(at('tv'), [1, 1]);

  const steal = pick('dr:mapmine:m1', A, 'orc');
  await h.onSelect(steal);
  assert.match(steal.calls.replies[0].content, /don't own/);
  const gmMenu = pick('dr:mapgm:token:m1', A, 'orc');
  await h.onSelect(gmMenu);
  assert.match(gmMenu.calls.replies[0].content, /Only GMs/);
  const old = pick('dr:mapsel', B, 'orc');
  await h.onSelect(old);
  assert.match(old.calls.replies[0].content, /Only GMs/);
});

test('the GM moves a creature; the channel only sees its public name', async () => {
  const p = pick('dr:mapgm:token:m1', GM, 'orc');
  await h.onSelect(p);
  assert.match(p.calls.updates[0].content, /Orc Warchief/);
  assert.doesNotMatch(JSON.stringify(client.edits.at(-1).payload.embeds), /Warchief/);
  const step = press('w', GM);
  await h.onButton(step);
  assert.deepEqual(at('orc'), [5, 1]);
  assert.match(step.calls.updates[0].embeds[0].description, /\*\*Creature\*\* moved/);
  assert.doesNotMatch(JSON.stringify(step.calls.updates[0]), /Warchief/);
});

test('no scene synced: says how to share one', async () => {
  const i = makeInteraction({ commandName: 'map', userId: A, channelId: 'dchan' });
  await h.onCommand(i);
  assert.match(i.calls.replies[0].content, /Share scenes with Discord/);
});

test('an arrow moves the player\'s own token, queues it for Foundry and counts the turn', async () => {
  const i = press('s', A);
  await h.onButton(i);
  assert.deepEqual(at('tv'), [1, 2]);
  const p = i.calls.updates[0];
  assert.match(p.embeds[0].description, /\*\*Valeros\*\* moved 5 ft to \*\*B3\*\*/);
  assert.match(p.embeds[0].description, /This turn: 5 ft = 1 Stride \(1 action\), 20 ft left in it/);
  assert.deepEqual(moves().map((a) => [a.tokenId, a.x, a.y, a.sceneId]), [['tv', 100, 200, 's1']]);
  // PF2e diagonals: 5, then 10.
  await h.onButton(press('se', A));
  const third = press('se', A);
  await h.onButton(third);
  assert.match(third.calls.updates[0].embeds[0].description, /moved 10 ft/);
  assert.match(third.calls.updates[0].embeds[0].description, /This turn: 20 ft = 1 Stride \(1 action\), 5 ft left/);
});

test('walls and creatures stop a step, privately', async () => {
  await maps.placeToken('kingmaker', 'tv', 300, 100);
  const i = press('e', A);
  await h.onButton(i);
  assert.equal(i.calls.replies[0].flags, EPHEMERAL);
  assert.match(i.calls.replies[0].content, /wall/);
  assert.deepEqual(at('tv'), [3, 1]);
  assert.equal(moves().length, 0);
});

test('a player without a token on the map is told so', async () => {
  const blank = press('n', '333333333333333333');
  await h.onButton(blank);
  assert.match(blank.calls.replies[0].content, /don't own a token/);
});

test('the GM picks a creature and moves it; without a pick there is nothing to move', async () => {
  const none = press('w', GM);
  await h.onButton(none);
  assert.match(none.calls.replies[0].content, /Pick the token/);
  // The old public menu still works on maps posted before the panel.
  const sel = makeInteraction({ type: 'select', customId: 'dr:mapsel', userId: GM, channelId: 'kchan' });
  sel.message.id = 'm1';
  sel.values = ['orc'];
  await h.onSelect(sel);
  assert.match(sel.calls.updates[0].embeds[0].description, /Moving \*\*Creature\*\*/);
  await h.onButton(press('w', GM));
  assert.deepEqual(at('orc'), [5, 1]);
});

test('the GM can move a player\'s character too', async () => {
  const sel = pick('dr:mapgm:token:m2', GM, 'tv');
  await h.onSelect(sel);
  await h.onButton(press('s', GM, 'm2'));
  assert.deepEqual(at('tv'), [1, 2]);
  const go = makeInteraction({ type: 'modal', customId: 'dr:mapgo', userId: GM, channelId: 'kchan', fields: { cell: 'B5' } });
  go.message.id = 'm2';
  await h.onModal(go);
  assert.deepEqual(at('tv'), [1, 4]);
});

test('Go to… finds a path around the wall and reports the distance', async () => {
  const open = press('goto', A);
  await h.onButton(open);
  assert.equal(open.calls.modals[0].custom_id, 'dr:mapgo');
  const go = makeInteraction({ type: 'modal', customId: 'dr:mapgo', userId: A, channelId: 'kchan', fields: { cell: 'f2' } });
  await h.onModal(go);
  assert.deepEqual(at('tv'), [5, 1]);
  const text = go.calls.updates[0].embeds[0].description;
  const feet = Number(text.match(/moved (\d+) ft to \*\*F2\*\*/)[1]);
  assert.ok(feet > 20, `around the wall: ${feet}`);
  assert.match(text, /Strides/, 'over Speed in PF2e');
});

test('Go to… refuses a bad square, a taken square and an unreachable one', async () => {
  for (const [cell, re] of [['hello', /isn't a square/], ['G2', /taken/], ['Z99', /off the map/]]) {
    const go = makeInteraction({ type: 'modal', customId: 'dr:mapgo', userId: A, channelId: 'kchan', fields: { cell } });
    await h.onModal(go);
    assert.match(go.calls.replies[0].content, re, cell);
  }
});

test('Undo takes back your own last move (the GM can undo anyone\'s) and queues the move back', async () => {
  await h.onButton(press('s', A));
  const other = press('undo', B);
  await h.onButton(other);
  assert.match(other.calls.replies[0].content, /Nothing of yours/);
  const undo = press('undo', A);
  await h.onButton(undo);
  assert.deepEqual(at('tv'), [1, 1]);
  assert.deepEqual(moves().at(-1), { ...moves().at(-1), tokenId: 'tv', x: 100, y: 100 });
  await h.onButton(press('s', B));
  const gm = press('undo', GM);
  await h.onButton(gm);
  assert.deepEqual(at('te'), [8, 5]);
});

test('Zoom switches between close up and the whole map', async () => {
  const z = press('zoom', A);
  await h.onButton(z);
  const label = z.calls.updates[0].components.flatMap((r) => r.components).find((c) => c.custom_id === 'dr:map:zoom').label;
  assert.equal(label, 'Close up');
});

test('the GM switches scenes from the panel; players cannot', async () => {
  await maps.setScene('kingmaker', { ...scene(), sceneId: 's2', name: 'Throne Room', tokens: [tok('tv2', 4, 4, { actorId: 'valeros', name: 'Valeros', pc: true, speed: 25, owners: [A] })] });
  const panel = await panelOf(GM);
  const menu = panel.components[1].components[0];
  assert.equal(menu.custom_id, 'dr:mapgm:scene:m1');
  assert.deepEqual(menu.options.map((o) => [o.label, !!o.default]), [['Warrens Altar', true], ['Throne Room', false]]);
  assert.equal((await panelOf(A)).components.length, 1, 'players get no scene menu or full view');

  const player = pick('dr:mapgm:scene:m1', A, 's2');
  await h.onSelect(player);
  assert.match(player.calls.replies[0].content, /Only GMs/);

  const gm = pick('dr:mapgm:scene:m1', GM, 's2');
  await h.onSelect(gm);
  assert.match(gm.calls.updates[0].content, /Throne Room/);
  const edit = client.edits.at(-1);
  assert.equal(edit.messageId, 'm1');
  assert.match(edit.payload.embeds[0].title, /Throne Room/);
  assert.match(edit.payload.embeds[0].description, /Switched to \*\*Throne Room\*\*/);
  assert.deepEqual(store.pendingActions('kingmaker').filter((a) => a.type === 'activateScene').map((a) => a.sceneId), ['s2']);
  // Players now move on the new scene.
  await h.onButton(press('n', A));
  assert.deepEqual([maps.get('kingmaker').tokens[0].x, maps.get('kingmaker').tokens[0].y], [400, 300]);
  assert.equal(store.pendingActions('kingmaker').find((a) => a.type === 'moveToken').sceneId, 's2');
});

test('with one scene the GM panel has no scene menu', async () => {
  const ids = (await panelOf(GM)).components.flatMap((r) => r.components.map((c) => c.custom_id));
  assert.deepEqual(ids, ['dr:mapgm:token:m1', 'dr:map:gmview']);
});

/** The test scene with token vision on, in daylight: the wall also blocks sight, so Valeros (B2) can't see the orc (G2). */
const withVision = () =>
  maps.setScene('kingmaker', {
    ...scene(),
    senseWalls: [[400, 0, 400, 500, 2, 2, 2]],
    vision: { enabled: true, fog: true, lit: true, darkness: 0 },
    lights: [],
    tokens: scene().tokens.map((t) => ({ ...t, sees: t.tokenId === 'tv', visionR: 0 })), // only Valeros has sight
  });

test("vision: a player's path ignores creatures they can't see and stops where it bumps into one", async () => {
  await withVision();
  const go = makeInteraction({ type: 'modal', customId: 'dr:mapgo', userId: A, channelId: 'kchan', fields: { cell: 'G2' } });
  await h.onModal(go);
  const text = go.calls.updates[0].embeds[0].description;
  assert.match(text, /something you couldn't see/i);
  const [col, row] = at('tv');
  assert.ok(Math.max(Math.abs(col - 6), Math.abs(row - 1)) === 1, `next to the orc: ${col},${row}`);
  assert.equal(moves().at(-1).tokenId, 'tv');
});

test('vision: the GM moving an unseen creature shows nothing of it in the channel, and tells the GM privately', async () => {
  await withVision();
  await h.onSelect(pick('dr:mapgm:token:m1', GM, 'orc'));
  const step = press('e', GM);
  await h.onButton(step);
  assert.deepEqual(at('orc'), [7, 1]);
  const pub = step.calls.updates[0];
  assert.doesNotMatch(JSON.stringify(pub.embeds), /Creature|Warchief|moved/);
  assert.equal(step.calls.replies.at(-1).flags, EPHEMERAL);
  assert.match(step.calls.replies.at(-1).content, /Orc Warchief.*moved/);
  // Fog memory: what the party saw is saved on the scene.
  assert.ok(await maps.explored('kingmaker', 's1'));
});

test("vision: the GM's full view shows the whole map, only to them", async () => {
  await withVision();
  const view = press('gmview', GM);
  await h.onButton(view);
  const r = view.calls.replies[0];
  assert.equal(r.flags, EPHEMERAL);
  assert.equal(r.files[0].name, 'map.jpg');
  const player = press('gmview', A);
  await h.onButton(player);
  assert.match(player.calls.replies[0].content, /Only GMs/);
});
