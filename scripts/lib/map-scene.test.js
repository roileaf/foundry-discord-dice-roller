import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneData, movementWalls, visibleName, backgroundKey, hashString, actorSpeed } from './map-scene.js';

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
  assert.deepEqual(data.tokens[1], { tokenId: 't3', actorId: 'a3', name: 'Ogre', x: 500, y: 200, w: 2, h: 2, disposition: -1, imgKey: 'o.webp', speed: 30, pc: false, gmName: 'Ogre', owners: [] });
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
