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

const tok = (tokenId, col, row, extra = {}) => ({ tokenId, name: tokenId, x: col * 100, y: row * 100, w: 1, h: 1, disposition: 1, ...extra });
const scene = () => ({
  sceneId: 's1',
  name: 'Warrens Altar',
  grid: { size: 100, distance: 5, units: 'ft', diagonals: 4 },
  rect: { x: 0, y: 0, width: 1000, height: 800 },
  walls: [[400, 0, 400, 500]],
  tokens: [
    tok('tv', 1, 1, { actorId: 'valeros', name: 'Valeros', pc: true, speed: 25 }),
    tok('te', 8, 5, { actorId: 'ezren', name: 'Ezren', pc: true, speed: 25 }),
    tok('orc', 6, 1, { name: 'Orc', disposition: -1, speed: 25 }),
  ],
  bgKey: null,
});

beforeEach(async () => {
  store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-mh-')));
  for (const w of worlds) await store.setSnapshot({ ...structuredClone(w), syncedAt: new Date().toISOString() });
  maps = await createMapStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-mh-m-')));
  await maps.setScene('kingmaker', scene());
  h = createHandlers({ store, maps, gmIds: new Set([GM]), rng: () => 0.5, client: makeClient(), log: { warn() {}, error() {} } });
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
  for (const id of ['dr:mapsel', 'dr:map:n', 'dr:map:se', 'dr:map:goto', 'dr:map:undo', 'dr:map:zoom', 'dr:map:refresh']) assert.ok(ids.includes(id), id);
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
  assert.match(p.embeds[0].description, /This turn: 5 ft of 25 ft Speed/);
  assert.deepEqual(moves().map((a) => [a.tokenId, a.x, a.y, a.sceneId]), [['tv', 100, 200, 's1']]);
  // PF2e diagonals: 5, then 10.
  await h.onButton(press('se', A));
  const third = press('se', A);
  await h.onButton(third);
  assert.match(third.calls.updates[0].embeds[0].description, /moved 10 ft/);
  assert.match(third.calls.updates[0].embeds[0].description, /This turn: 20 ft/);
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

test('a player without a token on the map is told so; only GMs use the token menu', async () => {
  const blank = press('n', '333333333333333333');
  await h.onButton(blank);
  assert.match(blank.calls.replies[0].content, /isn't on this map/);
  const sel = makeInteraction({ type: 'select', customId: 'dr:mapsel', userId: A, channelId: 'kchan' });
  sel.values = ['orc'];
  await h.onSelect(sel);
  assert.match(sel.calls.replies[0].content, /Only GMs/);
});

test('the GM picks a creature and moves it; without a pick there is nothing to move', async () => {
  const none = press('w', GM);
  await h.onButton(none);
  assert.match(none.calls.replies[0].content, /Pick the token/);
  const sel = makeInteraction({ type: 'select', customId: 'dr:mapsel', userId: GM, channelId: 'kchan' });
  sel.message.id = 'm1';
  sel.values = ['orc'];
  await h.onSelect(sel);
  assert.match(sel.calls.updates[0].embeds[0].description, /Moving \*\*Orc\*\*/);
  await h.onButton(press('w', GM));
  assert.deepEqual(at('orc'), [5, 1]);
});

test('the GM can move a player\'s character too', async () => {
  const sel = makeInteraction({ type: 'select', customId: 'dr:mapsel', userId: GM, channelId: 'kchan' });
  sel.message.id = 'm2';
  sel.values = ['tv'];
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

test('the GM switches scenes from the map; players cannot', async () => {
  await maps.setScene('kingmaker', { ...scene(), sceneId: 's2', name: 'Throne Room', tokens: [tok('tv2', 4, 4, { actorId: 'valeros', name: 'Valeros', pc: true, speed: 25 })] });
  const open = makeInteraction({ commandName: 'map', userId: GM, channelId: 'kchan' });
  await h.onCommand(open);
  const menu = open.calls.replies[0].components[0].components[0];
  assert.equal(menu.custom_id, 'dr:mapscene');
  assert.deepEqual(menu.options.map((o) => [o.label, !!o.default]), [['Warrens Altar', true], ['Throne Room', false]]);

  const player = makeInteraction({ type: 'select', customId: 'dr:mapscene', userId: A, channelId: 'kchan' });
  player.values = ['s2'];
  await h.onSelect(player);
  assert.match(player.calls.replies[0].content, /Only GMs/);

  const gm = makeInteraction({ type: 'select', customId: 'dr:mapscene', userId: GM, channelId: 'kchan' });
  gm.values = ['s2'];
  await h.onSelect(gm);
  const p = gm.calls.updates[0];
  assert.match(p.embeds[0].title, /Throne Room/);
  assert.match(p.embeds[0].description, /Switched to \*\*Throne Room\*\*/);
  assert.deepEqual(store.pendingActions('kingmaker').filter((a) => a.type === 'activateScene').map((a) => a.sceneId), ['s2']);
  // Players now move on the new scene.
  await h.onButton(press('n', A));
  assert.deepEqual([maps.get('kingmaker').tokens[0].x, maps.get('kingmaker').tokens[0].y], [400, 300]);
  assert.equal(store.pendingActions('kingmaker').find((a) => a.type === 'moveToken').sceneId, 's2');
});

test('with one scene there is no scene menu', async () => {
  const open = makeInteraction({ commandName: 'map', userId: GM, channelId: 'kchan' });
  await h.onCommand(open);
  assert.equal(open.calls.replies[0].components[0].components[0].custom_id, 'dr:mapsel');
});
