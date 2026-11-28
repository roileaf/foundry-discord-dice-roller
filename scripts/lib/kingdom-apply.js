// Pure application of kingdom ops to a (deep-cloned) kingdom-sheet flag.
import { sizeBand } from './kingdom.js';

const COMMODITIES = ['food', 'lumber', 'luxuries', 'ore', 'stone'];
const RUINS = ['corruption', 'crime', 'decay', 'strife'];

const ALLOWED = new Set([
  'unrest',
  'fame.now',
  'fame.next',
  'resourcePoints.now',
  'resourcePoints.next',
  'resourceDice.now',
  'resourceDice.next',
  'consumption.now',
  'creativeSolutions',
  'supernaturalSolutions',
  'turnsWithoutEvent',
  ...['now', 'next'].flatMap((w) => COMMODITIES.map((c) => `commodities.${w}.${c}`)),
  ...RUINS.map((r) => `ruin.${r}.value`),
]);

const MAX_PENALTY = 4;

const clone = (v) => JSON.parse(JSON.stringify(v));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function getAt(obj, parts) {
  return parts.reduce((o, p) => (o == null ? undefined : o[p]), obj);
}

function setAt(obj, parts, value) {
  let o = obj;
  for (const p of parts.slice(0, -1)) {
    if (o[p] == null || typeof o[p] !== 'object') o[p] = {};
    o = o[p];
  }
  o[parts[parts.length - 1]] = value;
}

/** Per-commodity storage limits from a number (all alike), an object (missing ones: the size band) or nothing. */
function storageLimits(override, size) {
  const fallback = sizeBand(size ?? 0).storage;
  const limits = {};
  for (const c of COMMODITIES) {
    limits[c] = typeof override === 'number' ? override : num(override?.[c]) || fallback;
  }
  return limits;
}

function applyPath(k, op, notes, storage, ruinThresholds) {
  const { path } = op;
  if (!ALLOWED.has(path)) throw new Error(`path not allowed: ${path}`);
  const parts = path.split('.');
  const old = num(getAt(k, parts));
  let next;
  if (op.set !== undefined) {
    next = Math.max(0, num(op.set));
  } else {
    const delta = num(op.delta);
    next = old + delta;
    if (parts[0] === 'commodities' && delta > 0) next = Math.min(Math.max(storage[parts[2]] ?? 0, old), next);
    // Kingmaker Tools caps Fame gains at its maximum (a setting, default 3); never lowers what's there.
    if (parts[0] === 'fame' && delta > 0) next = Math.min(Math.max(num(k.settings?.maximumFamePoints ?? 3), old), next);
    next = Math.max(0, next);
  }
  if (parts[0] === 'ruin' && op.delta !== undefined && num(op.delta) > 0) {
    const ruin = k.ruin?.[parts[1]];
    const threshold = num(ruinThresholds?.[parts[1]] ?? ruin?.threshold);
    if (ruin && threshold > 0 && next > threshold && num(ruin.penalty) < MAX_PENALTY) {
      const name = parts[1][0].toUpperCase() + parts[1].slice(1);
      ruin.penalty = num(ruin.penalty) + 1;
      next = 0;
      notes.push(`${name} ruin overflowed: penalty now ${ruin.penalty}, value reset to 0.`);
    }
  }
  setAt(k, parts, next);
}

function endTurn(k, storage) {
  k.supernaturalSolutions = 0;
  k.creativeSolutions = 0;
  for (const key of ['resourcePoints', 'resourceDice', 'consumption']) {
    const e = k[key] ?? (k[key] = {});
    e.now = num(e.next);
    e.next = 0;
  }
  const fame = k.fame ?? (k.fame = {});
  fame.now = num(fame.next);
  fame.next = 0;
  const com = k.commodities ?? (k.commodities = {});
  const now = com.now ?? (com.now = {});
  const nxt = com.next ?? (com.next = {});
  for (const c of COMMODITIES) {
    const old = num(now[c]);
    now[c] = Math.min(Math.max(storage[c], old), old + num(nxt[c]));
    nxt[c] = 0;
  }
  k.modifiers = (k.modifiers ?? [])
    .filter((m) => m.turns !== 1)
    .map((m) => (typeof m.turns === 'number' && m.turns > 1 ? { ...m, turns: m.turns - 1 } : m));
}

// ongoingEvents changes only through these ops (never through a path)
function findOngoing(k, op) {
  const list = k.ongoingEvents ?? [];
  const hit = list.find((e) => e.id === op.id && (op.settlementSceneId === undefined || e.settlementSceneId === op.settlementSceneId));
  if (!hit) throw new Error(`event not ongoing: ${op.id}`);
  return hit;
}

function eventOp(k, op) {
  if (typeof op.id !== 'string' || !op.id) throw new Error('event id required');
  const list = (k.ongoingEvents ??= []);
  if (op.op === 'addOngoingEvent') {
    const scene = op.settlementSceneId || undefined;
    if (list.some((e) => e.id === op.id && (e.settlementSceneId || undefined) === scene)) return;
    list.push({ id: op.id, stage: 0, ...(scene ? { settlementSceneId: scene } : {}) });
  } else if (op.op === 'setEventStage') {
    if (!Number.isInteger(op.stage) || op.stage < 0) throw new Error(`invalid stage: ${op.stage}`);
    findOngoing(k, op).stage = op.stage;
  } else {
    list.splice(list.indexOf(findOngoing(k, op)), 1);
  }
}

/**
 * `context` carries what Kingmaker Tools derives rather than stores (computed in Foundry):
 * `ruinThresholds` {corruption, crime, decay, strife} (automateStats) and `storage`: a number (the limit of
 * every commodity) or {food, lumber, luxuries, ore, stone} (realm size + settlement structures).
 */
export function applyKingdomOps(kingdom, ops, { ruinThresholds = null, storage: storageOverride } = {}) {
  const k = clone(kingdom);
  const notes = [];
  const storage = storageLimits(storageOverride, k.size);
  for (const op of ops ?? []) {
    if (op.op === 'addModifier') {
      (k.modifiers ??= []).push(clone(op.modifier));
    } else if (op.op === 'addOngoingEvent' || op.op === 'setEventStage' || op.op === 'resolveEvent') {
      eventOp(k, op);
    } else if (op.op === 'endTurn') {
      endTurn(k, storage);
    } else {
      applyPath(k, op, notes, storage, ruinThresholds);
    }
  }
  return { kingdom: k, notes };
}
