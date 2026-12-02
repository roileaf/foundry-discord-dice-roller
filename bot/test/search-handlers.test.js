import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { createSearchStore } from '../src/search-store.js';
import { createHandlers, EPHEMERAL } from '../src/handlers.js';
import { makeClient, makeInteraction } from './fakes.js';

const worlds = JSON.parse(readFileSync(new URL('./fixtures/worlds.json', import.meta.url)));
const A = '111111111111111111';
const FIREBALL = 'Compendium.pf2e.spells-srd.Item.fireball0000000';
let h;
let search;

beforeEach(async () => {
  const store = await createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-sh-')));
  for (const w of worlds) await store.setSnapshot({ ...structuredClone(w), syncedAt: new Date().toISOString() });
  search = await createSearchStore(await fs.mkdtemp(path.join(os.tmpdir(), 'dr-sh-s-')));
  await search.putPart('kingmaker', {
    pack: 'pf2e.spells-srd',
    part: 0,
    entries: [
      { id: FIREBALL, name: 'Fireball', pack: 'Spells', subtitle: 'Spell 3', text: 'A roaring blast of fire.' },
      { id: 'Compendium.pf2e.spells-srd.Item.fireshield00000', name: 'Fire Shield', pack: 'Spells', subtitle: 'Spell 4' },
    ],
  });
  await search.finish('kingmaker', ['pf2e.spells-srd']);
  h = createHandlers({ store, search, gmIds: new Set(['999999999999999999']), rng: () => 0.5, client: makeClient(), log: { warn() {}, error() {} } });
});

const modal = (query, channelId = 'kchan') => makeInteraction({ type: 'modal', customId: 'dr:fsearch', userId: A, channelId, fields: { query } });

test('/search opens the pop-up', async () => {
  const i = makeInteraction({ commandName: 'search', userId: A, channelId: 'kchan' });
  await h.onCommand(i);
  assert.equal(i.calls.modals[0].custom_id, 'dr:fsearch');
});

test('several matches: a private menu of them', async () => {
  const i = modal('fire');
  await h.onModal(i);
  const reply = i.calls.replies[0];
  assert.equal(reply.flags, EPHEMERAL);
  assert.deepEqual(reply.components[0].components[0].options.map((o) => o.label), ['Fire Shield', 'Fireball']);
  assert.deepEqual(reply.embeds, []);
});

test('one match: shown straight away', async () => {
  const i = modal('fireball');
  await h.onModal(i);
  assert.equal(i.calls.replies[0].embeds[0].title, 'Fireball');
});

test('no match, or nothing uploaded for this campaign, says so', async () => {
  const none = modal('zzz');
  await h.onModal(none);
  assert.match(none.calls.replies[0].content, /Nothing matches \*\*zzz\*\*/);
  const other = modal('fire', 'dchan');
  await h.onModal(other);
  assert.match(other.calls.replies[0].content, /Nothing to search yet/);
  assert.equal(other.calls.replies[0].flags, EPHEMERAL);
});

test('picking a match updates the message with its entry', async () => {
  const open = modal('fire');
  await h.onModal(open);
  const menu = open.calls.replies[0].components[0].components[0];
  const pick = makeInteraction({ type: 'select', customId: menu.custom_id, userId: A, channelId: 'kchan' });
  pick.values = [FIREBALL];
  await h.onSelect(pick);
  const shown = pick.calls.updates[0];
  assert.equal(shown.embeds[0].title, 'Fireball');
  assert.equal(shown.components[0].components[0].options.length, 2, 'the menu stays');
  assert.equal(shown.components[1].components[0].custom_id, `dr:srshow:${FIREBALL}`);
});

test('Show in channel posts the entry publicly, naming who shared it', async () => {
  const i = makeInteraction({ type: 'button', customId: `dr:srshow:${FIREBALL}`, userId: A, channelId: 'kchan' });
  await h.onButton(i);
  const post = i.calls.replies[0];
  assert.notEqual(post.flags, EPHEMERAL);
  assert.equal(post.embeds[0].title, 'Fireball');
  assert.match(post.embeds[0].author.name, /Shared by User 111/);
});

test('an entry removed since the search was made: asks to search again', async () => {
  await search.finish('kingmaker', []);
  const i = makeInteraction({ type: 'button', customId: `dr:srshow:${FIREBALL}`, userId: A, channelId: 'kchan' });
  await h.onButton(i);
  assert.match(i.calls.replies[0].content, /search again/);
});
