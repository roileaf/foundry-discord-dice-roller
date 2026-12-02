import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMapStore } from '../src/map-store.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'dr-map-'));
const scene = (extra = {}) => ({
  sceneId: 's1',
  name: 'Warrens',
  grid: { size: 100, distance: 5, diagonals: 4 },
  rect: { x: 0, y: 0, width: 1000, height: 800 },
  walls: [],
  tokens: [{ tokenId: 't1', name: 'Valeros', x: 0, y: 0, imgKey: 'a.webp' }, { tokenId: 't2', name: 'Orc', x: 100, y: 0, imgKey: 'a.webp' }],
  bgKey: 'bg1',
  ...extra,
});

test('a scene upload says which images are missing; once sent, they are not asked again', async () => {
  const s = await createMapStore(await tmp());
  assert.deepEqual(await s.setScene('w', scene()), { needBackground: true, needImages: ['a.webp'], needFog: false });
  await s.setBackground('w', 's1', 'bg1', Buffer.from('bg'));
  await s.addTokenImages('w', [{ key: 'a.webp', buffer: Buffer.from('img') }]);
  assert.deepEqual(await s.setScene('w', scene()), { needBackground: false, needImages: [], needFog: false });
  assert.deepEqual(await s.setScene('w', scene({ bgKey: 'bg2' })), { needBackground: true, needImages: [], needFog: false });
  const assets = await s.assets('w');
  assert.equal(assets.background.toString(), 'bg');
  assert.equal(assets.tokenImages.get('a.webp').toString(), 'img');
});

test('several scenes: the active one is current; switching and pruning', async () => {
  const dir = await tmp();
  const s = await createMapStore(dir);
  await s.setScene('w', scene());
  await s.setScene('w', scene({ sceneId: 's2', name: 'Throne Room', bgKey: 'bg2' }));
  assert.equal(s.get('w').sceneId, 's1', 'the first scene stays current until one is active');
  await s.setScene('w', scene({ sceneId: 's2', name: 'Throne Room', bgKey: 'bg2' }), { current: true });
  assert.equal(s.get('w').name, 'Throne Room');
  assert.deepEqual(s.list('w').map((x) => [x.sceneId, x.current]), [['s1', false], ['s2', true]]);
  await s.setBackground('w', 's1', 'bg1', Buffer.from('one'));
  await s.setBackground('w', 's2', 'bg2', Buffer.from('two'));
  assert.equal((await s.assets('w')).background.toString(), 'two');
  assert.equal((await s.assets('w', 's1')).background.toString(), 'one');
  assert.equal(await s.setCurrent('w', 's1'), true);
  assert.equal(await s.setCurrent('w', 'nope'), false);
  assert.equal((await createMapStore(dir)).get('w').sceneId, 's1', 'saved');
  await s.keepScenes('w', ['s2']);
  assert.equal(s.get('w').sceneId, 's2', 'the current scene was dropped: another one takes over');
  assert.deepEqual(s.list('w').map((x) => x.sceneId), ['s2']);
});

test('moves, the streak and Undo on the current scene; history survives a re-upload', async () => {
  const dir = await tmp();
  const s = await createMapStore(dir);
  await s.setScene('w', scene());
  await s.placeToken('w', 't1', 100, 100);
  await s.recordMove('w', { tokenId: 't1', userId: 'u1', from: { x: 0, y: 0 }, to: { x: 100, y: 100 }, feet: 5, diagonals: 1 });
  const streak = await s.recordMove('w', { tokenId: 't1', userId: 'u1', from: { x: 100, y: 100 }, to: { x: 200, y: 200 }, feet: 10, diagonals: 1 });
  assert.deepEqual([streak.feet, streak.diagonals], [15, 2]);
  const other = await s.recordMove('w', { tokenId: 't2', userId: 'u2', from: { x: 100, y: 0 }, to: { x: 200, y: 0 }, feet: 5, diagonals: 0 });
  assert.equal(other.feet, 5, 'another token moving starts a new streak');

  const again = await createMapStore(dir);
  assert.equal(again.get('w').tokens[0].x, 100, 'saved to disk');
  const undone = await again.popMove('w', (m) => m.userId === 'u1');
  assert.equal(undone.to.x, 200);
  await again.setScene('w', scene());
  assert.equal(again.get('w').history.length, 2);
  assert.equal(await again.placeToken('w', 't1', 5, 5, 'other-scene'), false);
});

test('0.7.0 data (one scene.json per world) is read', async () => {
  const dir = await tmp();
  const folder = path.join(dir, 'maps', Buffer.from('w').toString('base64url'));
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, 'scene.json'), JSON.stringify({ ...scene(), worldId: 'w' }));
  await fs.writeFile(path.join(folder, 'background.img'), 'old-bg');
  const s = await createMapStore(dir);
  assert.equal(s.get('w').sceneId, 's1');
  assert.equal((await s.assets('w')).background.toString(), 'old-bg');
});

test('remove forgets the world and its files', async () => {
  const dir = await tmp();
  const s = await createMapStore(dir);
  await s.setScene('w', scene());
  assert.equal(await s.remove('w'), true);
  assert.equal((await createMapStore(dir)).get('w'), null);
});
