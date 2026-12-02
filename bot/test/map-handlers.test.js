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

// Maps are private (ephemeral) messages; `pub` marks one posted in the channel by an older version.
const PRIVATE = { has: (f) => f === 64 };
const press = (action, userId, messageId = 'm1', { pub = false } = {}) => {
  const i = makeInteraction({ type: 'button', customId: `dr:map:${action}`, userId, channelId: 'kchan' });
  i.message.id = messageId;
  if (!pub) i.message.flags = PRIVATE;
  return i;
};
const at = (tokenId) => {
  const t = maps.get('kingmaker').tokens.find((x) => x.tokenId === tokenId);
  return [t.x / 100, t.y / 100];
};
/** A pick in a menu on private map m1. */
const pick = (customId, userId, value) => {
  const i = makeInteraction({ type: 'select', customId, userId, channelId: 'kchan' });
  i.message.id = 'm1';
  i.message.flags = PRIVATE;
  i.values = [value];
  return i;
};
const mapOf = async (userId) => {
  const i = makeInteraction({ commandName: 'map', userId, channelId: 'kchan' });
  await h.onCommand(i);
  return i.calls.replies[0];
};
const menus = (p) => p.components.flatMap((r) => r.components).filter((c) => c.type === 3);
const ids = (p) => p.components.flatMap((r) => r.components.map((c) => c.custom_id));
const modal = (userId, cell) => {
  const go = makeInteraction({ type: 'modal', customId: 'dr:mapgo', userId, channelId: 'kchan', fields: { cell } });
  go.message.id = 'm1';
  go.message.flags = PRIVATE;
  return go;
};
const moves = () => store.pendingActions('kingmaker').filter((a) => a.type === 'moveToken');

test('/map shows each user their own map, privately, with the controls', async () => {
  const p = await mapOf(A);
  assert.equal(p.flags, EPHEMERAL);
  assert.equal(p.files[0].name, 'map.jpg');
  assert.equal(p.files[0].attachment[0], 0xff);
  assert.equal(p.embeds[0].image.url, 'attachment://map.jpg');
  assert.match(p.embeds[0].title, /Warrens Altar/);
  assert.match(p.embeds[0].footer.text, /Only you see this map/);
  for (const id of ['dr:map:n', 'dr:map:se', 'dr:map:goto', 'dr:map:undo', 'dr:map:zoom', 'dr:map:refresh']) assert.ok(ids(p).includes(id), id);
  assert.doesNotMatch(JSON.stringify(p.components), /Orc Warchief/);
});

test("the GM's map lists every token by its real name", async () => {
  const p = await mapOf(GM);
  assert.equal(p.flags, EPHEMERAL);
  assert.match(p.embeds[0].footer.text, /GM view/);
  const [menu] = menus(p);
  assert.equal(menu.custom_id, 'dr:mapgm:token:map');
  const orc = menu.options.find((o) => o.value === 'orc');
  assert.equal(orc.label, 'Orc Warchief (G2)');
  assert.match(orc.description, /Hostile.*Creature/);
});

test("a player's map lists only the tokens they own (when more than one)", async () => {
  const [menu] = menus(await mapOf(A));
  assert.equal(menu.custom_id, 'dr:mapmine:map');
  assert.deepEqual(menu.options.map((o) => o.value), ['tv', 'fam']);
  assert.equal(menus(await mapOf(B)).length, 0, 'one token: no menu');
  const none = await mapOf('333333333333333333');
  assert.match(none.embeds[0].description, /don't own a token/);
});

test('a player picks a token they own and moves it; never one they don\'t', async () => {
  const p = pick('dr:mapmine:map', A, 'fam');
  await h.onSelect(p);
  assert.match(p.calls.updates[0].embeds[0].description, /Familiar/);
  await h.onButton(press('n', A));
  assert.deepEqual(at('fam'), [1, 5]);
  assert.deepEqual(at('tv'), [1, 1]);

  const steal = pick('dr:mapmine:map', A, 'orc');
  await h.onSelect(steal);
  assert.match(steal.calls.replies[0].content, /don't own/);
  const gmMenu = pick('dr:mapgm:token:map', A, 'orc');
  await h.onSelect(gmMenu);
  assert.match(gmMenu.calls.replies[0].content, /Only GMs/);
});

test('the GM moves a creature and sees its real name', async () => {
  const p = pick('dr:mapgm:token:map', GM, 'orc');
  await h.onSelect(p);
  assert.match(p.calls.updates[0].embeds[0].description, /Orc Warchief/);
  const step = press('w', GM);
  await h.onButton(step);
  assert.deepEqual(at('orc'), [5, 1]);
  assert.match(step.calls.updates[0].embeds[0].description, /\*\*Orc Warchief\*\* moved/);
  assert.deepEqual(moves().at(-1).name, 'Creature', 'Foundry gets the token, named as players see it');
});

test('a map posted in the channel by an older version opens a private map instead of changing', async () => {
  const old = press('n', A, 'pub1', { pub: true });
  await h.onButton(old);
  assert.deepEqual(at('tv'), [1, 1], 'nothing moved');
  assert.equal(old.calls.updates.length, 0);
  assert.equal(old.calls.replies[0].flags, EPHEMERAL);
  assert.equal(old.calls.replies[0].files[0].name, 'map.jpg');
  const sel = makeInteraction({ type: 'select', customId: 'dr:mapsel', userId: GM, channelId: 'kchan' });
  sel.values = ['orc'];
  await h.onSelect(sel);
  assert.equal(sel.calls.replies[0].flags, EPHEMERAL);
  const token = press('token', A);
  await h.onButton(token);
  assert.equal(token.calls.replies[0].flags, EPHEMERAL);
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
  await h.onSelect(pick('dr:mapgm:token:map', GM, 'orc'));
  await h.onButton(press('w', GM));
  assert.deepEqual(at('orc'), [5, 1]);
});

test('the GM can move a player\'s character too', async () => {
  await h.onSelect(pick('dr:mapgm:token:map', GM, 'tv'));
  await h.onButton(press('s', GM));
  assert.deepEqual(at('tv'), [1, 2]);
  await h.onModal(modal(GM, 'B5'));
  assert.deepEqual(at('tv'), [1, 4]);
});

test('Go to… finds a path around the wall and reports the distance', async () => {
  const open = press('goto', A);
  await h.onButton(open);
  assert.equal(open.calls.modals[0].custom_id, 'dr:mapgo');
  const go = modal(A, 'f2');
  await h.onModal(go);
  assert.deepEqual(at('tv'), [5, 1]);
  const text = go.calls.updates[0].embeds[0].description;
  const feet = Number(text.match(/moved (\d+) ft to \*\*F2\*\*/)[1]);
  assert.ok(feet > 20, `around the wall: ${feet}`);
  assert.match(text, /Strides/, 'over Speed in PF2e');
});

test('Go to… refuses a bad square, a taken square and an unreachable one', async () => {
  for (const [cell, re] of [['hello', /isn't a square/], ['G2', /taken/], ['Z99', /off the map/]]) {
    const go = modal(A, cell);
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

test('the GM switches scenes from the menu on their map; players cannot', async () => {
  await maps.setScene('kingmaker', { ...scene(), sceneId: 's2', name: 'Throne Room', tokens: [tok('tv2', 4, 4, { actorId: 'valeros', name: 'Valeros', pc: true, speed: 25, owners: [A] })] });
  const menu = menus(await mapOf(GM))[1];
  assert.equal(menu.custom_id, 'dr:mapgm:scene:map');
  assert.deepEqual(menu.options.map((o) => [o.label, !!o.default]), [['Warrens Altar', true], ['Throne Room', false]]);
  assert.ok(!ids(await mapOf(A)).includes('dr:mapgm:scene:map'), 'players get no scene menu');

  const player = pick('dr:mapgm:scene:map', A, 's2');
  await h.onSelect(player);
  assert.match(player.calls.replies[0].content, /Only GMs/);

  const gm = pick('dr:mapgm:scene:map', GM, 's2');
  await h.onSelect(gm);
  const shown = gm.calls.updates[0];
  assert.match(shown.embeds[0].title, /Throne Room/);
  assert.match(shown.embeds[0].description, /Switched to \*\*Throne Room\*\*/);
  assert.deepEqual(store.pendingActions('kingmaker').filter((a) => a.type === 'activateScene').map((a) => a.sceneId), ['s2']);
  // Players now move on the new scene.
  await h.onButton(press('n', A));
  assert.deepEqual([maps.get('kingmaker').tokens[0].x, maps.get('kingmaker').tokens[0].y], [400, 300]);
  assert.equal(store.pendingActions('kingmaker').find((a) => a.type === 'moveToken').sceneId, 's2');
});

test("with one scene the GM's map has no scene menu", async () => {
  assert.deepEqual(menus(await mapOf(GM)).map((m) => m.custom_id), ['dr:mapgm:token:map']);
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
  const go = modal(A, 'G2');
  await h.onModal(go);
  const text = go.calls.updates[0].embeds[0].description;
  assert.match(text, /something you couldn't see/i);
  const [col, row] = at('tv');
  assert.ok(Math.max(Math.abs(col - 6), Math.abs(row - 1)) === 1, `next to the orc: ${col},${row}`);
  assert.equal(moves().at(-1).tokenId, 'tv');
});

test('vision: the GM moves a creature the party cannot see, on their own full map; the explored area is saved', async () => {
  await withVision();
  await mapOf(A);
  assert.ok(await maps.explored('kingmaker', 's1'), "the player's sight is added to the explored area");
  await h.onSelect(pick('dr:mapgm:token:map', GM, 'orc'));
  const step = press('e', GM);
  await h.onButton(step);
  assert.deepEqual(at('orc'), [7, 1]);
  assert.match(step.calls.updates[0].embeds[0].description, /Orc Warchief.*moved/);
  assert.equal(step.calls.replies.length, 0, 'nothing posted anywhere else');
});

test("vision: a player's map comes from their own tokens' eyes", async () => {
  await withVision();
  // Ezren's player: Ezren has no sight here, so their map shows nothing and no token blocks their path knowingly.
  const p = await mapOf(B);
  assert.match(p.embeds[0].footer.text, /What your tokens see/);
});
