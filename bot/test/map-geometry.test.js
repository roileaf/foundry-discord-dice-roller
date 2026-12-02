import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colLabel, cellLabel, parseCell, tokenCell, findPath, stepMove, DIAGONALS, gridSize, bumpInto } from '../src/map-geometry.js';

// 10 x 8 squares of 100 px, the map starting at (200, 100) (Foundry adds padding around it).
const base = (extra = {}) => ({
  grid: { size: 100, distance: 5, units: 'ft', diagonals: DIAGONALS.ALTERNATING_1 },
  rect: { x: 200, y: 100, width: 1000, height: 800 },
  walls: [],
  tokens: [],
  ...extra,
});
const tok = (tokenId, col, row, extra = {}) => ({ tokenId, name: tokenId, x: 200 + col * 100, y: 100 + row * 100, w: 1, h: 1, disposition: 1, ...extra });

test('labels: columns are letters (A…Z, AA…), rows are numbers from 1', () => {
  assert.equal(colLabel(0), 'A');
  assert.equal(colLabel(25), 'Z');
  assert.equal(colLabel(26), 'AA');
  assert.equal(cellLabel(5, 6), 'F7');
  assert.deepEqual(parseCell('F7'), { col: 5, row: 6 });
  assert.deepEqual(parseCell(' f 7 '), { col: 5, row: 6 });
  assert.deepEqual(parseCell('7F'), { col: 5, row: 6 });
  assert.deepEqual(parseCell('AA12'), { col: 26, row: 11 });
  assert.equal(parseCell('hello'), null);
  assert.equal(parseCell('F0'), null);
});

test('grid size and a token\'s square, snapped to the grid', () => {
  const map = base();
  assert.deepEqual(gridSize(map), { cols: 10, rows: 8 });
  assert.deepEqual(tokenCell(map, { x: 510, y: 290 }), { col: 3, row: 2 });
});

test('PF2e diagonals alternate 5 and 10 feet; a straight line costs 5 per square', () => {
  const map = base({ tokens: [tok('pc', 0, 0)] });
  assert.equal(findPath(map, 'pc', { col: 3, row: 0 }).feet, 15);
  assert.equal(findPath(map, 'pc', { col: 1, row: 1 }).feet, 5);
  assert.equal(findPath(map, 'pc', { col: 2, row: 2 }).feet, 15);
  assert.equal(findPath(map, 'pc', { col: 3, row: 3 }).feet, 20);
});

test('equidistant diagonals (5e default) cost 5 each', () => {
  const map = base({ grid: { ...base().grid, diagonals: DIAGONALS.EQUIDISTANT }, tokens: [tok('pc', 0, 0)] });
  assert.equal(findPath(map, 'pc', { col: 3, row: 3 }).feet, 15);
});

test('a wall makes the path go around it; a sealed room is unreachable', () => {
  // Vertical wall between columns 1 and 2, from the top down to row 5 (y 100…700).
  const map = base({ tokens: [tok('pc', 0, 0)], walls: [[400, 100, 400, 700]] });
  const res = findPath(map, 'pc', { col: 3, row: 0 });
  assert.ok(res.feet > 15, `went around: ${res.feet}`);
  assert.ok(res.path.some((c) => c.row >= 6), 'passes below the wall');
  const sealed = base({ tokens: [tok('pc', 0, 0)], walls: [[400, 100, 400, 900]] });
  assert.equal(findPath(sealed, 'pc', { col: 3, row: 0 }).error, 'unreachable');
});

test('a step into a wall is refused; a step along it is fine', () => {
  const map = base({ tokens: [tok('pc', 1, 1)], walls: [[400, 100, 400, 900]] });
  assert.equal(stepMove(map, 'pc', 'e').error, 'wall');
  const ok = stepMove(map, 'pc', 's');
  assert.deepEqual(ok.to, { col: 1, row: 2 });
  assert.equal(ok.feet, 5);
  assert.equal(stepMove(map, 'pc', 'ne').error, 'wall', 'diagonal through the wall');
});

test('cannot end on a creature; can pass allies but not enemies', () => {
  const map = base({ tokens: [tok('pc', 0, 1), tok('ally', 1, 1), tok('orc', 1, 0, { disposition: -1 }), tok('orc2', 1, 2, { disposition: -1 })] });
  assert.equal(findPath(map, 'pc', { col: 1, row: 1 }).error, 'occupied');
  const through = findPath(map, 'pc', { col: 2, row: 1 });
  assert.equal(through.feet, 10, 'straight through the ally');
  const blocked = base({ tokens: [tok('pc', 0, 1), tok('orc', 1, 1, { disposition: -1 }), tok('orc2', 1, 0, { disposition: -1 }), tok('orc3', 1, 2, { disposition: -1 })] });
  assert.ok(findPath(blocked, 'pc', { col: 2, row: 1 }).feet > 10, 'around the enemies');
  assert.equal(stepMove(map, 'pc', 'e').error, 'occupied');
});

test('off the map is refused; a large creature needs room for its whole space', () => {
  const map = base({ tokens: [tok('pc', 0, 0)] });
  assert.equal(findPath(map, 'pc', { col: 10, row: 0 }).error, 'outside');
  assert.equal(stepMove(map, 'pc', 'n').error, 'outside');
  const big = base({ tokens: [tok('ogre', 0, 0, { w: 2, h: 2 })] });
  assert.equal(findPath(big, 'ogre', { col: 9, row: 0 }).error, 'outside', 'its space would hang off the edge');
  assert.equal(findPath(big, 'ogre', { col: 8, row: 6 }).feet > 0, true);
});

test('unknown token', () => {
  assert.equal(findPath(base(), 'nope', { col: 1, row: 1 }).error, 'no-token');
});

test('creatures the mover can\'t see don\'t steer the path; the move stops where it bumps into them', () => {
  // A corridor along row 1, closed above and below; an unseen orc stands in it at E2.
  const walls = [[200, 200, 1200, 200], [200, 300, 1200, 300]];
  const map = base({ walls, tokens: [tok('pc', 0, 1), tok('orc', 4, 1, { disposition: -1 })] });
  assert.equal(findPath(map, 'pc', { col: 8, row: 1 }).error, 'unreachable', 'knowing about the orc, there is no way');
  const unseen = new Set(['orc']);
  const res = findPath(map, 'pc', { col: 8, row: 1 }, { ignore: unseen });
  assert.equal(res.to.col, 8, 'planned as if the corridor were empty');
  const bumped = bumpInto(map, 'pc', res.path);
  assert.deepEqual(bumped.to, { col: 3, row: 1 });
  assert.equal(bumped.feet, 15);
  assert.equal(bumped.bumped, true);
  // Nothing in the way: unchanged.
  const clear = bumpInto(map, 'pc', res.path.slice(0, 3));
  assert.equal(clear.bumped, false);
  assert.equal(clear.feet, 10);
  // One step into an unseen creature: "bumped", not "occupied".
  assert.equal(stepMove(base({ tokens: [tok('pc', 3, 1), tok('orc', 4, 1, { disposition: -1 })] }), 'pc', 'e', 0, { ignore: unseen }).error, 'bumped');
  assert.equal(stepMove(base({ tokens: [tok('pc', 3, 1), tok('orc', 4, 1, { disposition: -1 })] }), 'pc', 'e').error, 'occupied');
});
