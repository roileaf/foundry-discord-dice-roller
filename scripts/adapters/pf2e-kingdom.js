import { getSetting } from '../settings.js';
import { buildKingdom, commodityStorage, kingdomEvents, sizeBand } from '../lib/kingdom.js';
import { kingdomStats, kingmakerRealm } from '../lib/kingdom-stats.js';
import { settlementsOf } from '../lib/kingdom-settlements.js';

const KT = 'pf2e-kingmaker-tools';
const FLAG = 'kingdom-sheet';
const STAT_FILES = ['charters', 'heartlands', 'governments', 'features', 'feats'];

const cache = {};
function loadJson(name) {
  cache[name] ??= fetch(`modules/${KT}/dist/${name}.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`${name}.json: HTTP ${r.status}`);
      return r.json();
    })
    .catch((err) => {
      delete cache[name]; // retry on the next sync
      throw err;
    });
  return cache[name];
}

/** The file's JSON, or null (logged) when it can't be loaded. */
async function loadOptional(name) {
  try {
    return await loadJson(name);
  } catch (err) {
    console.warn(`[discord-roller] Kingmaker Tools ${name}.json not loaded:`, err?.message ?? err);
    return null;
  }
}

/** Kingmaker Tools' charters, heartlands, governments, features and feats, or null if any is missing. */
async function statsData() {
  const files = await Promise.all(STAT_FILES.map(loadOptional));
  if (files.some((f) => !Array.isArray(f))) return null;
  return Object.fromEntries(STAT_FILES.map((name, i) => [name, files[i]]));
}

/**
 * Kingmaker Tools' getRealmData: in "kingmaker" mode with the Kingmaker module active, worksites and
 * size come from its hex states. Tile-based realms aren't read (`unread`); the sheet's numbers are used.
 */
export function realmOf(flag) {
  const mode = flag.settings?.automateResources;
  if (mode === 'kingmaker' && game.modules.get('pf2e-kingmaker')?.active) {
    const hexes = globalThis.kingmaker?.state?.hexes;
    if (hexes) return { realm: kingmakerRealm(Object.values(hexes)), unread: false };
  }
  const sceneId = flag.settings?.realmSceneId;
  if (mode === 'tileBased' && sceneId && game.scenes?.get(sceneId)) return { realm: null, unread: true };
  return { realm: null, unread: false };
}

const localize = (key) => game.i18n.localize(`${KT}.${key}`);

/** The party actor that holds the Kingmaker Tools kingdom sheet, or null. */
export function kingdomActor() {
  return game.actors?.find((a) => a.type === 'party' && a.getFlag(KT, FLAG)) ?? null;
}

export const kingdomFlag = (actor) => actor.getFlag(KT, FLAG);
export const KINGDOM_MODULE = KT;
export const KINGDOM_FLAG = FLAG;

const BLOCK_TOLERANCE = 50; // Kingmaker Tools lets a structure overhang its block tile by this many px

const isInfrastructure = (data) => Array.isArray(data?.traits) && data.traits.includes('infrastructure');
const hpPaid = (hp) => !hp || (hp.value ?? 0) >= (hp.max ?? 0);

/** structures.json by id, with names localized (Kingmaker Tools translates them too). */
async function structuresById() {
  const list = await loadOptional('structures');
  if (!Array.isArray(list)) return {};
  return Object.fromEntries(list.map((s) => [s.id, { ...s, name: localize(s.name) }]));
}

/** A structure token's actor, as settlementsOf wants it, or null if it isn't (or no longer is) a structure. */
function structureEntry(token) {
  try {
    const actor = token?.actor;
    if (!actor || actor.type !== 'npc') return null;
    const data = actor.getFlag(KT, 'structureData');
    if (!data) return null;
    const slowed = actor.itemTypes?.condition
      ? actor.itemTypes.condition.some((c) => c.slug === 'slowed')
      : actor.hasCondition?.('slowed') === true;
    const hp = actor.system?.attributes?.hp;
    return { data, slowed, hp: hp ? { value: hp.value, max: hp.max } : null, token };
  } catch {
    return null; // a broken actor is skipped, like a deleted one
  }
}

const rawOf = (data, byId) => (data && typeof data.ref === 'string' ? byId[data.ref] : data);

/**
 * Kingmaker Tools' getNonInfrastructureBlocks, counted: block tiles (not hidden) holding at least one
 * lot's worth of constructed, visible, non-infrastructure structures.
 */
function occupiedBlocks(scene, entries, byId) {
  const size = scene.grid?.size ?? 100;
  const placed = entries
    .filter((e) => !e.token.hidden && !e.slowed && hpPaid(e.hp))
    .map((e) => ({ data: rawOf(e.data, byId), token: e.token }))
    .filter((e) => e.data && !isInfrastructure(e.data));
  const tiles = (scene.tiles?.contents ?? []).filter((t) => !t.hidden && t.getFlag?.(KT, 'settlementBlockDrawing') != null);
  return tiles.filter((tile) => {
    const [x0, y0] = [tile.x - BLOCK_TOLERANCE, tile.y - BLOCK_TOLERANCE];
    const [x1, y1] = [tile.x + tile.width + BLOCK_TOLERANCE, tile.y + tile.height + BLOCK_TOLERANCE];
    const lots = placed
      .filter(({ token: t }) => t.x >= x0 && t.y >= y0 && t.x + t.width * size <= x1 && t.y + t.height * size <= y1)
      .reduce((n, { data }) => n + (data.lots ?? 0), 0);
    return lots > 0;
  }).length;
}

/** sceneInfo for settlementsOf, keyed by scene id; scenes that are gone are left out. */
function sceneInfoOf(flag, byId) {
  const info = {};
  for (const raw of flag.settlements ?? []) {
    try {
      const scene = game.scenes?.get(raw?.sceneId);
      if (!scene) continue;
      const entries = (scene.tokens?.contents ?? []).map(structureEntry).filter(Boolean);
      info[raw.sceneId] = {
        name: scene.name,
        structures: entries.map(({ data, slowed, hp }) => ({ data, slowed, hp })),
        blockLevel: occupiedBlocks(scene, entries, byId),
      };
    } catch (err) {
      console.warn('[discord-roller] settlement scene not read:', err?.message ?? err);
    }
  }
  return info;
}

/** {all, current, capital}: the kingdom's settlements as Kingmaker Tools evaluates them (never throws). */
export async function kingdomSettlements(flag) {
  const empty = { all: [], current: null, capital: null };
  if (!flag.settlements?.length) return empty;
  try {
    const byId = await structuresById();
    const all = settlementsOf(flag, sceneInfoOf(flag, byId), byId);
    return {
      all,
      current: all.find((s) => s.sceneId === flag.activeSettlement) ?? null,
      capital: all.find((s) => s.type === 'capital') ?? null,
    };
  } catch (err) {
    console.warn('[discord-roller] settlements not read:', err?.message ?? err);
    return empty;
  }
}

/** What applyKingdomOps needs that Kingmaker Tools derives: ruin thresholds and commodity storage. */
export async function kingdomApplyContext(flag) {
  const [stats, settlements] = await Promise.all([statsData().then((d) => kingdomStats(flag, d)), kingdomSettlements(flag)]);
  const { realm } = realmOf(flag);
  return {
    ruinThresholds: stats.ruinThresholds,
    storage: commodityStorage(sizeBand(realm?.size ?? flag.size ?? 0).storage, settlements.all),
  };
}

/** A leader role's holder (Kingmaker Tools stores the actor's uuid), or null if it's gone. */
function leaderActor(uuid) {
  try {
    const actor = fromUuidSync(uuid);
    return actor ? { actorId: actor.id, name: actor.name } : null;
  } catch {
    return null;
  }
}

/** The kingdom as the bot expects it, or null when it isn't available/enabled. */
export async function kingdomSnapshot() {
  if (game.system.id !== 'pf2e' || !game.modules.get(KT)?.active || !getSetting('kingdomSync')) return null;
  const actor = kingdomActor();
  if (!actor) return null;
  const flag = kingdomFlag(actor);
  const [activities, eventData, kmt] = await Promise.all([loadJson('kingdom-activities'), loadOptional('events'), statsData()]);
  const builtinEvents = Array.isArray(eventData) ? eventData : eventData?.events ?? [];
  const { realm, unread } = realmOf(flag);
  const settlements = await kingdomSettlements(flag);
  return buildKingdom(flag, activities, { localize, events: kingdomEvents(flag, builtinEvents, localize), kmt, realm, realmUnread: unread, leaderActor, settlements });
}
