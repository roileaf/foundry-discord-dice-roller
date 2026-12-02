import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partyVision, mergeExplored } from '../src/map-vision.js';

// 10 × 8 squares of 100 px. A wall from x=400 down to y=500 splits the west from the east.
const tok = (tokenId, col, row, extra = {}) => ({ tokenId, name: tokenId, x: col * 100, y: row * 100, w: 1, h: 1, disposition: 1, owners: [], ...extra });
const map = (extra = {}) => ({
  sceneId: 's1',
  grid: { size: 100, distance: 5 },
  rect: { x: 0, y: 0, width: 1000, height: 800 },
  walls: [],
  sightWalls: [[400, 0, 400, 500, 0]],
  vision: { enabled: true, fog: true, lit: true },
  lights: [],
  tokens: [tok('pc', 1, 1, { pc: true, sees: true, visionR: 0 }), tok('orc', 6, 1, { disposition: -1 }), tok('goblin', 2, 6, { disposition: -1 })],
  ...extra,
});
const seen = (v, col, row) => !!v.visible[row * v.cols + col];

test('without token vision everything is seen', () => {
  const v = partyVision(map({ vision: { enabled: false } }));
  assert.equal(v.all, true);
  assert.ok(v.tokenSeen('orc'));
});

test('daylight: walls block sight, open ground does not', () => {
  const v = partyVision(map());
  assert.ok(seen(v, 1, 1), 'own square');
  assert.ok(seen(v, 3, 3));
  assert.ok(!seen(v, 6, 1), 'behind the wall');
  assert.ok(seen(v, 5, 7), 'past the end of the wall');
  assert.ok(!v.tokenSeen('orc'));
  assert.ok(v.tokenSeen('goblin'));
  assert.ok(v.tokenSeen('pc'));
});

test('a limited wall is seen through once, not twice', () => {
  const walls = [[250, 0, 250, 800, 1]];
  assert.ok(seen(partyVision(map({ sightWalls: walls })), 5, 1));
  assert.ok(!seen(partyVision(map({ sightWalls: [...walls, [350, 0, 350, 800, 1]] })), 5, 1));
});

test('darkness: only what the token\'s vision, its light or a lamp reaches', () => {
  const dark = { enabled: true, fog: true, lit: false };
  let v = partyVision(map({ vision: dark }));
  assert.ok(seen(v, 1, 1), 'own square');
  assert.ok(!seen(v, 3, 3));
  v = partyVision(map({ vision: dark, tokens: [tok('pc', 1, 1, { pc: true, sees: true, visionR: 200 }), tok('goblin', 2, 6, { disposition: -1 })] }));
  assert.ok(seen(v, 2, 2) && !seen(v, 1, 5), 'darkvision 2 squares');
  v = partyVision(map({ vision: dark, tokens: [tok('pc', 1, 1, { pc: true, sees: true, visionR: -1 }), tok('goblin', 2, 6, { disposition: -1 })] }));
  assert.ok(seen(v, 1, 7) && !seen(v, 6, 1), 'unlimited darkvision still stops at walls');
  v = partyVision(map({ vision: dark, lights: [{ x: 250, y: 650, r: 150, walls: true }] }));
  assert.ok(v.tokenSeen('goblin'), 'the lamp lights the goblin');
  assert.ok(!seen(v, 6, 6), 'outside the lamp');
  v = partyVision(map({ vision: dark, tokens: [tok('pc', 1, 1, { pc: true, sees: true, visionR: 0, lightR: 150 })] }));
  assert.ok(seen(v, 2, 2) && !seen(v, 4, 4), 'a torch');
});

test('a token without sight sees nothing; creatures are not the party\'s eyes', () => {
  const v = partyVision(map({ tokens: [tok('pc', 1, 1, { pc: true, sees: false }), tok('orc', 6, 1, { disposition: -1, sees: true })] }));
  assert.ok(!seen(v, 3, 3));
  assert.ok(!seen(v, 6, 2));
});

test('a token owned by a player is one of the party\'s eyes', () => {
  const v = partyVision(map({ tokens: [tok('fam', 7, 1, { owners: ['111111111111111111'], sees: true })] }));
  assert.ok(seen(v, 8, 3));
});

test('explored squares are remembered and merged', () => {
  const v = partyVision(map());
  const first = mergeExplored(null, v);
  assert.equal(first.cols, 10);
  const moved = partyVision(map({ tokens: [tok('pc', 6, 1, { pc: true, sees: true })] }));
  const both = mergeExplored(first, moved);
  const at = (e, col, row) => !!(Buffer.from(e.bits, 'base64')[(row * e.cols + col) >> 3] & (1 << ((row * e.cols + col) & 7)));
  assert.ok(at(both, 1, 1) && at(both, 6, 1));
  assert.ok(!at(first, 6, 1));
  // A different grid starts over.
  assert.equal(mergeExplored({ cols: 3, rows: 3, bits: first.bits }, v).cols, 10);
});
