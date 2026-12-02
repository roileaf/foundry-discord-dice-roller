import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEGACY_IDS, firstLegacy, moduleFlags } from './legacy.js';

test('older ids are tried newest first', () => {
  assert.deepEqual(LEGACY_IDS, ['discord-roller', 'pf2e-discord-roller']);
});

test('firstLegacy finds a setting under the newest older id that has it', () => {
  const stored = { 'discord-roller.channels': '"123"', 'pf2e-discord-roller.channels': '"old"', 'pf2e-discord-roller.mappings': '[]' };
  const get = (key) => stored[key];
  assert.deepEqual(firstLegacy(get, 'channels'), { id: 'discord-roller', value: '"123"' });
  assert.deepEqual(firstLegacy(get, 'mappings'), { id: 'pf2e-discord-roller', value: '[]' });
  assert.equal(firstLegacy(get, 'botUrl'), null);
  assert.equal(firstLegacy(() => null, 'botUrl'), null, 'null means not stored');
});

test("moduleFlags reads a chat message's flags under the current id or an older one", () => {
  assert.deepEqual(moduleFlags({ flags: { squire: { rollId: 1 } } }, 'squire'), { rollId: 1 });
  assert.deepEqual(moduleFlags({ flags: { 'discord-roller': { rollId: 2 } } }, 'squire'), { rollId: 2 });
  assert.deepEqual(moduleFlags({ flags: { 'pf2e-discord-roller': { rollId: 3 } } }, 'squire'), { rollId: 3 });
  assert.equal(moduleFlags({ flags: {} }, 'squire'), null);
  assert.equal(moduleFlags(null, 'squire'), null);
});
