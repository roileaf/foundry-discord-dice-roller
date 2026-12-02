// The active scene for the bot's /map, as plain data (no Foundry globals: constants are passed in).

/** Walls that stop movement: [x0, y0, x1, y1]. Open doors and walls that don't block movement are left out. */
export function movementWalls(walls, { WALL, DOOR, DS }) {
  return walls.filter((w) => w.move !== WALL.NONE && !(w.door !== DOOR.NONE && w.ds === DS.OPEN)).map((w) => [...w.c]);
}

/** Walls that stop sight: [x0, y0, x1, y1, limited (1: seen through once)]. Open doors and see-through walls are left out. */
export function sightWalls(walls, { DOOR, DS, SENSE }) {
  return walls
    .filter((w) => w.sight !== SENSE.NONE && !(w.door !== DOOR.NONE && w.ds === DS.OPEN))
    .map((w) => [...w.c, w.sight === SENSE.LIMITED ? 1 : 0]);
}

/** Scene distance (grid units) → pixels. */
const toPx = (grid, d) => (Number(d) > 0 ? Math.round((Number(d) / grid.distance) * grid.size) : 0);

/**
 * What Foundry's vision needs: { enabled (token vision), fog (remember explored areas), lit (daylight: global
 * illumination on, darkness within its range) }.
 */
function visionOf(v) {
  if (!v) return { enabled: false, fog: false, lit: true };
  const g = v.globalLight ?? {};
  const lit = !!g.enabled && (v.darkness ?? 0) <= (g.darkness?.max ?? 1);
  return { enabled: !!v.tokenVision, fog: !!v.fogMode, lit };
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
  return {
    sceneId: scene.id,
    name: scene.name,
    grid: { size: scene.grid.size, distance: scene.grid.distance, units: scene.grid.units, diagonals: scene.grid.diagonals },
    rect: { x: scene.sceneRect.x, y: scene.sceneRect.y, width: scene.sceneRect.width, height: scene.sceneRect.height },
    walls: movementWalls(scene.walls, consts),
    sightWalls: consts.SENSE ? sightWalls(scene.walls, consts) : [],
    vision: visionOf(scene.vision),
    lights: (scene.lights ?? [])
      .filter((l) => !l.hidden && Math.max(l.config?.dim ?? 0, l.config?.bright ?? 0) > 0)
      .map((l) => ({ x: l.x, y: l.y, r: toPx(scene.grid, Math.max(l.config.dim ?? 0, l.config.bright ?? 0)), walls: l.walls !== false })),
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
        // Vision in pixels: visionR -1 = sees in the dark without limit; lightR = the light the token carries.
        sees: !!t.sight?.enabled,
        visionR: t.sight?.range === Infinity ? -1 : toPx(scene.grid, t.sight?.range),
        lightR: toPx(scene.grid, Math.max(t.light?.dim ?? 0, t.light?.bright ?? 0)) || null,
      })),
    bgKey: scene.bgKey,
  };
}
