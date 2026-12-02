// What the party can see on a /map scene, worked out the way Foundry does, by the bot, so it stays right after
// moves made in Discord. The party's eyes are tokens a player owns (or PCs) with sight on. A point is seen when it is
// inside a viewer's line-of-sight polygon (sight walls), within its vision cone, and either within its vision range
// (darkvision, measured from the token's edge) or lit: global illumination, or inside a light's polygon (light walls).
// Darkness sources put light out. Hearing and other senses detect unseen creatures without showing them.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { completeImage } from './image-check.js';

const EPS = 1e-4;
const SIGHT = 4;
const LIGHT = 5;
const SOUND = 6;

/** Walls for one sense: [x0, y0, x1, y1, level] with level 1 (limited) or 2 (blocks). */
const wallsFor = (map, sense) => (map.senseWalls ?? []).filter((w) => w[sense] > 0).map((w) => [w[0], w[1], w[2], w[3], w[sense]]);

/** Ray from (ox, oy) along (dx, dy): distance to where it stops (a blocking wall, or the second limited one). */
function castRay(ox, oy, dx, dy, walls, maxT) {
  let stop = maxT;
  let lim1 = Infinity;
  let lim2 = Infinity;
  for (const [x1, y1, x2, y2, level] of walls) {
    const ex = x2 - x1;
    const ey = y2 - y1;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-12) continue;
    const t = ((x1 - ox) * ey - (y1 - oy) * ex) / denom;
    if (t <= 1e-9 || t >= stop) continue;
    const u = ((x1 - ox) * dy - (y1 - oy) * dx) / denom;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    if (level >= 2) stop = t;
    else if (t < lim1) {
      lim2 = lim1;
      lim1 = t;
    } else if (t < lim2) lim2 = t;
  }
  return Math.min(stop, lim2);
}

/**
 * The area seen (or lit) from a point: a polygon [[x, y]…] in angle order, bounded by walls, the map area and
 * `radius`. `stepDeg` adds rays around the circle so a limited radius stays round.
 */
export function visibilityPolygon(ox, oy, walls, radius, rect, stepDeg = 4) {
  const far = Number.isFinite(radius) ? radius : 4 * (rect.width + rect.height);
  const near = walls.filter((w) => !Number.isFinite(radius) || (Math.max(w[0], w[2]) >= ox - radius && Math.min(w[0], w[2]) <= ox + radius && Math.max(w[1], w[3]) >= oy - radius && Math.min(w[1], w[3]) <= oy + radius));
  const { x, y, width, height } = rect;
  const all = [...near, [x, y, x + width, y, 2], [x + width, y, x + width, y + height, 2], [x + width, y + height, x, y + height, 2], [x, y + height, x, y, 2]];
  const angles = [];
  for (const w of all) {
    for (const [px, py] of [[w[0], w[1]], [w[2], w[3]]]) {
      if (Number.isFinite(radius) && Math.hypot(px - ox, py - oy) > radius) continue;
      const a = Math.atan2(py - oy, px - ox);
      angles.push(a - EPS, a, a + EPS);
    }
  }
  for (let d = -180; d < 180; d += stepDeg) angles.push((d * Math.PI) / 180);
  angles.sort((a, b) => a - b);
  const poly = [];
  for (const a of angles) {
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const t = castRay(ox, oy, dx, dy, all, far);
    poly.push([ox + dx * t, oy + dy * t]);
  }
  return poly;
}

function inPolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Is the point within a cone (degrees, Foundry's rotation: 0 faces down) from (ox, oy)? */
function inCone(ox, oy, angle, rotation, x, y) {
  if (!(angle < 360)) return true;
  const centre = ((rotation + 90) * Math.PI) / 180;
  let diff = Math.atan2(y - oy, x - ox) - centre;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  return Math.abs(diff) <= ((angle / 2) * Math.PI) / 180 + 1e-9;
}

/** Line of sight for senses between two points: a blocking wall stops it, so does a second limited one. */
function clear(walls, ax, ay, bx, by) {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-9) return true;
  return castRay(ax, ay, (bx - ax) / len, (by - ay) / len, walls, len) >= len - 1e-6;
}

const isParty = (t) => t.owners?.length > 0 || !!t.pc;
const sizeOf = (t) => ({ w: Math.max(0.5, t.w ?? 1), h: Math.max(0.5, t.h ?? 1) });

/** A token's centre and external radius (half its larger side), in scene pixels. */
function body(map, t) {
  const { w, h } = sizeOf(t);
  const s = map.grid.size;
  return { x: t.x + (w * s) / 2, y: t.y + (h * s) / 2, ext: (Math.max(w, h) * s) / 2, hw: (w * s) / 2, hh: (h * s) / 2 };
}

/**
 * { all: true, … } when the scene has no token vision. Otherwise { all: false, viewers, lights, darkness,
 * pointVisible(x, y), pointLit(x, y), tokenSeen(id), detected(id) }, with polygons for drawing.
 * `only`: a Set of token ids, one player's tokens: only they are the eyes, and other party tokens must be seen too.
 */
export function partyVision(map, { only = null } = {}) {
  if (!map.vision?.enabled) return { all: true, pointVisible: () => true, tokenSeen: () => true, detected: () => false };
  const rect = map.rect;
  const sightWalls = wallsFor(map, SIGHT);
  const lightWalls = wallsFor(map, LIGHT);
  const soundWalls = wallsFor(map, SOUND);
  const globalLit = !!map.vision.lit;

  // Light and darkness sources: lamps and what tokens carry.
  // Scenes stored by older versions have lights in another shape: anything without a position and radius is skipped.
  const fine = (...v) => v.every(Number.isFinite);
  const sources = [];
  for (const l of map.lights ?? []) {
    if (!fine(l?.x, l?.y, l?.dim) || !(l.dim > 0)) continue;
    sources.push({ x: l.x, y: l.y, dim: l.dim, bright: l.bright ?? 0, angle: l.angle ?? 360, rotation: l.rotation ?? 0, color: l.color ?? null, negative: !!l.negative, poly: l.walls === false ? null : visibilityPolygon(l.x, l.y, lightWalls, l.dim, rect) });
  }
  for (const t of map.tokens ?? []) {
    if (!fine(t.light?.dim) || !(t.light.dim > 0)) continue;
    const b = body(map, t);
    const dim = t.light.dim + b.ext;
    sources.push({ x: b.x, y: b.y, dim, bright: t.light.bright ? t.light.bright + b.ext : 0, angle: t.light.angle ?? 360, rotation: t.rotation ?? 0, color: t.light.color ?? null, negative: false, poly: visibilityPolygon(b.x, b.y, lightWalls, dim, rect) });
  }
  const lights = sources.filter((s) => !s.negative);
  const darkness = sources.filter((s) => s.negative);
  const inSource = (s, x, y) => Math.hypot(x - s.x, y - s.y) <= s.dim && inCone(s.x, s.y, s.angle, s.rotation, x, y) && (!s.poly || inPolygon(s.poly, x, y));
  const pointLit = (x, y) => !darkness.some((s) => inSource(s, x, y)) && (globalLit || lights.some((s) => inSource(s, x, y)));

  const viewers = (map.tokens ?? [])
    .filter((t) => (only ? only.has(t.tokenId) : isParty(t)) && t.sees)
    .map((t) => {
      const b = body(map, t);
      const range = t.visionR === -1 ? Infinity : (t.visionR ?? 0) > 0 ? t.visionR + b.ext : b.ext;
      return { tokenId: t.tokenId, x: b.x, y: b.y, ext: b.ext, range, angle: t.sightAngle ?? 360, rotation: t.rotation ?? 0, senses: t.senses ?? [], los: visibilityPolygon(b.x, b.y, sightWalls, Infinity, rect) };
    });

  const pointVisible = (x, y) =>
    viewers.some((v) => inPolygon(v.los, x, y) && inCone(v.x, v.y, v.angle, v.rotation, x, y) && (Math.hypot(x - v.x, y - v.y) <= v.range || pointLit(x, y)));

  const seen = new Set();
  const heard = new Set();
  for (const t of map.tokens ?? []) {
    if (only ? only.has(t.tokenId) : isParty(t)) {
      seen.add(t.tokenId);
      continue;
    }
    const b = body(map, t);
    // The centre and points toward the corners, as Foundry tests a token with some tolerance.
    const points = [[b.x, b.y], ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [b.x + sx * b.hw * 0.6, b.y + sy * b.hh * 0.6])];
    if (points.some(([x, y]) => pointVisible(x, y))) {
      seen.add(t.tokenId);
      continue;
    }
    const sensed = viewers.some((v) =>
      v.senses.some((s) => {
        const reach = s.range === -1 ? Infinity : s.range + v.ext + b.ext;
        if (Math.hypot(b.x - v.x, b.y - v.y) > reach) return false;
        return s.id !== 'hearing' || clear(soundWalls, v.x, v.y, b.x, b.y);
      }),
    );
    if (sensed) heard.add(t.tokenId);
  }

  return { all: false, rect, globalLit, darknessLevel: map.vision.darkness ?? 0, viewers, lights, darkness, pointVisible, pointLit, tokenSeen: (id) => seen.has(id), detected: (id) => heard.has(id) };
}

function tracePolygon(ctx, poly) {
  ctx.beginPath();
  poly.forEach(([x, y], n) => (n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function traceCone(ctx, x, y, radius, angle, rotation) {
  ctx.beginPath();
  if (!(angle < 360)) {
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    return;
  }
  const c = ((rotation + 90) * Math.PI) / 180;
  const half = ((angle / 2) * Math.PI) / 180;
  ctx.moveTo(x, y);
  ctx.arc(x, y, radius, c - half, c + half);
  ctx.closePath();
}

/** Fill a light's area (its polygon, radius and cone). */
function fillSource(ctx, s, style) {
  ctx.save();
  if (s.poly) {
    tracePolygon(ctx, s.poly);
    ctx.clip();
  }
  traceCone(ctx, s.x, s.y, s.dim, s.angle, s.rotation);
  ctx.fillStyle = style;
  ctx.fill();
  ctx.restore();
}

/**
 * Draw what the party sees as opaque white on a transparent canvas of `width × height`, where scene point (x, y) lands
 * at ((x - ox) * k, (y - oy) * k).
 */
export function drawVisible(vis, { width, height, k, ox, oy }) {
  const big = Math.max(vis.rect.width, vis.rect.height) * 4;
  // Lit areas (the same for every viewer).
  const lit = createCanvas(width, height);
  const lc = lit.getContext('2d');
  lc.setTransform(k, 0, 0, k, -ox * k, -oy * k);
  if (vis.globalLit) {
    lc.fillStyle = '#fff';
    lc.fillRect(vis.rect.x - big, vis.rect.y - big, vis.rect.width + 2 * big, vis.rect.height + 2 * big);
  } else for (const s of vis.lights) fillSource(lc, s, '#fff');
  lc.globalCompositeOperation = 'destination-out';
  for (const s of vis.darkness) fillSource(lc, s, '#fff');

  const out = createCanvas(width, height);
  const oc = out.getContext('2d');
  oc.setTransform(k, 0, 0, k, -ox * k, -oy * k);
  for (const v of vis.viewers) {
    const each = createCanvas(width, height);
    const ec = each.getContext('2d');
    ec.drawImage(lit, 0, 0);
    ec.setTransform(k, 0, 0, k, -ox * k, -oy * k);
    ec.fillStyle = '#fff';
    traceCone(ec, v.x, v.y, Number.isFinite(v.range) ? v.range : big, 360, 0);
    ec.fill();
    oc.save();
    tracePolygon(oc, v.los);
    oc.clip();
    traceCone(oc, v.x, v.y, big, v.angle, v.rotation);
    oc.clip();
    oc.setTransform(1, 0, 0, 1, 0, 0);
    oc.drawImage(each, 0, 0);
    oc.restore();
  }
  return out;
}

const EXPLORED_MAX = 1024;

/** Explored-area image size for a scene: its map area scaled to at most 1024 px. */
export function exploredSize(map) {
  const s = Math.min(1, EXPLORED_MAX / Math.max(map.rect.width, map.rect.height));
  return { width: Math.max(1, Math.round(map.rect.width * s)), height: Math.max(1, Math.round(map.rect.height * s)), s };
}

async function imageOf(buf) {
  if (!completeImage(buf)) return null;
  try {
    return await loadImage(buf);
  } catch {
    return null;
  }
}

/** Union two explored images (white = explored) at the scene's explored size. Either may be null. Resolves to a PNG. */
export async function unionExplored(map, a, b) {
  const { width, height } = exploredSize(map);
  const c = createCanvas(width, height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'lighten';
  for (const buf of [a, b]) {
    const img = await imageOf(buf);
    if (img) ctx.drawImage(img, 0, 0, width, height);
  }
  return c.encode('png');
}

/** Add what the party sees now to the explored image (null: nothing explored yet). Resolves to a PNG. */
export async function mergeExplored(map, vis, explored) {
  const { width, height, s } = exploredSize(map);
  const seen = drawVisible(vis, { width, height, k: s, ox: map.rect.x, oy: map.rect.y });
  const c = createCanvas(width, height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  const old = await imageOf(explored);
  if (old) ctx.drawImage(old, 0, 0, width, height);
  ctx.drawImage(seen, 0, 0);
  return c.encode('png');
}

/** The explored image as an alpha mask (opaque where explored), or null. */
export async function exploredMask(buf) {
  const img = await imageOf(buf);
  if (!img) return null;
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, img.width, img.height);
  for (let i = 0; i < data.data.length; i += 4) {
    data.data[i + 3] = data.data[i];
    data.data[i] = data.data[i + 1] = data.data[i + 2] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return c;
}
