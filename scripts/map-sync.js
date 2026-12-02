import { MODULE_ID, getSetting, isPrimaryGM } from './settings.js';
import { botRequest, notifyOnce } from './api.js';
import { getAdapter } from './adapters/index.js';
import { sceneData, backgroundKey, actorSpeed } from './lib/map-scene.js';

const DEBOUNCE_MS = 3_000;
const BG_MAX_SIDE = 2400;
const TOKEN_PX = 96;
const IMAGE_BATCH_CHARS = 3_000_000;
const VIDEO = /\.(webm|mp4|m4v|ogv|ogg)(\?|$)/i;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${src}`));
    img.src = new URL(src, window.location.origin).href;
  });
}

/** Tiles drawn into the map image: visible ones below the roofs, in drawing order. */
function groundTiles(scene) {
  const roof = scene.foregroundElevation ?? Infinity;
  return scene.tiles
    .filter((t) => !t.hidden && t.texture?.src && !VIDEO.test(t.texture.src) && (t.elevation ?? 0) < roof)
    .sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0) || (a.sort ?? 0) - (b.sort ?? 0))
    .map((t) => ({ src: t.texture.src, x: t.x, y: t.y, width: t.width, height: t.height, rotation: t.rotation ?? 0, alpha: t.alpha ?? 1, sort: t.sort ?? 0 }));
}

function backgroundInfo(scene) {
  const r = scene.dimensions.sceneRect;
  const src = scene.background?.src;
  return {
    background: src && !VIDEO.test(src) ? src : null,
    offsetX: scene.background?.offsetX ?? 0,
    offsetY: scene.background?.offsetY ?? 0,
    rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    tiles: groundTiles(scene),
  };
}

/** The scene's map area (background + visible tiles) as a JPEG, base64. Null if it can't be drawn. */
async function renderBackground(info) {
  const { rect } = info;
  const s = Math.min(1, BG_MAX_SIDE / Math.max(rect.width, rect.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(rect.width * s);
  canvas.height = Math.round(rect.height * s);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#2b2d31';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (info.background) {
    try {
      ctx.drawImage(await loadImage(info.background), info.offsetX * s, info.offsetY * s, rect.width * s, rect.height * s);
    } catch (err) {
      console.warn(`${MODULE_ID} | map background`, err);
    }
  }
  for (const t of info.tiles) {
    try {
      const img = await loadImage(t.src);
      ctx.save();
      ctx.globalAlpha = t.alpha;
      ctx.translate((t.x - rect.x + t.width / 2) * s, (t.y - rect.y + t.height / 2) * s);
      ctx.rotate((t.rotation * Math.PI) / 180);
      ctx.drawImage(img, (-t.width / 2) * s, (-t.height / 2) * s, t.width * s, t.height * s);
      ctx.restore();
    } catch (err) {
      console.warn(`${MODULE_ID} | map tile`, err);
    }
  }
  try {
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch (err) {
    // Images from another site without CORS taint the canvas; the map then has no background.
    console.warn(`${MODULE_ID} | the map background can't be read (images from another site?)`, err);
    return null;
  }
}

async function renderTokenImage(src) {
  try {
    const img = await loadImage(src);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = TOKEN_PX;
    const ctx = canvas.getContext('2d');
    const k = Math.max(TOKEN_PX / img.width, TOKEN_PX / img.height);
    ctx.drawImage(img, (TOKEN_PX - img.width * k) / 2, (TOKEN_PX - img.height * k) / 2, img.width * k, img.height * k);
    return canvas.toDataURL('image/webp', 0.85);
  } catch (err) {
    console.warn(`${MODULE_ID} | token image ${src}`, err);
    return null;
  }
}

/** Linked players: [{discordId, user}] from the setup window's mappings. */
function linkedPlayers() {
  const rows = getSetting('mappings') ?? [];
  return (Array.isArray(rows) ? rows : Object.values(rows))
    .map((m) => ({ discordId: String(m?.discordId ?? '').trim(), user: game.users.get(m?.foundryUserId), actorId: m?.actorId || null }))
    .filter((p) => p.discordId && p.user && !p.user.isGM);
}

/** Discord IDs of the linked players who own this token's actor. */
function tokenOwners(token, players) {
  const actor = token.actor;
  if (!actor) return [];
  return players.filter((p) => p.actorId === actor.id || actor.testUserPermission(p.user, 'OWNER')).map((p) => p.discordId);
}

async function buildScene(scene) {
  const adapter = await getAdapter(game.system.id);
  const pcTypes = adapter?.pcTypes ?? ['character'];
  const info = backgroundInfo(scene);
  const players = linkedPlayers();
  const data = sceneData(
    {
      id: scene.id,
      name: scene.navName || scene.name,
      grid: { size: scene.grid.size, distance: scene.grid.distance, units: scene.grid.units, diagonals: scene.grid.diagonals ?? game.settings.get('core', 'gridDiagonals') },
      sceneRect: info.rect,
      walls: scene.walls.map((w) => ({ c: w.c, move: w.move, sight: w.sight, door: w.door, ds: w.ds })),
      tokens: scene.tokens.map((t) => ({
        id: t.id,
        actorId: t.actorId,
        name: t.name,
        x: t.x,
        y: t.y,
        width: t.width,
        height: t.height,
        disposition: t.disposition,
        hidden: t.hidden,
        displayName: t.displayName,
        src: t.texture?.src && !VIDEO.test(t.texture.src) ? t.texture.src : null,
        pc: !!t.actor?.hasPlayerOwner && pcTypes.includes(t.actor?.type),
        speed: actorSpeed(game.system.id, t.actor),
        owners: tokenOwners(t, players),
        sight: { enabled: !!t.sight?.enabled, range: t.sight?.range ?? 0 },
        light: { dim: t.light?.dim ?? 0, bright: t.light?.bright ?? 0 },
      })),
      bgKey: backgroundKey(info),
      vision: {
        tokenVision: scene.tokenVision,
        fogMode: scene.fog?.mode ?? 0,
        darkness: scene.environment?.darknessLevel ?? 0,
        globalLight: { enabled: !!scene.environment?.globalLight?.enabled, darkness: { max: scene.environment?.globalLight?.darkness?.max ?? 1 } },
      },
      lights: scene.lights.map((l) => ({ x: l.x, y: l.y, hidden: l.hidden, walls: l.walls, config: { dim: l.config?.dim ?? 0, bright: l.config?.bright ?? 0 } })),
    },
    {
      consts: { WALL: CONST.WALL_MOVEMENT_TYPES, DOOR: CONST.WALL_DOOR_TYPES, DS: CONST.WALL_DOOR_STATES, SENSE: CONST.EDGE_SENSE_TYPES },
      modes: CONST.TOKEN_DISPLAY_MODES,
    },
  );
  return { data, info };
}

/** Scenes /map can show: the active one and those in the navigation bar, on square grids. */
export function sharedScenes() {
  return game.scenes.filter((s) => (s.active || s.navigation) && s.grid.type === CONST.GRID_TYPES.SQUARE);
}

/** Send one scene; then its background and token images if the bot doesn't have them. */
async function syncScene(scene) {
  const world = game.world.id;
  const { data, info } = await buildScene(scene);
  const need = await botRequest('POST', '/api/map/scene', { world, scene: data, active: !!scene.active });
  if (need.needBackground) {
    const image = await renderBackground(info);
    if (image) await botRequest('POST', '/api/map/background', { world, sceneId: scene.id, bgKey: data.bgKey, data: image });
  }
  let batch = [];
  let size = 0;
  const flush = async () => {
    if (batch.length) await botRequest('POST', '/api/map/images', { world, images: batch });
    batch = [];
    size = 0;
  };
  for (const key of need.needImages ?? []) {
    const image = await renderTokenImage(key);
    if (!image) continue;
    if (size + image.length > IMAGE_BATCH_CHARS) await flush();
    batch.push({ key, data: image });
    size += image.length;
  }
  await flush();
}

/** Send every shared scene (or just the given ones) and tell the bot which scenes are shared. */
export async function syncMap(sceneIds = null) {
  const shared = sharedScenes();
  for (const scene of shared) if (!sceneIds || sceneIds.has(scene.id)) await syncScene(scene);
  if (!sceneIds) await botRequest('POST', '/api/map/scenes', { world: game.world.id, sceneIds: shared.map((s) => s.id) });
  return { ok: true, scenes: shared.length };
}

let timer = null;
let running = false;
let queued = new Set();
let queuedAll = false;

/** Debounced sync of one scene (id) or all of them (no id). */
function scheduleMapSync(sceneId = null) {
  if (!isPrimaryGM() || !getSetting('mapSync') || !getSetting('botUrl')) return;
  if (sceneId) queued.add(sceneId);
  else queuedAll = true;
  clearTimeout(timer);
  timer = setTimeout(run, DEBOUNCE_MS);
}

async function run() {
  if (running) {
    timer = setTimeout(run, DEBOUNCE_MS);
    return;
  }
  running = true;
  const ids = queuedAll ? null : queued;
  queued = new Set();
  queuedAll = false;
  try {
    await syncMap(ids);
  } catch (err) {
    console.error(`${MODULE_ID} | map sync failed`, err);
    notifyOnce(err.message);
  } finally {
    running = false;
  }
}

const isShared = (scene) => !!scene && (scene.active || scene.navigation);

export function initMapSync() {
  for (const type of ['Token', 'Wall', 'Tile', 'AmbientLight']) {
    for (const op of ['create', 'update', 'delete']) Hooks.on(`${op}${type}`, (doc) => isShared(doc?.parent) && scheduleMapSync(doc.parent.id));
  }
  Hooks.on('updateScene', (scene, changes) => {
    if ('active' in changes || 'navigation' in changes || 'grid' in changes) scheduleMapSync();
    // Darkness, global light, token vision and fog changes go through the else branch.
    else if (isShared(scene)) scheduleMapSync(scene.id);
  });
  Hooks.on('createScene', (scene) => isShared(scene) && scheduleMapSync());
  Hooks.on('deleteScene', () => scheduleMapSync());
  // Who owns a token decides who may move it from Discord.
  Hooks.on('updateActor', (actor, changes) => 'ownership' in changes && scheduleMapSync());
  scheduleMapSync();
}
