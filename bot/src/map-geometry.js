// Battle map rules for /map: grid squares and their labels ("F7"), walls, occupied squares and the
// shortest path, counted with the scene's diagonal rule. Positions are Foundry scene pixels.

/** Foundry's CONST.GRID_DIAGONALS. */
export const DIAGONALS = { EQUIDISTANT: 0, EXACT: 1, APPROXIMATE: 2, RECTILINEAR: 3, ALTERNATING_1: 4, ALTERNATING_2: 5, ILLEGAL: 6 };

export const DIRECTIONS = { nw: [-1, -1], n: [0, -1], ne: [1, -1], w: [-1, 0], e: [1, 0], sw: [-1, 1], s: [0, 1], se: [1, 1] };
const NEIGHBORS = Object.values(DIRECTIONS);

/** 0 → A, 25 → Z, 26 → AA. */
export function colLabel(n) {
  let s = '';
  let x = n + 1;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

export const cellLabel = (col, row) => `${colLabel(col)}${row + 1}`;

/** "F7", "f 7" or "7F" → { col: 5, row: 6 }; null when it isn't a square. */
export function parseCell(text) {
  const s = String(text ?? '').toUpperCase().replace(/\s+/g, '');
  const a = s.match(/^([A-Z]{1,3})(\d{1,3})$/);
  const b = s.match(/^(\d{1,3})([A-Z]{1,3})$/);
  if (!a && !b) return null;
  const [letters, digits] = a ? [a[1], a[2]] : [b[2], b[1]];
  const row = Number(digits) - 1;
  if (row < 0) return null;
  const col = [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  return { col, row };
}

export function gridSize(map) {
  return { cols: Math.ceil(map.rect.width / map.grid.size), rows: Math.ceil(map.rect.height / map.grid.size) };
}

/** The square of a token's top-left corner, snapped to the grid. */
export function tokenCell(map, token) {
  return { col: Math.round((token.x - map.rect.x) / map.grid.size), row: Math.round((token.y - map.rect.y) / map.grid.size) };
}

/** Scene pixels of a square's top-left corner. */
export const cellToXY = (map, { col, row }) => ({ x: map.rect.x + col * map.grid.size, y: map.rect.y + row * map.grid.size });

const center = (map, col, row) => [map.rect.x + (col + 0.5) * map.grid.size, map.rect.y + (row + 0.5) * map.grid.size];
const footprint = (t) => ({ w: Math.max(1, Math.round(t.w ?? 1)), h: Math.max(1, Math.round(t.h ?? 1)) });

function orient(ax, ay, bx, by, cx, cy) {
  const v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return Math.abs(v) < 1e-9 ? 0 : Math.sign(v);
}
const onSegment = (ax, ay, bx, by, cx, cy) => Math.min(ax, bx) - 1e-9 <= cx && cx <= Math.max(ax, bx) + 1e-9 && Math.min(ay, by) - 1e-9 <= cy && cy <= Math.max(ay, by) + 1e-9;

/** Do segments p1p2 and q1q2 touch or cross? */
function segmentsMeet([x1, y1], [x2, y2], [x3, y3, x4, y4]) {
  const o1 = orient(x1, y1, x2, y2, x3, y3);
  const o2 = orient(x1, y1, x2, y2, x4, y4);
  const o3 = orient(x3, y3, x4, y4, x1, y1);
  const o4 = orient(x3, y3, x4, y4, x2, y2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(x1, y1, x2, y2, x3, y3)) return true;
  if (o2 === 0 && onSegment(x1, y1, x2, y2, x4, y4)) return true;
  if (o3 === 0 && onSegment(x3, y3, x4, y4, x1, y1)) return true;
  if (o4 === 0 && onSegment(x3, y3, x4, y4, x2, y2)) return true;
  return false;
}

/** Does moving a token's whole space by (dx, dy) from (col, row) cross a wall? */
function crossesWall(map, col, row, dx, dy, fp) {
  for (let i = 0; i < fp.w; i++) {
    for (let j = 0; j < fp.h; j++) {
      const a = center(map, col + i, row + j);
      const b = center(map, col + i + dx, row + j + dy);
      if ((map.walls ?? []).some((w) => segmentsMeet(a, b, w))) return true;
    }
  }
  return false;
}

/** Squares other creatures stand on: Map "col,row" → token. `ignore`: token ids left out (ones the mover can't see). */
function occupied(map, moverId, ignore = null) {
  const cells = new Map();
  for (const t of map.tokens ?? []) {
    if (t.tokenId === moverId || ignore?.has(t.tokenId)) continue;
    const { col, row } = tokenCell(map, t);
    const fp = footprint(t);
    for (let i = 0; i < fp.w; i++) for (let j = 0; j < fp.h; j++) cells.set(`${col + i},${row + j}`, t);
  }
  return cells;
}

/** Enemies block the way (opposite dispositions); allies and neutrals can be passed through. */
const isEnemy = (a, b) => (a.disposition ?? 0) * (b.disposition ?? 0) < 0;

function spaceCheck(map, mover, col, row, cells, { ending }) {
  const { cols, rows } = gridSize(map);
  const fp = footprint(mover);
  if (col < 0 || row < 0 || col + fp.w > cols || row + fp.h > rows) return 'outside';
  for (let i = 0; i < fp.w; i++) {
    for (let j = 0; j < fp.h; j++) {
      const other = cells.get(`${col + i},${row + j}`);
      if (other && (ending || isEnemy(mover, other))) return 'occupied';
    }
  }
  return null;
}

/** Cost in squares of one step, given how many diagonals came before (for the alternating rules). */
function stepCost(diagonals, isDiagonal, diagonalsSoFar) {
  if (!isDiagonal) return 1;
  switch (diagonals) {
    case DIAGONALS.EQUIDISTANT:
      return 1;
    case DIAGONALS.RECTILINEAR:
      return 2;
    case DIAGONALS.EXACT:
    case DIAGONALS.APPROXIMATE:
      return 1.5;
    case DIAGONALS.ALTERNATING_2:
      return diagonalsSoFar % 2 === 0 ? 2 : 1;
    case DIAGONALS.ILLEGAL:
      return Infinity;
    default:
      return diagonalsSoFar % 2 === 0 ? 1 : 2; // ALTERNATING_1: 5, 10, 5… (PF2e)
  }
}

const feetOf = (map, squares) => Math.round(squares * (map.grid.distance || 5));

/** Small binary heap keyed by cost. */
class Heap {
  #a = [];
  get size() {
    return this.#a.length;
  }
  push(item) {
    const a = this.#a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].cost <= a[i].cost) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.#a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].cost < a[m].cost) m = l;
        if (r < a.length && a[r].cost < a[m].cost) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * The shortest legal path for a token to a square (its top-left corner lands there).
 * Returns { from, to, path: [{col,row}…], squares, feet } or { error: 'no-token' | 'outside' | 'occupied' | 'unreachable' }.
 */
export function findPath(map, tokenId, target, { ignore = null } = {}) {
  const mover = (map.tokens ?? []).find((t) => t.tokenId === tokenId);
  if (!mover) return { error: 'no-token' };
  const from = tokenCell(map, mover);
  const cells = occupied(map, tokenId, ignore);
  const endProblem = spaceCheck(map, mover, target.col, target.row, cells, { ending: true });
  if (endProblem) return { error: endProblem };
  if (from.col === target.col && from.row === target.row) return { from, to: target, path: [from], squares: 0, feet: 0 };
  const fp = footprint(mover);
  const diag = map.grid.diagonals ?? DIAGONALS.ALTERNATING_1;
  const parityMatters = diag === DIAGONALS.ALTERNATING_1 || diag === DIAGONALS.ALTERNATING_2;
  const key = (c, r, p) => `${c},${r},${parityMatters ? p : 0}`;
  const best = new Map([[key(from.col, from.row, 0), 0]]);
  const prev = new Map();
  const heap = new Heap();
  heap.push({ cost: 0, col: from.col, row: from.row, parity: 0 });
  while (heap.size) {
    const cur = heap.pop();
    const k = key(cur.col, cur.row, cur.parity);
    if (cur.cost > (best.get(k) ?? Infinity)) continue;
    if (cur.col === target.col && cur.row === target.row) {
      const path = [];
      for (let at = k; at; at = prev.get(at)) {
        const [c, r] = at.split(',').map(Number);
        path.unshift({ col: c, row: r });
      }
      return { from, to: target, path, squares: cur.cost, feet: feetOf(map, cur.cost) };
    }
    for (const [dx, dy] of NEIGHBORS) {
      const isDiagonal = dx !== 0 && dy !== 0;
      const cost = stepCost(diag, isDiagonal, cur.parity);
      if (!Number.isFinite(cost)) continue;
      const nc = cur.col + dx;
      const nr = cur.row + dy;
      const atTarget = nc === target.col && nr === target.row;
      if (spaceCheck(map, mover, nc, nr, cells, { ending: atTarget })) continue;
      if (crossesWall(map, cur.col, cur.row, dx, dy, fp)) continue;
      const parity = isDiagonal ? (cur.parity + 1) % 2 : cur.parity;
      const nk = key(nc, nr, parity);
      const total = cur.cost + cost;
      if (total < (best.get(nk) ?? Infinity)) {
        best.set(nk, total);
        prev.set(nk, k);
        heap.push({ cost: total, col: nc, row: nr, parity });
      }
    }
  }
  return { error: 'unreachable' };
}

/**
 * One square in a direction (n, ne, e…): no detours. `diagonalsSoFar` counts the diagonals already
 * moved this streak, for the alternating rules. Returns { from, to, squares, feet } or { error }.
 */
export function stepMove(map, tokenId, dir, diagonalsSoFar = 0, { ignore = null } = {}) {
  const mover = (map.tokens ?? []).find((t) => t.tokenId === tokenId);
  if (!mover) return { error: 'no-token' };
  const [dx, dy] = DIRECTIONS[dir] ?? [0, 0];
  if (!dx && !dy) return { error: 'bad-direction' };
  const from = tokenCell(map, mover);
  const to = { col: from.col + dx, row: from.row + dy };
  const problem = spaceCheck(map, mover, to.col, to.row, occupied(map, tokenId, ignore), { ending: true });
  if (problem) return { error: problem };
  if (crossesWall(map, from.col, from.row, dx, dy, footprint(mover))) return { error: 'wall' };
  // Someone the mover couldn't see is there.
  if (ignore?.size && spaceCheck(map, mover, to.col, to.row, occupied(map, tokenId), { ending: true })) return { error: 'bumped' };
  const squares = stepCost(map.grid.diagonals ?? DIAGONALS.ALTERNATING_1, dx !== 0 && dy !== 0, diagonalsSoFar);
  if (!Number.isFinite(squares)) return { error: 'no-diagonals' };
  return { from, to, path: [from, to], squares, feet: feetOf(map, squares) };
}

/** How many diagonal steps a path takes (to continue the alternating count). */
export const diagonalsIn = (path) => path.slice(1).filter((c, n) => c.col !== path[n].col && c.row !== path[n].row).length;

/** Squares and feet a path costs, diagonals counted from the start of the path. */
function pathCost(map, path) {
  const diag = map.grid.diagonals ?? DIAGONALS.ALTERNATING_1;
  let squares = 0;
  let parity = 0;
  for (let n = 1; n < path.length; n++) {
    const isDiagonal = path[n].col !== path[n - 1].col && path[n].row !== path[n - 1].row;
    squares += stepCost(diag, isDiagonal, parity);
    if (isDiagonal) parity = (parity + 1) % 2;
  }
  return { squares, feet: feetOf(map, squares) };
}

/**
 * Walk a path planned without some creatures (ones the mover can't see) and stop where it runs into one:
 * the last square before it where the mover may stand. Returns { from, to, path, squares, feet, bumped }.
 */
export function bumpInto(map, tokenId, path) {
  const mover = (map.tokens ?? []).find((t) => t.tokenId === tokenId);
  const cells = occupied(map, tokenId);
  let end = path.length - 1;
  for (let n = 1; n < path.length; n++) {
    if (!spaceCheck(map, mover, path[n].col, path[n].row, cells, { ending: n === path.length - 1 })) continue;
    end = n - 1;
    while (end > 0 && spaceCheck(map, mover, path[end].col, path[end].row, cells, { ending: true })) end--;
    break;
  }
  const kept = path.slice(0, end + 1);
  return { from: kept[0], to: kept.at(-1), path: kept, ...pathCost(map, kept), bumped: end < path.length - 1 };
}
