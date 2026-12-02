import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneData, movementWalls, senseWalls, visibleName, backgroundKey, hashString, actorSpeed } from './map-scene.js';

const WALL = { NONE: 0, NORMAL: 20 };
const DOOR = { NONE: 0, DOOR: 1, SECRET: 2 };
const DS = { CLOSED: 0, OPEN: 1, LOCKED: 2 };
const consts = { WALL, DOOR, DS };

test('walls that block movement: normal walls and closed, locked or secret doors; not open doors or ethereal walls', () => {
  const walls = [
    { c: [0, 0, 100, 0], move: WALL.NORMAL, door: DOOR.NONE, ds: DS.CLOSED },
    { c: [1, 1, 2, 2], move: WALL.NONE, door: DOOR.NONE, ds: DS.CLOSED },
    { c: [3, 3, 4, 4], move: WALL.NORMAL, door: DOOR.DOOR, ds: DS.OPEN },
    { c: [5, 5, 6, 6], move: WALL.NORMAL, door: DOOR.DOOR, ds: DS.LOCKED },
    { c: [7, 7, 8, 8], move: WALL.NORMAL, door: DOOR.SECRET, ds: DS.CLOSED },
  ];
  assert.deepEqual(movementWalls(walls, consts), [[0, 0, 100, 0], [5, 5, 6, 6], [7, 7, 8, 8]]);
});

test('a creature\'s name is shown only when players could see it in Foundry', () => {
  const MODES = { NONE: 0, CONTROL: 10, OWNER_HOVER: 20, HOVER: 30, OWNER: 40, ALWAYS: 50 };
  assert.equal(visibleName({ name: 'Ogre Boss', displayName: MODES.ALWAYS }, { pc: false }, MODES), 'Ogre Boss');
  assert.equal(visibleName({ name: 'Ogre Boss', displayName: MODES.HOVER }, { pc: false }, MODES), 'Ogre Boss');
  assert.equal(visibleName({ name: 'Ogre Boss', displayName: MODES.OWNER }, { pc: false }, MODES), 'Creature');
  assert.equal(visibleName({ name: 'Valeros', displayName: MODES.NONE }, { pc: true }, MODES), 'Valeros');
});

test('speed per system', () => {
  assert.equal(actorSpeed('pf2e', { system: { attributes: { speed: { total: 25, value: 20 } } } }), 25);
  assert.equal(actorSpeed('dnd5e', { system: { attributes: { movement: { walk: 30 } } } }), 30);
  assert.equal(actorSpeed('draw-steel', { system: { movement: { value: 5 } } }), 5);
  assert.equal(actorSpeed('daggerheart', { system: {} }), null);
});

test('scene data: grid, the map area, walls and visible tokens only', () => {
  const data = sceneData(
    {
      id: 's1',
      name: 'Warrens',
      grid: { size: 100, distance: 5, units: 'ft', diagonals: 4 },
      sceneRect: { x: 200, y: 100, width: 1000, height: 800 },
      walls: [{ c: [0, 0, 1, 1], move: WALL.NORMAL, door: 0, ds: 0 }],
      tokens: [
        { id: 't1', actorId: 'a1', name: 'Valeros', x: 300, y: 200, width: 1, height: 1, disposition: 1, hidden: false, displayName: 0, src: 'tokens/v.webp', pc: true, speed: 25, owners: ['111111111111111111'] },
        { id: 't2', actorId: 'a2', name: 'Hidden Ninja', x: 400, y: 200, width: 1, height: 1, disposition: -1, hidden: true, displayName: 50, src: 'n.webp', pc: false, speed: 30 },
        { id: 't3', actorId: 'a3', name: 'Ogre', x: 500, y: 200, width: 2, height: 2, disposition: -1, hidden: false, displayName: 50, src: 'o.webp', pc: false, speed: 30 },
        { id: 't4', actorId: 'a4', name: 'Secret Lich', x: 700, y: 200, width: 1, height: 1, disposition: -1, hidden: false, displayName: 0, src: 'l.webp', pc: false, speed: 25 },
      ],
      bgKey: 'k',
    },
    { consts, modes: { HOVER: 30, ALWAYS: 50 } },
  );
  assert.deepEqual(data.grid, { size: 100, distance: 5, units: 'ft', diagonals: 4 });
  assert.deepEqual(data.rect, { x: 200, y: 100, width: 1000, height: 800 });
  assert.deepEqual(data.walls, [[0, 0, 1, 1]]);
  assert.deepEqual(data.tokens.map((t) => t.tokenId), ['t1', 't3', 't4']);
  assert.deepEqual(data.tokens[1], { tokenId: 't3', actorId: 'a3', name: 'Ogre', x: 500, y: 200, w: 2, h: 2, disposition: -1, imgKey: 'o.webp', speed: 30, pc: false, gmName: 'Ogre', owners: [], sees: false, visionR: 0, sightAngle: 360, rotation: 0, light: null, senses: [] });
  assert.deepEqual(data.tokens[0].owners, ['111111111111111111']);
  assert.equal(data.tokens[2].name, 'Creature');
  assert.equal(data.tokens[2].gmName, 'Secret Lich');
});

test('the background key changes with the background or a tile, not with tokens', () => {
  const base = { background: 'maps/a.webp', offsetX: 0, offsetY: 0, rect: { x: 0, y: 0, width: 10, height: 10 }, tiles: [{ src: 't.webp', x: 1, y: 2, width: 3, height: 4, rotation: 0, alpha: 1, sort: 0 }] };
  const k = backgroundKey(base);
  assert.equal(backgroundKey(structuredClone(base)), k);
  assert.notEqual(backgroundKey({ ...base, background: 'maps/b.webp' }), k);
  assert.notEqual(backgroundKey({ ...base, tiles: [{ ...base.tiles[0], x: 9 }] }), k);
  assert.equal(typeof hashString('abc'), 'string');
});

const SENSE = { NONE: 0, LIMITED: 10, NORMAL: 20, PROXIMITY: 30, DISTANCE: 40 };

test('walls for the senses: [x0, y0, x1, y1, sight, light, sound] as 0 none / 1 limited / 2 blocks; open doors left out', () => {
  const walls = [
    { c: [0, 0, 100, 0], sight: SENSE.NORMAL, light: SENSE.NORMAL, sound: SENSE.NORMAL, door: DOOR.NONE, ds: DS.CLOSED },
    { c: [1, 1, 2, 2], sight: SENSE.NONE, light: SENSE.NONE, sound: SENSE.NONE, door: DOOR.NONE, ds: DS.CLOSED },
    { c: [3, 3, 4, 4], sight: SENSE.NORMAL, light: SENSE.NORMAL, sound: SENSE.NORMAL, door: DOOR.DOOR, ds: DS.OPEN },
    { c: [5, 5, 6, 6], sight: SENSE.LIMITED, light: SENSE.NONE, sound: SENSE.NORMAL, door: DOOR.NONE, ds: DS.CLOSED },
    { c: [7, 7, 8, 8], sight: SENSE.PROXIMITY, light: SENSE.DISTANCE, sound: SENSE.LIMITED, door: DOOR.SECRET, ds: DS.CLOSED },
  ];
  assert.deepEqual(senseWalls(walls, { ...consts, SENSE }), [
    [0, 0, 100, 0, 2, 2, 2],
    [5, 5, 6, 6, 1, 0, 2],
    [7, 7, 8, 8, 2, 2, 1],
  ]);
});

test('vision data: daylight, active lights, and each token\'s sight, light and senses in pixels', () => {
  const lit = (extra = {}) => ({ dim: 30, bright: 15, angle: 360, color: '#ff9900', negative: false, darkness: { min: 0, max: 1 }, ...extra });
  const base = {
    id: 's1', name: 'Night', grid: { size: 100, distance: 5, units: 'ft', diagonals: 4 }, sceneRect: { x: 0, y: 0, width: 1000, height: 800 }, walls: [], bgKey: 'k',
    tokens: [
      { id: 't1', name: 'Valeros', x: 0, y: 0, width: 1, height: 1, rotation: 90, disposition: 1, hidden: false, pc: true, sight: { enabled: true, range: 60, angle: 360 }, light: lit({ dim: 20, bright: 10 }), detection: { hearing: { enabled: true, range: Infinity }, basicSight: { enabled: true, range: 60 } } },
      { id: 't2', name: 'Ezren', x: 0, y: 0, width: 1, height: 1, rotation: 0, disposition: 1, hidden: false, pc: true, sight: { enabled: true, range: Infinity, angle: 90 }, light: lit({ dim: 0, bright: 0 }), detection: { feelTremor: { enabled: false, range: 30 } } },
      { id: 't3', name: 'Blind', x: 0, y: 0, width: 1, height: 1, disposition: 1, hidden: false, pc: true, sight: { enabled: false, range: 0 } },
    ],
    vision: { tokenVision: true, fogMode: 1, darkness: 0.8, globalLight: { enabled: true, darkness: { min: 0, max: 0.5 } } },
    lights: [
      { x: 500, y: 400, rotation: 0, hidden: false, walls: true, config: lit() },
      { x: 1, y: 1, hidden: true, walls: true, config: lit() },
      { x: 2, y: 2, hidden: false, walls: true, config: lit({ darkness: { min: 0, max: 0.5 } }) },
      { x: 3, y: 3, hidden: false, walls: false, config: lit({ negative: true }) },
    ],
  };
  const opts = { consts: { ...consts, SENSE }, modes: { HOVER: 30, ALWAYS: 50 } };
  const data = sceneData(base, opts);
  assert.deepEqual(data.vision, { enabled: true, fog: true, lit: false, darkness: 0.8 });
  // Hidden lights and lights outside their darkness range are left out; a darkness source is kept as negative.
  assert.deepEqual(data.lights, [
    { x: 500, y: 400, dim: 600, bright: 300, angle: 360, rotation: 0, color: '#ff9900', negative: false, walls: true },
    { x: 3, y: 3, dim: 600, bright: 300, angle: 360, rotation: 0, color: '#ff9900', negative: true, walls: false },
  ]);
  const [v, e, b] = data.tokens;
  assert.deepEqual([v.sees, v.visionR, v.sightAngle, v.rotation], [true, 1200, 360, 90]);
  assert.deepEqual(v.light, { dim: 400, bright: 200, angle: 360, color: '#ff9900' });
  assert.deepEqual(v.senses, [{ id: 'hearing', range: -1 }]);
  assert.deepEqual([e.visionR, e.sightAngle, e.light, e.senses], [-1, 90, null, []]);
  assert.deepEqual([b.sees, b.light, b.senses], [false, null, []]);
  // Global illumination counts only inside its darkness range.
  assert.equal(sceneData({ ...base, vision: { ...base.vision, darkness: 0.3 } }, opts).vision.lit, true);
  assert.equal(sceneData({ ...base, vision: { ...base.vision, tokenVision: false } }, opts).vision.enabled, false);
  assert.equal(sceneData({ ...base, vision: { ...base.vision, fogMode: 0 } }, opts).vision.fog, false);
});
