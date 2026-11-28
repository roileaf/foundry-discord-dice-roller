import { getSetting } from '../settings.js';
import { buildKingdom, kingdomEvents, sizeBand } from '../lib/kingdom.js';
import { kingdomStats, kingmakerRealm } from '../lib/kingdom-stats.js';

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

/** What applyKingdomOps needs that Kingmaker Tools derives: ruin thresholds and commodity storage. */
export async function kingdomApplyContext(flag) {
  const stats = kingdomStats(flag, await statsData());
  const { realm } = realmOf(flag);
  return { ruinThresholds: stats.ruinThresholds, storage: sizeBand(realm?.size ?? flag.size ?? 0).storage };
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
  return buildKingdom(flag, activities, { localize, events: kingdomEvents(flag, builtinEvents, localize), kmt, realm, realmUnread: unread, leaderActor });
}
