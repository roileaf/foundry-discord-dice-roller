// initAutoSync's hooks (scripts/sync.js), with just enough of Foundry's globals stubbed.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const KT = 'pf2e-kingmaker-tools';
let hooks;
let timers;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

const actorWith = (props, flags = {}) => ({ ...props, getFlag: (scope, key) => (scope === KT ? flags[key] : undefined) });
const structure = actorWith({ id: 'struct-1', type: 'npc' }, { structureData: { id: 'inn' } });
const party = actorWith({ id: 'party', type: 'party' }, { 'kingdom-sheet': { settlements: [{ sceneId: 'scene-town' }] } });

beforeEach(() => {
  hooks = {};
  timers = 0;
  const scenes = [{ id: 'scene-town', tokens: [{ actorId: 'struct-1' }] }, { id: 'scene-map', tokens: [] }];
  scenes.active = scenes[1]; // the settlement scene is not the active one
  globalThis.Hooks = { on: (name, fn) => (hooks[name] ??= []).push(fn), callAll() {} };
  globalThis.game = {
    settings: { get: (_m, key) => ({ autoSync: true, botUrl: '', mappings: [] })[key] },
    user: { isGM: true },
    users: { activeGM: { isSelf: true }, get: () => null },
    system: { id: 'none' },
    actors: Object.assign([party, structure], { get: (id) => [party, structure].find((a) => a.id === id) }),
    scenes,
  };
  globalThis.setTimeout = () => ++timers;
  globalThis.clearTimeout = () => {};
});

afterEach(() => {
  globalThis.setTimeout = realSetTimeout;
  globalThis.clearTimeout = realClearTimeout;
  delete globalThis.Hooks;
  delete globalThis.game;
});

const fire = async (name, ...args) => {
  for (const fn of hooks[name] ?? []) fn(...args);
  await new Promise((r) => realSetTimeout(r, 0));
};

test('an item added, changed or removed on a structure NPC of an inactive settlement scene schedules a sync', async () => {
  const { initAutoSync } = await import('../sync.js');
  initAutoSync();
  for (const hook of ['createItem', 'updateItem', 'deleteItem']) {
    const before = timers;
    await fire(hook, { name: 'Slowed', parent: structure });
    assert.equal(timers, before + 1, hook);
  }
});

test('item hooks never throw: an item with no parent, or a structure check that fails', async () => {
  const { initAutoSync } = await import('../sync.js');
  initAutoSync();
  const broken = { id: 'x', type: 'npc', getFlag() { throw new Error('boom'); } };
  for (const hook of ['createItem', 'updateItem', 'deleteItem']) {
    await fire(hook, { name: 'Loose' });
    await fire(hook, null);
    await fire(hook, { name: 'Odd', parent: broken });
  }
  assert.equal(timers, 0);
});
