// The active scene for the bot's /map, as plain data (no Foundry globals: constants are passed in).

/** Walls that stop movement: [x0, y0, x1, y1]. Open doors and walls that don't block movement are left out. */
export function movementWalls(walls, { WALL, DOOR, DS }) {
  return walls.filter((w) => w.move !== WALL.NONE && !(w.door !== DOOR.NONE && w.ds === DS.OPEN)).map((w) => [...w.c]);
}

const senseLevel = (v, SENSE) => (v === SENSE.NONE ? 0 : v === SENSE.LIMITED ? 1 : 2);

/**
 * Walls for the senses: [x0, y0, x1, y1, sight, light, sound], each 0 (passes), 1 (limited: the second one blocks)
 * or 2 (blocks). Open doors are left out. Proximity and distance walls count as blocking.
 */
export function senseWalls(walls, { DOOR, DS, SENSE }) {
  return walls
    .filter((w) => !(w.door !== DOOR.NONE && w.ds === DS.OPEN))
    .map((w) => [...w.c, senseLevel(w.sight, SENSE), senseLevel(w.light, SENSE), senseLevel(w.sound, SENSE)])
    .filter((w) => w[4] || w[5] || w[6]);
}

/** Scene distance (grid units) → pixels. */
const toPx = (grid, d) => (Number(d) > 0 ? Math.round((Number(d) / grid.distance) * grid.size) : 0);
const inRange = (darkness, r) => darkness >= (r?.min ?? 0) && darkness <= (r?.max ?? 1);

/** Senses that see (handled as sight) rather than sense (shown as an outline: hearing, tremorsense…). */
const SIGHT_MODES = new Set(['basicSight', 'lightPerception', 'seeAll', 'seeInvisibility']);

/**
 * { enabled (token vision), fog (remember explored areas), lit (global illumination shining at this darkness), darkness }.
 */
function visionOf(v) {
  if (!v) return { enabled: false, fog: false, lit: true, darkness: 0 };
  const g = v.globalLight ?? {};
  const darkness = v.darkness ?? 0;
  return { enabled: !!v.tokenVision, fog: !!v.fogMode, lit: !!g.enabled && inRange(darkness, g.darkness), darkness };
}

/** A light shining now (not hidden, within its darkness range), radii in pixels. */
function lightOf(grid, config, darkness) {
  const c = config ?? {};
  if (!(Math.max(c.dim ?? 0, c.bright ?? 0) > 0) || c.angle === 0 || !inRange(darkness, c.darkness)) return null;
  return { dim: toPx(grid, Math.max(c.dim ?? 0, c.bright ?? 0)), bright: toPx(grid, c.bright ?? 0), angle: c.angle ?? 360, color: c.color || null, negative: !!c.negative };
}

function tokenLight(grid, config, darkness) {
  const l = lightOf(grid, config, darkness);
  return l && !l.negative ? { dim: l.dim, bright: l.bright, angle: l.angle, color: l.color } : null;
}

/** The name players would see: PCs always; creatures only when their name shows on hover or always. */
export function visibleName(token, { pc }, modes) {
  if (pc) return token.name;
  return token.displayName === modes.HOVER || token.displayName === modes.ALWAYS ? token.name : 'Creature';
}

/** Land speed in feet (squares for Draw Steel), or null when the system has none. */
export function actorSpeed(systemId, actor) {
  const s = actor?.system ?? {};
  const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
  if (systemId === 'pf2e' || systemId === 'sf2e') return n(s.attributes?.speed?.total ?? s.attributes?.speed?.value);
  if (systemId === 'dnd5e') return n(s.attributes?.movement?.walk);
  if (systemId === 'draw-steel') return n(s.movement?.value);
  return null;
}

/** Short stable hash (FNV-1a) of a string. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Identifies the drawn background (image, offset, map area and visible tiles): re-upload when it changes. */
export function backgroundKey({ background, offsetX, offsetY, rect, tiles }) {
  return hashString(JSON.stringify([background ?? '', offsetX ?? 0, offsetY ?? 0, rect, (tiles ?? []).map((t) => [t.src, t.x, t.y, t.width, t.height, t.rotation, t.alpha, t.sort])]));
}

/**
 * scene: { id, name, grid: {size, distance, units, diagonals}, sceneRect, walls: [{c, move, door, ds}],
 * tokens: [{ id, actorId, name, x, y, width, height, disposition, hidden, displayName, src, pc, speed, owners }], bgKey }.
 * Hidden tokens are never sent.
 */
export function sceneData(scene, { consts, modes }) {
  const vision = visionOf(scene.vision);
  return {
    sceneId: scene.id,
    name: scene.name,
    grid: { size: scene.grid.size, distance: scene.grid.distance, units: scene.grid.units, diagonals: scene.grid.diagonals },
    rect: { x: scene.sceneRect.x, y: scene.sceneRect.y, width: scene.sceneRect.width, height: scene.sceneRect.height },
    walls: movementWalls(scene.walls, consts),
    senseWalls: consts.SENSE ? senseWalls(scene.walls, consts) : [],
    vision,
    lights: (scene.lights ?? [])
      .filter((l) => !l.hidden)
      .map((l) => ({ l, light: lightOf(scene.grid, l.config, vision.darkness) }))
      .filter(({ light }) => light)
      .map(({ l, light }) => ({ x: l.x, y: l.y, dim: light.dim, bright: light.bright, angle: light.angle, rotation: l.rotation ?? 0, color: light.color, negative: light.negative, walls: l.walls !== false })),
    tokens: scene.tokens
      .filter((t) => !t.hidden)
      .map((t) => ({
        tokenId: t.id,
        actorId: t.actorId ?? null,
        name: visibleName(t, { pc: t.pc }, modes),
        x: t.x,
        y: t.y,
        w: t.width,
        h: t.height,
        disposition: t.disposition,
        imgKey: t.src ?? null,
        speed: t.speed ?? null,
        pc: !!t.pc,
        // The real name, for the GM's private menu only; owners: Discord IDs of the players who own the token.
        gmName: t.name,
        owners: (t.owners ?? []).filter((id) => /^\d{17,20}$/.test(id)),
        // Vision in pixels from the token's edge: visionR -1 = sees in the dark without limit. light: what it carries.
        sees: !!t.sight?.enabled,
        visionR: t.sight?.range === Infinity ? -1 : toPx(scene.grid, t.sight?.range),
        sightAngle: t.sight?.angle ?? 360,
        rotation: t.rotation ?? 0,
        light: tokenLight(scene.grid, t.light, vision.darkness),
        senses: Object.entries(t.detection ?? {})
          .filter(([id, m]) => m?.enabled && !SIGHT_MODES.has(id) && (m.range === Infinity || m.range > 0))
          .map(([id, m]) => ({ id, range: m.range === Infinity ? -1 : toPx(scene.grid, m.range) })),
      })),
    bgKey: scene.bgKey,
    fogKey: scene.fogKey ?? null,
  };
}
