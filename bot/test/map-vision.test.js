import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { partyVision, visibilityPolygon, mergeExplored } from '../src/map-vision.js';

// 10 × 8 squares of 100 px. A wall (sight, light and sound) from x=400 down to y=500 splits west from east.
const W = (x0, y0, x1, y1, sight = 2, light = 2, sound = 2) => [x0, y0, x1, y1, sight, light, sound];
const tok = (tokenId, col, row, extra = {}) => ({ tokenId, name: tokenId, x: col * 100, y: row * 100, w: 1, h: 1, disposition: 1, owners: [], sees: false, visionR: 0, sightAngle: 360, rotation: 0, light: null, senses: [], ...extra });
const pc = (col, row, extra = {}) => tok('pc', col, row, { pc: true, sees: true, ...extra });
const map = (extra = {}) => ({
  sceneId: 's1',
  grid: { size: 100, distance: 5 },
  rect: { x: 0, y: 0, width: 1000, height: 800 },
  walls: [],
  senseWalls: [W(400, 0, 400, 500)],
  vision: { enabled: true, fog: true, lit: true, darkness: 0 },
  lights: [],
  tokens: [pc(1, 1), tok('orc', 6, 1, { disposition: -1 }), tok('goblin', 2, 6, { disposition: -1 })],
  ...extra,
});
const at = (col, row) => [col * 100 + 50, row * 100 + 50];
const sees = (v, col, row) => v.pointVisible(...at(col, row));
const light = (x, y, dim, extra = {}) => ({ x, y, dim, bright: dim / 2, angle: 360, rotation: 0, color: null, negative: false, walls: true, ...extra });

test('the sight polygon stops at walls and the map edge', () => {
  const poly = visibilityPolygon(150, 150, [W(400, 0, 400, 500)], Infinity, { x: 0, y: 0, width: 1000, height: 800 }, 4);
  const xs = poly.map((p) => p[0]);
  assert.ok(Math.max(...xs) <= 1000.001 && Math.min(...xs) >= -0.001);
  assert.ok(poly.some((p) => Math.abs(p[0] - 400) < 0.01), 'touches the wall');
});

test('without token vision everything is seen', () => {
  const v = partyVision(map({ vision: { enabled: false } }));
  assert.equal(v.all, true);
  assert.ok(v.tokenSeen('orc'));
});

test('daylight: walls block sight, open ground does not', () => {
  const v = partyVision(map());
  assert.ok(sees(v, 1, 1) && sees(v, 3, 3));
  assert.ok(!sees(v, 6, 1), 'behind the wall');
  assert.ok(sees(v, 5, 7), 'past the end of the wall');
  assert.ok(!v.tokenSeen('orc'));
  assert.ok(v.tokenSeen('goblin') && v.tokenSeen('pc'));
});

test('a limited wall is seen through once, not twice; a wall that only blocks sound doesn\'t block sight', () => {
  const one = [W(250, 0, 250, 800, 1, 1, 1)];
  assert.ok(sees(partyVision(map({ senseWalls: one })), 5, 1));
  assert.ok(!sees(partyVision(map({ senseWalls: [...one, W(350, 0, 350, 800, 1, 1, 1)] })), 5, 1));
  assert.ok(sees(partyVision(map({ senseWalls: [W(400, 0, 400, 800, 0, 0, 2)] })), 6, 1));
});

test('darkness: what the token\'s vision, its light or a lamp reaches; lights stop at light walls', () => {
  const dark = { enabled: true, fog: true, lit: false, darkness: 1 };
  let v = partyVision(map({ vision: dark }));
  assert.ok(sees(v, 1, 1), 'its own space');
  assert.ok(!sees(v, 3, 3));
  // Darkvision 150 px from the token's edge.
  v = partyVision(map({ vision: dark, tokens: [pc(1, 1, { visionR: 150 })] }));
  assert.ok(sees(v, 2, 2) && sees(v, 1, 3) && !sees(v, 1, 5));
  v = partyVision(map({ vision: dark, tokens: [pc(1, 1, { visionR: -1 })] }));
  assert.ok(sees(v, 1, 7) && !sees(v, 6, 1), 'unlimited darkvision still stops at walls');
  v = partyVision(map({ vision: dark, lights: [light(250, 650, 150)] }));
  assert.ok(v.tokenSeen('goblin'), 'the lamp lights the goblin');
  assert.ok(!sees(v, 6, 6), 'outside the lamp');
  v = partyVision(map({ vision: dark, lights: [light(450, 150, 300)] }));
  assert.ok(!sees(v, 3, 1), 'a lamp behind the wall lights nothing on this side');
  v = partyVision(map({ vision: dark, tokens: [pc(1, 1, { light: { dim: 150, bright: 50, angle: 360, color: null } })] }));
  assert.ok(sees(v, 2, 2) && !sees(v, 4, 4), 'a torch, measured from the token\'s edge');
});

test('a darkness source puts out the light inside it', () => {
  const v = partyVision(map({ lights: [light(250, 350, 120, { negative: true, walls: false })] }));
  assert.ok(!sees(v, 2, 3));
  assert.ok(sees(v, 3, 6));
});

test('vision cones follow the token\'s rotation (0 faces down)', () => {
  const v = partyVision(map({ senseWalls: [], tokens: [pc(5, 4, { sightAngle: 90, rotation: 0 })] }));
  assert.ok(sees(v, 5, 7), 'in front');
  assert.ok(!sees(v, 5, 1), 'behind');
});

test('nobody without sight is the party\'s eyes; creatures never are; a player-owned token is', () => {
  let v = partyVision(map({ tokens: [pc(1, 1, { sees: false }), tok('orc', 6, 1, { disposition: -1, sees: true })] }));
  assert.ok(!sees(v, 3, 3) && !sees(v, 6, 2));
  v = partyVision(map({ tokens: [tok('fam', 7, 1, { owners: ['111111111111111111'], sees: true })] }));
  assert.ok(sees(v, 8, 3));
});

test('hearing: an unseen creature within range and not behind a sound wall is detected, not seen', () => {
  const dark = { enabled: true, fog: true, lit: false, darkness: 1 };
  const hear = (range) => [{ id: 'hearing', range }];
  let v = partyVision(map({ vision: dark, tokens: [pc(1, 1, { senses: hear(-1) }), tok('goblin', 2, 6, { disposition: -1 }), tok('orc', 6, 1, { disposition: -1 })] }));
  assert.ok(!v.tokenSeen('goblin') && v.detected('goblin'));
  assert.ok(!v.detected('orc'), 'behind a wall that stops sound');
  v = partyVision(map({ vision: dark, tokens: [pc(1, 1, { senses: hear(200) }), tok('goblin', 2, 6, { disposition: -1 })] }));
  assert.ok(!v.detected('goblin'), 'out of range');
});

test('explored areas build up as an image over the map area', async () => {
  const first = await mergeExplored(map(), partyVision(map()), null);
  const moved = map({ tokens: [pc(7, 1)] });
  const both = await mergeExplored(moved, partyVision(moved), first);
  const shade = async (buf, x, y) => {
    const img = await loadImage(buf);
    const c = createCanvas(img.width, img.height);
    c.getContext('2d').drawImage(img, 0, 0);
    return c.getContext('2d').getImageData(Math.floor((x / 1000) * img.width), Math.floor((y / 800) * img.height), 1, 1).data[0];
  };
  assert.ok((await shade(first, 150, 150)) > 128);
  assert.ok((await shade(first, 650, 150)) < 128, 'behind the wall');
  assert.ok((await shade(both, 650, 150)) > 128 && (await shade(both, 150, 150)) > 128, 'kept and added');
});

test('a scene stored by an older version (lights without a radius, a token light as a number) still draws', async () => {
  const dark = { enabled: true, fog: true, lit: false, darkness: 1 };
  const old = map({ vision: dark, lights: [{ x: 250, y: 250, r: 300 }], tokens: [pc(1, 1, { light: 400 })] });
  const v = partyVision(old);
  assert.equal(v.lights.length, 0);
  assert.ok(Buffer.isBuffer(await mergeExplored(old, v, null)));
});

test("one player's view: only their tokens are the eyes; party members out of their sight are hidden", () => {
  // Two party tokens on either side of the wall; the ally behind it has darkvision.
  const m = map({ tokens: [pc(1, 1), tok('ally', 6, 1, { pc: true, sees: true, visionR: -1 }), tok('orc', 7, 2, { disposition: -1 })] });
  const party = partyVision(m);
  assert.ok(party.tokenSeen('ally') && party.tokenSeen('orc'), 'the whole party sees both sides');
  const mine = partyVision(m, { only: new Set(['pc']) });
  assert.ok(mine.tokenSeen('pc'));
  assert.ok(!mine.tokenSeen('ally') && !mine.tokenSeen('orc'), 'behind the wall');
  assert.ok(!mine.pointVisible(...at(6, 1)));
  const none = partyVision(m, { only: new Set() });
  assert.ok(!none.tokenSeen('pc') && !none.pointVisible(...at(1, 1)), 'no tokens of their own: nothing');
});
