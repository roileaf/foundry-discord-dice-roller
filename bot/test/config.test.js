import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';

const full = {
  DISCORD_TOKEN: 't',
  DISCORD_CLIENT_ID: 'c',
  DISCORD_GUILD_ID: 'g',
  FOUNDRY_TOKEN: 'f',
  FOUNDRY_ORIGIN: 'http://localhost:30000',
  GM_DISCORD_IDS: '1, 2',
};

test('missing vars are all named', () => {
  assert.throws(() => loadConfig({}), (err) => {
    for (const k of ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID', 'FOUNDRY_TOKEN', 'FOUNDRY_ORIGIN', 'GM_DISCORD_IDS']) {
      assert.ok(err.message.includes(k), `missing ${k}`);
    }
    return true;
  });
});

test('parses full env with defaults', () => {
  const c = loadConfig(full);
  assert.deepEqual(c.gmIds, new Set(['1', '2']));
  assert.equal(c.allowedChannels, null);
  assert.equal(c.port, 8787);
  assert.equal(c.dataDir, './data');
  assert.equal(c.foundryOrigin, 'http://localhost:30000');
});

test('allowed channels and port parsed', () => {
  const c = loadConfig({ ...full, ALLOWED_CHANNEL_IDS: 'a,b', PORT: '9000', DATA_DIR: '/data' });
  assert.deepEqual(c.allowedChannels, new Set(['a', 'b']));
  assert.equal(c.port, 9000);
  assert.equal(c.dataDir, '/data');
});

test('register-only config needs only Discord vars', () => {
  const c = loadConfig({ DISCORD_TOKEN: 't', DISCORD_CLIENT_ID: 'c', DISCORD_GUILD_ID: 'g' }, { registerOnly: true });
  assert.equal(c.discordToken, 't');
});

import { insideFoundryModule } from '../src/config.js';

test('detects running inside a Foundry module folder', () => {
  const exists = (p) => p.split('\\').join('/').replace(/^[A-Za-z]:/, '') === '/foundry/Data/modules/pf2e-discord-roller/module.json';
  assert.equal(insideFoundryModule('/foundry/Data/modules/pf2e-discord-roller/bot', exists), true);
  assert.equal(insideFoundryModule('/srv/discord-roller-bot', exists), false);
});
