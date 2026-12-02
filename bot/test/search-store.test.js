import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSearchStore } from '../src/search-store.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'dr-search-'));
const entry = (id, name = id) => ({ id, name, pack: 'Spells' });

test('a pack arrives in parts; part 0 replaces what the pack had', async () => {
  const s = await createSearchStore(await tmp());
  await s.putPart('w', { pack: 'pf2e.spells', part: 0, entries: [entry('a'), entry('b')] });
  await s.putPart('w', { pack: 'pf2e.spells', part: 1, entries: [entry('c')] });
  assert.deepEqual(s.entries('w').map((e) => e.id), ['a', 'b', 'c']);
  await s.putPart('w', { pack: 'pf2e.spells', part: 0, entries: [entry('d')] });
  assert.deepEqual(s.entries('w').map((e) => e.id), ['d']);
  assert.equal(s.get('w', 'd').name, 'd');
  assert.equal(s.get('w', 'a'), null);
});

test('finish keeps only the listed packs and saves to disk; a new store reads it back', async () => {
  const dir = await tmp();
  const s = await createSearchStore(dir);
  await s.putPart('w', { pack: 'p1', part: 0, entries: [entry('a')] });
  await s.putPart('w', { pack: 'p2', part: 0, entries: [entry('b')] });
  assert.deepEqual(await s.finish('w', ['p2']), { entries: 1, packs: 1 });
  const again = await createSearchStore(dir);
  assert.deepEqual(again.entries('w').map((e) => e.id), ['b']);
  assert.deepEqual(again.entries('other'), []);
});

test('remove forgets a world, on disk too', async () => {
  const dir = await tmp();
  const s = await createSearchStore(dir);
  await s.putPart('w', { pack: 'p1', part: 0, entries: [entry('a')] });
  await s.finish('w', ['p1']);
  assert.equal(await s.remove('w'), true);
  assert.deepEqual((await createSearchStore(dir)).entries('w'), []);
  assert.equal(await s.remove('w'), false);
});

test('odd world ids stay inside the data folder', async () => {
  const dir = await tmp();
  const s = await createSearchStore(dir);
  await s.putPart('../../evil', { pack: 'p', part: 0, entries: [entry('a')] });
  await s.finish('../../evil', ['p']);
  const files = await fs.readdir(path.join(dir, 'search'));
  assert.equal(files.length, 1);
  assert.ok(!files[0].includes('/') && !files[0].includes('..'));
  assert.equal((await createSearchStore(dir)).entries('../../evil').length, 1);
});
