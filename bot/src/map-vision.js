// What the party can see on a /map scene, worked out by the bot so it stays right after moves made in Discord.
// The party's eyes are tokens a player owns (or PCs) with sight on. A square is seen when its centre is in line of
// sight of one of them and lit: daylight, the token's own vision range (darkvision), a lamp or a carried light.
import { gridSize, tokenCell } from './map-geometry.js';

/** Do segments (ax,ay)-(bx,by) and (cx,cy)-(dx,dy) touch or cross? */
function meets(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = (px, py, qx, qy, rx, ry) => {
    const v = (qx - px) * (ry - py) - (qy - py) * (rx - px);
    return Math.abs(v) < 1e-9 ? 0 : v > 0 ? 1 : -1;
  };
  const on = (px, py, qx, qy, rx, ry) => Math.min(px, qx) - 1e-9 <= rx && rx <= Math.max(px, qx) + 1e-9 && Math.min(py, qy) - 1e-9 <= ry && ry <= Math.max(py, qy) + 1e-9;
  const o1 = o(ax, ay, bx, by, cx, cy);
  const o2 = o(ax, ay, bx, by, dx, dy);
  const o3 = o(cx, cy, dx, dy, ax, ay);
  const o4 = o(cx, cy, dx, dy, bx, by);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && on(ax, ay, bx, by, cx, cy)) || (o2 === 0 && on(ax, ay, bx, by, dx, dy)) || (o3 === 0 && on(cx, cy, dx, dy, ax, ay)) || (o4 === 0 && on(cx, cy, dx, dy, bx, by));
}

/** Line of sight between two points: a normal wall blocks, limited walls block from the second one. */
function clear(walls, ax, ay, bx, by) {
  const minX = Math.min(ax, bx);
  const maxX = Math.max(ax, bx);
  const minY = Math.min(ay, by);
  const maxY = Math.max(ay, by);
  let limited = 0;
  for (const w of walls) {
    if (Math.max(w[0], w[2]) < minX || Math.min(w[0], w[2]) > maxX || Math.max(w[1], w[3]) < minY || Math.min(w[1], w[3]) > maxY) continue;
    if (!meets(ax, ay, bx, by, w[0], w[1], w[2], w[3])) continue;
    if (!w[4]) return false;
    if (++limited >= 2) return false;
  }
  return true;
}

const isParty = (t) => (t.owners?.length > 0 || t.pc) && t.sees;
const footprint = (t) => ({ w: Math.max(1, Math.round(t.w ?? 1)), h: Math.max(1, Math.round(t.h ?? 1)) });

function tokenCells(map, t, cols, rows) {
  const { col, row } = tokenCell(map, t);
  const fp = footprint(t);
  const out = [];
  for (let i = 0; i < fp.w; i++) for (let j = 0; j < fp.h; j++) if (col + i >= 0 && row + j >= 0 && col + i < cols && row + j < rows) out.push((row + j) * cols + col + i);
  return out;
}

/**
 * { all: true } when the scene has no token vision; otherwise { all: false, cols, rows, visible: Uint8Array (1 per
 * square), tokenSeen(tokenId) }. Party tokens are always seen.
 */
export function partyVision(map) {
  const { cols, rows } = gridSize(map);
  if (!map.vision?.enabled) return { all: true, cols, rows, visible: null, tokenSeen: () => true };
  const size = map.grid.size;
  const walls = map.sightWalls ?? [];
  const visible = new Uint8Array(cols * rows);
  const cx = (col) => map.rect.x + (col + 0.5) * size;
  const cy = (row) => map.rect.y + (row + 0.5) * size;
  const centre = (t) => {
    const fp = footprint(t);
    return [t.x + (fp.w * size) / 2, t.y + (fp.h * size) / 2, (Math.max(fp.w, fp.h) * size) / 2];
  };

  // Squares lit by lamps and carried lights (the same for every viewer).
  const lit = map.vision.lit ? null : new Uint8Array(cols * rows);
  if (lit) {
    const sources = [...(map.lights ?? []).map((l) => ({ x: l.x, y: l.y, r: l.r, walls: l.walls !== false }))];
    for (const t of map.tokens ?? []) {
      if (!t.lightR) continue;
      const [x, y, rad] = centre(t);
      sources.push({ x, y, r: t.lightR + rad, walls: true });
    }
    for (const s of sources) {
      const c0 = Math.max(0, Math.floor((s.x - s.r - map.rect.x) / size));
      const c1 = Math.min(cols - 1, Math.floor((s.x + s.r - map.rect.x) / size));
      const r0 = Math.max(0, Math.floor((s.y - s.r - map.rect.y) / size));
      const r1 = Math.min(rows - 1, Math.floor((s.y + s.r - map.rect.y) / size));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          if (lit[i] || Math.hypot(cx(c) - s.x, cy(r) - s.y) > s.r) continue;
          if (!s.walls || clear(walls, s.x, s.y, cx(c), cy(r))) lit[i] = 1;
        }
      }
    }
  }

  const party = (map.tokens ?? []).filter(isParty);
  for (const t of party) {
    for (const i of tokenCells(map, t, cols, rows)) visible[i] = 1;
    const [ex, ey, rad] = centre(t);
    const reach = t.visionR === -1 ? Infinity : (t.visionR ?? 0) > 0 ? t.visionR + rad : 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (visible[i]) continue;
        const x = cx(c);
        const y = cy(r);
        if (lit && !lit[i] && Math.hypot(x - ex, y - ey) > reach) continue;
        if (clear(walls, ex, ey, x, y)) visible[i] = 1;
      }
    }
  }

  const seenIds = new Set();
  for (const t of map.tokens ?? []) if (isParty(t) || t.owners?.length || t.pc || tokenCells(map, t, cols, rows).some((i) => visible[i])) seenIds.add(t.tokenId);
  return { all: false, cols, rows, visible, tokenSeen: (id) => seenIds.has(id) };
}

/** Add what the party sees now to the remembered squares: { cols, rows, bits (base64 bitset) }. */
export function mergeExplored(explored, vision) {
  if (vision.all) return explored ?? null;
  const n = vision.cols * vision.rows;
  const same = explored && explored.cols === vision.cols && explored.rows === vision.rows;
  const bits = same ? Buffer.from(explored.bits, 'base64') : Buffer.alloc(Math.ceil(n / 8));
  for (let i = 0; i < n; i++) if (vision.visible[i]) bits[i >> 3] |= 1 << (i & 7);
  return { cols: vision.cols, rows: vision.rows, bits: bits.toString('base64') };
}

/** Explored bitset → Uint8Array (1 per square), or null. */
export function exploredCells(explored, cols, rows) {
  if (!explored || explored.cols !== cols || explored.rows !== rows) return null;
  const bits = Buffer.from(explored.bits, 'base64');
  const out = new Uint8Array(cols * rows);
  for (let i = 0; i < out.length; i++) out[i] = (bits[i >> 3] >> (i & 7)) & 1;
  return out;
}
