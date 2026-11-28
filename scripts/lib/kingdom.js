// Pure kingdom-sheet math for the PF2e Kingmaker Tools flag (v6.4.x).
// No Foundry globals: `localize`, `events`, Kingmaker Tools' dist data (`kmt`) and realm data are injected.
import { kingdomStats, sheetRealm } from './kingdom-stats.js';
import {
  structureBonuses,
  rulerBonus,
  settlementConsumption,
  settlementResourceDice,
  settlementStorage,
  structureEventBonus,
  leaderEventBonus,
} from './kingdom-settlements.js';

export const SKILLS = [
  'agriculture', 'arts', 'boating', 'defense', 'engineering', 'exploration', 'folklore', 'industry',
  'intrigue', 'magic', 'politics', 'scholarship', 'statecraft', 'trade', 'warfare', 'wilderness',
];

export const SKILL_ABILITY = {
  agriculture: 'stability',
  arts: 'culture',
  boating: 'economy',
  defense: 'stability',
  engineering: 'stability',
  exploration: 'economy',
  folklore: 'culture',
  industry: 'economy',
  intrigue: 'loyalty',
  magic: 'culture',
  politics: 'loyalty',
  scholarship: 'culture',
  statecraft: 'loyalty',
  trade: 'economy',
  warfare: 'loyalty',
  wilderness: 'stability',
};

const LEADER_ABILITY = {
  ruler: 'loyalty',
  counselor: 'culture',
  emissary: 'loyalty',
  general: 'stability',
  magister: 'culture',
  treasurer: 'economy',
  viceroy: 'economy',
  warden: 'stability',
};
const LEADERS = Object.keys(LEADER_ABILITY);

const RUIN_ABILITY = { corruption: 'culture', crime: 'economy', decay: 'stability', strife: 'loyalty' };

// Vacancy penalties. `ability` ones go into base skill mods, `phase` ones only apply per activity.
const VACANCY = {
  counselor: { value: -1, ability: 'culture' },
  emissary: { value: -1, ability: 'loyalty' },
  treasurer: { value: -1, ability: 'economy' },
  viceroy: { value: -1, ability: 'stability' },
  general: { value: -4, phase: 'army' },
  magister: { value: -4, phase: 'army' },
  warden: { value: -4, phase: 'region' },
};

const SIZE_BANDS = [
  { from: 100, die: 'd12', storage: 20, sizeMod: 4 },
  { from: 50, die: 'd10', storage: 16, sizeMod: 3 },
  { from: 25, die: 'd8', storage: 12, sizeMod: 2 },
  { from: 10, die: 'd6', storage: 8, sizeMod: 1 },
  { from: -Infinity, die: 'd4', storage: 4, sizeMod: 0 },
];

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Roles a feat, feature or the government fills (Kingmaker Tools' KingdomData.vacancies). */
const supportedLeaders = (kingdom) =>
  new Set([
    ...(kingdom.features ?? []).map((f) => f?.supportedLeader),
    ...(kingdom.bonusFeats ?? []).map((f) => f?.supportedLeader),
    kingdom.government?.featSupportedLeader,
  ].filter(Boolean));
const isLeaderVacant = (kingdom, leader) => {
  if (supportedLeaders(kingdom).has(leader)) return false;
  const l = kingdom.leaders?.[leader];
  return !l || l.vacant === true || !l.uuid;
};

export function sizeBand(size) {
  const b = SIZE_BANDS.find((x) => size >= x.from);
  return { die: b.die, storage: b.storage, sizeMod: b.sizeMod };
}

/** Storage per commodity: the realm size's base plus what each settlement's structures add. */
export function commodityStorage(base, settlements) {
  const extra = settlementStorage(settlements ?? []);
  return Object.fromEntries(['food', 'lumber', 'luxuries', 'ore', 'stone'].map((c) => [c, base + (extra[c] ?? 0)]));
}

export function controlDC(kingdom) {
  const level = kingdom.level ?? 1;
  const adjusted = level < 5 ? level - 1 : level;
  const vacancy = isLeaderVacant(kingdom, 'ruler') ? 2 : 0;
  return 14 + adjusted + Math.floor(adjusted / 3) + sizeBand(kingdom.size ?? 0).sizeMod + vacancy;
}

// ---------------------------------------------------------------------------
// applyIf expressions

const SUPPORTED_KEYS = new Set(['ability', 'skill', 'activity', 'phase']);
// keys that only mean something with the surrounding context (current settlement, event, war)
const CONTEXT_KEYS = new Set(['event', 'structures', 'settlementEvents', 'atWar']);
const BOOL_OPS = new Set(['eq', 'lt', 'lte', 'gt', 'gte', 'in', 'not', 'all', 'some', 'and', 'or']);

class Unsupported extends Error {}

function operand(value, ctx) {
  if (typeof value === 'string' && value.startsWith('@')) {
    const key = value.slice(1);
    if (!SUPPORTED_KEYS.has(key) && !(CONTEXT_KEYS.has(key) && key in ctx)) throw new Unsupported(value);
    return ctx[key];
  }
  return value;
}

function evalExpr(expr, ctx) {
  if (!expr || typeof expr !== 'object') throw new Unsupported('expression');
  const [op] = Object.keys(expr);
  if (!BOOL_OPS.has(op) || Object.keys(expr).length !== 1) throw new Unsupported(op);
  const arg = expr[op];
  switch (op) {
    case 'and':
    case 'all': return arg.map((e) => evalExpr(e, ctx)).every(Boolean);
    case 'or':
    case 'some': return arg.map((e) => evalExpr(e, ctx)).some(Boolean);
    case 'not': return !evalExpr(arg, ctx);
    default: {
      const a = operand(arg[0], ctx);
      const b = operand(arg[1], ctx);
      if (op === 'eq') return a === b;
      if (op === 'lt') return a < b;
      if (op === 'lte') return a <= b;
      if (op === 'gt') return a > b;
      if (op === 'gte') return a >= b;
      return Array.isArray(b) || typeof b === 'string' ? b.includes(a) : false;
    }
  }
}

/** true/false, or null when the expression uses something we cannot evaluate. */
export function evalApplyIf(applyIf, ctx) {
  try {
    const results = (applyIf ?? []).map((e) => evalExpr(e, ctx ?? {}));
    return results.every(Boolean);
  } catch (err) {
    if (err instanceof Unsupported) return null;
    throw err;
  }
}

// every @key an expression mentions ('?op' for operators we do not know)
function expressionKeys(node, keys = new Set()) {
  if (typeof node === 'string') {
    if (node.startsWith('@')) keys.add(node.slice(1));
  } else if (Array.isArray(node)) {
    node.forEach((n) => expressionKeys(n, keys));
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (!BOOL_OPS.has(k)) keys.add(`?${k}`);
      expressionKeys(v, keys);
    }
  }
  return keys;
}

// ---------------------------------------------------------------------------
// stacking

// The pieces that count: per type the best bonus and the worst penalty; untyped always.
function countedPieces(mods) {
  const out = [];
  const byType = new Map();
  for (const m of mods) {
    if (!m.value) continue;
    if (m.type === 'untyped') { out.push(m); continue; }
    if (!byType.has(m.type)) byType.set(m.type, []);
    byType.get(m.type).push(m);
  }
  for (const list of byType.values()) {
    const best = list.filter((m) => m.value > 0).sort((a, b) => b.value - a.value)[0];
    const worst = list.filter((m) => m.value < 0).sort((a, b) => a.value - b.value)[0];
    if (best) out.push(best);
    if (worst) out.push(worst);
  }
  return out;
}

export function stack(mods) {
  return countedPieces(mods).reduce((sum, m) => sum + m.value, 0);
}

// ---------------------------------------------------------------------------
// skill modifiers

const abilityMod = (kingdom, ability) => Math.floor(((kingdom.abilityScores?.[ability] ?? 10) - 10) / 2);

function proficiency(kingdom, rank) {
  const level = kingdom.level ?? 1;
  if (rank > 0) return { value: 2 * rank + level, label: ['Untrained', 'Trained', 'Expert', 'Master', 'Legendary'][rank] ?? `Rank ${rank}` };
  const mode = kingdom.settings?.proficiencyMode ?? 'none';
  const value = { none: 0, half: Math.floor(level / 2), full: level }[mode] ?? 0;
  return { value, label: `Untrained (${mode})` };
}

function investedBonus(level) {
  return level < 8 ? 1 : level < 16 ? 2 : 3;
}

// Modifier sheet entries we can use: enabled, a plain value, a check selector.
function usableCustomModifiers(kingdom) {
  return (kingdom.modifiers ?? []).filter(
    (m) => m.enabled !== false && (m.selector ?? 'check') === 'check',
  );
}

// split custom modifiers into base (skill/ability only), scoped (@activity/@phase) and skipped
function classifyModifiers(kingdom) {
  const base = [];
  const scoped = [];
  const skipped = [];
  for (const m of usableCustomModifiers(kingdom)) {
    const keys = [...expressionKeys(m.applyIf ?? [])];
    const unsupported = keys.filter((k) => !SUPPORTED_KEYS.has(k) && !CONTEXT_KEYS.has(k));
    if (unsupported.length || m.valueExpression) {
      const why = m.valueExpression && !unsupported.length ? 'computed value' : `unsupported condition ${unsupported.map((k) => `@${k.replace('?', '')}`).join(', ')}`;
      skipped.push(`Modifier "${m.name}" not applied (${why})`);
    } else if (keys.some((k) => k === 'activity' || k === 'phase' || CONTEXT_KEYS.has(k))) {
      scoped.push(m);
    } else {
      base.push(m);
    }
  }
  return { base, scoped, skipped };
}

function basePieces(kingdom, skill, customBase) {
  const ability = SKILL_ABILITY[skill];
  const level = kingdom.level ?? 1;
  const pieces = [];
  const add = (label, value, type) => { if (value) pieces.push({ label, value, type }); };

  add(cap(ability), abilityMod(kingdom, ability), 'ability');
  const rank = kingdom.skillRanks?.[skill] ?? 0;
  const prof = proficiency(kingdom, rank);
  add(prof.label, prof.value, 'proficiency');

  if (LEADERS.some((l) => LEADER_ABILITY[l] === ability && kingdom.leaders?.[l]?.invested)) {
    add('Invested leader', investedBonus(level), 'status');
  }

  const rulerPenalty = isLeaderVacant(kingdom, 'ruler') ? -1 : 0;
  for (const [leader, v] of Object.entries(VACANCY)) {
    if (v.ability === ability && isLeaderVacant(kingdom, leader)) {
      add(`${cap(leader)} vacant`, v.value + rulerPenalty, 'vacancy');
    }
  }

  const unrest = kingdom.unrest ?? 0;
  add('Unrest', -(unrest >= 15 ? 4 : unrest >= 10 ? 3 : unrest >= 5 ? 2 : unrest >= 1 ? 1 : 0), 'status');

  for (const [ruin, rAbility] of Object.entries(RUIN_ABILITY)) {
    const penalty = kingdom.ruin?.[ruin]?.penalty ?? 0;
    if (rAbility === ability) add(`${cap(ruin)}`, -penalty, 'item');
  }

  for (const m of customBase) {
    if (evalApplyIf(m.applyIf, { skill, ability }) === true) {
      pieces.push({ label: m.name, value: m.value, type: m.type ?? 'untyped' });
    }
  }
  return { pieces, rank, ability };
}

export function skillModifiers(kingdom) {
  const { base } = classifyModifiers(kingdom);
  const result = {};
  for (const skill of SKILLS) {
    const { pieces, rank, ability } = basePieces(kingdom, skill, base);
    const counted = countedPieces(pieces);
    result[skill] = {
      mod: counted.reduce((s, m) => s + m.value, 0),
      rank,
      ability,
      breakdown: counted.map(({ label, value, type }) => ({ label, value, type })),
    };
  }
  return result;
}

export function skippedModifiers(kingdom) {
  const notes = classifyModifiers(kingdom).skipped;
  if (kingdom.settings?.enableLeadershipModifiers) notes.push('Leadership modifiers not applied (invested bonuses used instead)');
  return notes;
}

// Activity-scoped extras: stack(base + matching) - stack(base) per skill of the activity.
function activityMods(kingdom, act, customBase, scoped, env = {}) {
  const phaseVacancies = Object.entries(VACANCY)
    .filter(([leader, v]) => v.phase === act.phase && isLeaderVacant(kingdom, leader))
    .map(([leader, v]) => ({
      label: `${cap(leader)} vacant`,
      type: 'vacancy',
      value: v.value + (isLeaderVacant(kingdom, 'ruler') ? -1 : 0),
    }));
  const mods = {};
  for (const skill of Object.keys(act.skills ?? {})) {
    if (!SKILL_ABILITY[skill]) continue;
    const { pieces, ability } = basePieces(kingdom, skill, customBase);
    const ctx = { skill, ability, activity: act.id, phase: act.phase, event: null, ...env };
    const extra = scoped
      .filter((m) => evalApplyIf(m.applyIf, ctx) === true)
      .map((m) => ({ label: m.name, value: m.value, type: m.type ?? 'untyped' }));
    const diff = stack([...pieces, ...extra, ...phaseVacancies]) - stack(pieces);
    if (diff) mods[skill] = diff;
  }
  return mods;
}

// ---------------------------------------------------------------------------
// activities

export function resolveDc(activity, kingdom, ctrl) {
  const adjust = activity.dcAdjustment ?? 0;
  const dc = activity.dc;
  switch (dc) {
    case 'none': return null;
    case 'custom': return 'custom';
    case 'scouting':
    case 'event': return 'custom';
    case 'negotiation': return 'negotiation';
    case 'negotiationOrControl': return 'negotiationOrControl';
    case 'control': return ctrl + adjust;
    default: {
      const n = Number(dc);
      return Number.isFinite(n) ? n + adjust : null;
    }
  }
}

const RESOURCES = [
  'ResourceDice', 'Crime', '[a-zA-Z]+Event', 'Decay', 'Corruption', 'Consumption', 'Strife', 'ResourcePoints',
  'Food', 'Luxuries', 'Unrest', 'Ore', 'Lumber', 'Fame', 'Stone', 'Xp', 'SupernaturalSolution',
  'CreativeSolution', 'RolledResourceDice',
];
const TOKEN = new RegExp(`@(gain|lose)(Multiple)?([0-9rd+]+)(${RESOURCES.join('|')})(NextTurn)?`, 'g');
const RESOURCE_LABEL = { ResourcePoints: 'RP', ResourceDice: 'RD', RolledResourceDice: 'rolled RD', Xp: 'XP' };

const words = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2');

function stripMarkup(text) {
  return text
    .replace(/@[A-Za-z]+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/\[\[[^\]]*\]\]\{([^}]*)\}/g, '$1')
    .replace(/@Check\[([^\]]*)\]/g, (_, body) => {
      const dc = /dc:(\d+)/.exec(body)?.[1];
      const type = /type:([a-z-]+)/.exec(body)?.[1];
      return `${dc ? `DC ${dc} ` : ''}${type ? `${type} ` : ''}check`;
    })
    .replace(/@[A-Za-z]+\[[^\]]*\]/g, '')
    .replace(/\[\[\/(?:r|br|gmr)\s+([^\]#]*)(?:#[^\]]*)?\]\]/g, '$1')
    .replace(/<\/(?:p|ul|ol|div)>|<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

// Ruin and Unrest values an "increase your X by an equal amount" can follow a rolled RD gain with.
const EQUAL_TO = ['Crime', 'Corruption', 'Decay', 'Strife', 'Unrest'];
const ALSO_EQUAL = /^\s*and also increase your ([A-Za-z]+) by an equal amount/i;

/** One Kingmaker token as an effect (or a manual note), with the label that replaces it in the text. */
function tokenEffect([, mode, multiple, value, resource, next]) {
  const isEvent = resource.endsWith('Event');
  const amount = isEvent ? 1 : /^\d+$/.test(value) ? Number(value) : value;
  const name = isEvent ? words(resource) : (RESOURCE_LABEL[resource] ?? words(resource));
  const label = `${mode} ${amount} ${name}${multiple ? ' (multiple)' : ''}${next ? ' next turn' : ''}`;
  if (isEvent || multiple || resource === 'Xp') return { label, effect: { manual: true, label } };
  return { label, effect: { resource, amount, sign: mode === 'gain' ? 1 : -1, nextTurn: Boolean(next), label } };
}

/** The tokens of a raw (HTML) text with their positions. */
function tokensOf(raw) {
  return [...raw.matchAll(TOKEN)].map((m) => {
    const { label, effect } = tokenEffect(m);
    if (effect.resource === 'RolledResourceDice') {
      const also = ALSO_EQUAL.exec(raw.slice(m.index + m[0].length))?.[1];
      const known = EQUAL_TO.find((r) => r.toLowerCase() === also?.toLowerCase());
      if (known) Object.assign(effect, { also: known, label: `${effect.label} and as much ${known}` });
    }
    return { index: m.index, end: m.index + m[0].length, label, effect };
  });
}

/** "either … or …" after "choose one": where each option's text starts and the choice's sentence ends. */
function eitherOr(raw, from) {
  const either = /\beither\b/i.exec(raw.slice(from));
  if (!either) return null;
  const a = from + either.index + either[0].length;
  const or = /\bor\b/i.exec(raw.slice(a));
  if (!or) return null;
  const b = a + or.index + or[0].length;
  const stop = /\.(?=\s|<|$)/.exec(raw.slice(b));
  return { a, b, end: stop ? b + stop.index : raw.length };
}

// outcome texts number their choice groups from 1; an activity's costs are group 0
const OUTCOME_GROUP = 1;
const COST_GROUP = 0;

/**
 * An outcome text's effects. "Choose one … either A or B" tags the effects of A and B with
 * choice {group, option}; a "choose one" (or "choose between") with effects after it that doesn't split that way
 * sets possibleChoice and tags the effects after it maybeChoice (those before it, e.g. "@gain2Unrest, and choose
 * one Ruin", are unconditional).
 */
export function parseEffects(text) {
  const raw = String(text ?? '');
  const tokens = tokensOf(raw);
  let at = 0;
  const replaced = raw.replace(TOKEN, () => tokens[at++].label);
  const result = { text: stripMarkup(replaced), effects: tokens.map((t) => t.effect) };
  const choose = /choose (?:one|between)/i.exec(raw);
  const after = choose ? tokens.filter((t) => t.index > choose.index) : [];
  if (!after.length) return result;
  const split = eitherOr(raw, choose.index);
  const first = split ? after.filter((t) => t.index > split.a && t.end <= split.b) : [];
  const second = split ? after.filter((t) => t.index > split.b && t.end <= split.end) : [];
  if (!first.length || !second.length) {
    after.forEach((t) => { t.effect.maybeChoice = true; });
    return { ...result, possibleChoice: true };
  }
  first.forEach((t) => { t.effect.choice = { group: OUTCOME_GROUP, option: 1 }; });
  second.forEach((t) => { t.effect.choice = { group: OUTCOME_GROUP, option: 2 }; });
  return result;
}

const OUTCOME_CLAUSE = /\bon a (?:critical )?(?:success|failure)\b/i;

/**
 * What an activity's description says it costs: its @lose/@gain tokens, except those of an
 * "on a success" clause. Tokens joined by "and" are paid together; more than one way to pay makes
 * them one choice group (group 0), one option each. A list item "<b>Mountains</b>: …" names the option.
 */
export function activityCosts(html) {
  const raw = String(html ?? '');
  const costs = [];
  let option = 0;
  let prev = null;
  for (const t of tokensOf(raw)) {
    const before = raw.slice(0, t.index);
    if (OUTCOME_CLAUSE.test(before.slice(before.lastIndexOf('.') + 1))) continue;
    if (!prev || !/^\s*and\s*$/i.test(raw.slice(prev.end, t.index))) option += 1;
    prev = t;
    const li = before.lastIndexOf('<li');
    const item = li > before.lastIndexOf('</li') ? /^([^:\n]{1,40}):$/.exec(before.slice(li).replace(/<[^>]*>/g, '').trim())?.[1] : null;
    costs.push({ ...t.effect, ...(item ? { situation: item.trim() } : {}), option });
  }
  const many = option > 1;
  return costs.map(({ option: n, ...c }) => (many ? { ...c, choice: { group: COST_GROUP, option: n } } : c));
}

export function outcomeModifiers(mods, localize = (k) => k) {
  return (mods ?? [])
    .filter((m) => m.enabled !== false)
    .map((modifier) => ({ modifier, label: localize(modifier.buttonLabel ?? modifier.name) }));
}

export function unrestIncrease(kingdom) {
  const parts = [];
  if (kingdom.atWar) parts.push({ label: 'At war', value: 1 });
  if (isLeaderVacant(kingdom, 'ruler')) parts.push({ label: 'Vacant ruler', value: 1 });
  return {
    total: parts.reduce((s, p) => s + p.value, 0),
    parts,
    unknown: ['Overcrowded settlements', 'Secondary territory'],
  };
}

// ---------------------------------------------------------------------------
// snapshot

const OUTCOMES = ['criticalSuccess', 'success', 'failure', 'criticalFailure'];

function buildOutcome(result, localize, builtin) {
  if (!result) return { text: '', effects: [], modifiers: [] };
  const raw = result.msg ? (builtin ? localize(result.msg) : result.msg) : '';
  const { text, effects, possibleChoice } = parseEffects(raw);
  return { text, effects, modifiers: outcomeModifiers(result.modifiers, builtin ? localize : undefined), ...(possibleChoice ? { possibleChoice: true } : {}) };
}

/** Plain text of a localized HTML string, capped for Discord. */
export function plainText(html, cap = 500) {
  const text = String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > cap ? `${text.slice(0, cap - 1)}…` : text;
}

/**
 * Kingmaker Tools' getEvents: homebrew events, built-ins they don't override, minus the blacklist.
 * Built-in names and descriptions are i18n keys; homebrew ones are plain text.
 */
export function kingdomEvents(kingdom, builtin, localize = (k) => k) {
  const homebrew = kingdom.homebrewKingdomEvents ?? [];
  const overrides = new Set(homebrew.map((e) => e.id));
  const blacklist = new Set(kingdom.kingdomEventBlacklist ?? []);
  return [
    ...homebrew.map((e) => ({ e, builtin: false })),
    ...(builtin ?? []).filter((e) => !overrides.has(e.id)).map((e) => ({ e, builtin: true })),
  ]
    .filter(({ e }) => !blacklist.has(e.id))
    .map(({ e, builtin: b }) => {
      const traits = [...(e.traits ?? [])];
      const named = (m) => ({ ...m, name: b ? localize(m.name) : m.name });
      return {
        id: e.id,
        title: b ? localize(e.name) : e.name,
        text: plainText(b ? localize(e.description) : e.description),
        modifier: e.modifier ?? 0,
        traits,
        continuous: traits.includes('continuous'),
        settlementTrait: traits.includes('settlement'),
        resolvedOn: [...(e.resolvedOn ?? [])],
        resolution: e.resolution ? plainText(b ? localize(e.resolution) : e.resolution) : '',
        special: e.special ? plainText(b ? localize(e.special) : e.special) : '',
        stages: (e.stages ?? []).map((st) => ({
          leader: st.leader ?? null,
          skills: [...(st.skills ?? [])],
          outcomes: Object.fromEntries(OUTCOMES.map((o) => [o, buildOutcome(st[o], localize, b)])),
        })),
        // the event's own modifiers and the ones it adds to every check while ongoing; buildKingdom evaluates them
        modifiers: (e.modifiers ?? []).map(named),
        globalModifiers: (e.globalModifiers ?? []).map(named),
      };
    });
}

// Modifiers of events we can use: enabled, a check selector, a plain value, conditions we can evaluate.
function usableEventModifiers(list, eventTitle) {
  const usable = [];
  const skipped = [];
  for (const m of list ?? []) {
    if (m.enabled === false || (m.selector ?? 'check') !== 'check') continue;
    const unsupported = [...expressionKeys(m.applyIf ?? [])].filter((k) => !SUPPORTED_KEYS.has(k) && !CONTEXT_KEYS.has(k));
    if (unsupported.length || m.valueExpression) {
      const why = m.valueExpression && !unsupported.length ? 'computed value' : `unsupported condition ${unsupported.map((k) => `@${k.replace('?', '')}`).join(', ')}`;
      skipped.push(`Event modifier "${m.name}" (${eventTitle}) not applied (${why})`);
    } else {
      usable.push(m);
    }
  }
  return { usable, skipped };
}

// per skill, what an event's own modifiers add on top of the kingdom's skill modifier
function eventMods(view, event, customBase, scoped, env, usable) {
  const mods = {};
  for (const skill of SKILLS) {
    const { pieces, ability } = basePieces(view, skill, customBase);
    const ctx = { skill, ability, activity: undefined, phase: 'event', ...env, event: event.id };
    const asPiece = (m) => ({ label: m.name, value: m.value, type: m.type ?? 'untyped' });
    const extra = [...scoped, ...usable].filter((m) => evalApplyIf(m.applyIf, ctx) === true).map(asPiece);
    const diff = stack([...pieces, ...extra]) - stack(pieces);
    if (diff) mods[skill] = diff;
  }
  return mods;
}

const CONSUMPTION_SELECTOR = 'consumption';

/**
 * Kingmaker Tools' calculateConsumption with what the flag holds:
 * now + settlements + armies + consumption modifiers - farmlands - food sources, floored at 0.
 * `settlements` is the settlements' own consumption (from the structures on their scenes).
 */
function consumptionOf(kingdom, realm, settlements = 0) {
  const c = kingdom.consumption ?? {};
  const unknown = [];

  const mods = [];
  for (const m of (kingdom.modifiers ?? []).filter((x) => x.enabled !== false && x.selector === CONSUMPTION_SELECTOR)) {
    const keys = [...expressionKeys(m.applyIf ?? [])];
    if (m.valueExpression || keys.some((k) => !SUPPORTED_KEYS.has(k))) {
      unknown.push(`Consumption modifier "${m.name}"`);
    } else if (evalApplyIf(m.applyIf, {}) === true) {
      mods.push({ label: m.name, value: m.value, type: m.type ?? 'untyped' });
    }
  }
  const modifiers = stack(mods);
  const farmlands = realm.worksites.farmlands.quantity;
  const food = realm.worksites.farmlands.resources;
  const now = c.now ?? 0;
  const armies = c.armies ?? 0;
  return {
    armies,
    now,
    next: c.next ?? 0,
    settlements,
    modifiers,
    farmlands,
    food,
    total: Math.max(0, now + settlements + armies + modifiers - farmlands - food),
    unknown,
  };
}

function holderOf(uuid, leaderActor) {
  const holder = uuid ? leaderActor(uuid) : null;
  return { actorId: holder?.actorId ?? null, name: holder?.name ?? null };
}

/**
 * `settlements` is {all, current, capital}: settlementsOf's entries, the active one and the capital
 * (kingdom-settlements.js). Without it the kingdom has no settlements.
 */
export function buildKingdom(kingdom, activities, { localize = (k) => k, events = [], kmt = null, realm = null, realmUnread = false, leaderActor = () => null, settlements = null } = {}) {
  const settings = kingdom.settings ?? {};
  const stats = kingdomStats(kingdom, kmt);
  const realmData = realm ?? sheetRealm(kingdom);
  const all = settlements?.all ?? [];
  const current = settlements?.current ?? null;
  // structure bonuses are item modifiers like any other: they stack (highest item bonus wins) with the sheet's
  const structureMods = structureBonuses(current, settlements?.capital ?? null, kingdom);
  // what Kingmaker Tools rolls with: derived stats (automateStats), the realm's size and the structures' bonuses
  const eventList = events ?? [];
  const ongoing = (kingdom.ongoingEvents ?? []).filter((o) => eventList.some((e) => e.id === o.id));
  // KMT: the globalModifiers of every ongoing event are kingdom modifiers
  const globalMods = [];
  const eventSkipped = [];
  const ongoingIds = new Set(ongoing.map((o) => o.id));
  for (const e of eventList) {
    if (!ongoingIds.has(e.id)) continue;
    const { usable, skipped: notes } = usableEventModifiers(e.globalModifiers, e.title);
    for (const o of ongoing.filter((x) => x.id === e.id)) globalMods.push(...usable);
    eventSkipped.push(...notes);
  }
  const env = {
    structures: (current?.built ?? []).map((d) => d.id),
    settlementEvents: current ? ongoing.filter((o) => o.settlementSceneId === current.sceneId).map((o) => o.id) : [],
    atWar: Boolean(kingdom.atWar),
  };
  const view = {
    ...kingdom,
    size: realmData.size,
    abilityScores: stats.abilityScores,
    skillRanks: stats.skillRanks,
    modifiers: [...(kingdom.modifiers ?? []), ...structureMods, ...globalMods],
  };
  const band = sizeBand(realmData.size ?? 0);
  const ctrl = controlDC(view);
  const { base, scoped } = classifyModifiers(view);

  const homebrew = kingdom.homebrewActivities ?? [];
  const homebrewIds = new Set(homebrew.map((a) => a.id));
  const blacklist = new Set(kingdom.activityBlacklist ?? []);
  const candidates = [
    ...(activities ?? []).filter((a) => !homebrewIds.has(a.id)).map((a) => ({ a, builtin: true })),
    ...homebrew.map((a) => ({ a, builtin: false })),
  ].filter(({ a }) => !blacklist.has(a.id));

  const built = [];
  for (const { a, builtin } of candidates) {
    const dc = resolveDc(a, kingdom, ctrl);
    if (dc === null) continue;
    built.push({
      id: a.id,
      title: builtin ? localize(a.title) : a.title,
      phase: a.phase,
      fortune: Boolean(a.fortune),
      oncePerRound: Boolean(a.oncePerRound),
      skills: { ...(a.skills ?? {}) },
      dc,
      dcAdjustment: a.dcAdjustment ?? 0,
      mods: activityMods(view, a, base, scoped, env),
      outcomes: Object.fromEntries(OUTCOMES.map((o) => [o, buildOutcome(a[o], localize, builtin)])),
      costs: a.description ? activityCosts(builtin ? localize(a.description) : a.description) : [],
    });
  }

  const skipped = skippedModifiers(kingdom);
  skipped.push(...new Set(eventSkipped));
  const builtEvents = eventList.map(({ modifiers, globalModifiers, ...rest }) => {
    const { usable, skipped: notes } = usableEventModifiers(modifiers, rest.title);
    skipped.push(...notes);
    return { ...rest, mods: eventMods(view, rest, base, scoped, env, usable) };
  });
  if (stats.dataMissing) skipped.push('Ability scores, skill ranks and ruin thresholds taken as stored (Kingmaker Tools data not loaded)');

  // Kingmaker Tools' calculateIncome: worksites + resource hexes; luxuries get the feat bonus when > 0
  const ws = realmData.worksites;
  const income = (w) => w.quantity + w.resources;
  const luxuries = income(ws.luxurySources);
  const collectUnknown = [];
  if (realmUnread) collectUnknown.push("Worksites and size from the realm scene's tiles (the sheet's numbers are used)");
  const storage = commodityStorage(band.storage, all);

  const now = kingdom.commodities?.now ?? {};
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o?.[k] ?? 0]));
  const rv = (r, name) => ({ value: r?.value ?? 0, threshold: stats.ruinThresholds[name], penalty: r?.penalty ?? 0 });

  return {
    name: kingdom.name,
    level: kingdom.level,
    controlDC: ctrl,
    size: realmData.size,
    unrest: kingdom.unrest ?? 0,
    fame: { now: kingdom.fame?.now ?? 0, next: kingdom.fame?.next ?? 0, type: kingdom.fame?.type ?? 'famous' },
    resourcePoints: { now: kingdom.resourcePoints?.now ?? 0, next: kingdom.resourcePoints?.next ?? 0 },
    resourceDice: { now: kingdom.resourceDice?.now ?? 0, next: kingdom.resourceDice?.next ?? 0 },
    resourceDie: band.die,
    // Kingmaker Tools' getResourceDiceAmount
    resourceDiceCount: 4 + (kingdom.level ?? 1) + stats.featResourceDice + settlementResourceDice(all, kingdom) + (kingdom.resourceDice?.now ?? 0),
    consumption: consumptionOf(kingdom, realmData, settlementConsumption(all).total),
    commodities: pick(now, ['food', 'lumber', 'luxuries', 'ore', 'stone']),
    storage,
    settlement: current ? { name: current.name, type: current.type, sceneId: current.sceneId ?? null } : null,
    leaderMods: { ruler: rulerBonus(all) },
    worksites: {
      lumber: income(ws.lumberCamps),
      luxuries: luxuries > 0 ? luxuries + stats.increaseGainedLuxuries : luxuries,
      ore: income(ws.mines),
      stone: income(ws.quarries),
    },
    collectUnknown,
    ruin: Object.fromEntries(['corruption', 'crime', 'decay', 'strife'].map((r) => [r, rv(kingdom.ruin?.[r], r)])),
    leaders: Object.fromEntries(
      LEADERS.map((l) => [l, {
        vacant: isLeaderVacant(kingdom, l),
        invested: kingdom.leaders?.[l]?.invested === true,
        uuid: kingdom.leaders?.[l]?.uuid ?? null,
        // Who holds the role (resolved in Foundry), so Discord can name the leader who rolls.
        ...holderOf(kingdom.leaders?.[l]?.uuid, leaderActor),
      }]),
    ),
    skills: skillModifiers(view),
    skipped,
    groups: (kingdom.groups ?? []).map((g) => ({ name: g.name, negotiationDC: g.negotiationDC })),
    eventDC: Math.max(1, (settings.eventDc ?? 16) - (kingdom.turnsWithoutEvent ?? 0) * (settings.eventDcStep ?? 5)),
    unrestIncrease: unrestIncrease(kingdom),
    creativeSolutions: kingdom.creativeSolutions ?? 0,
    supernaturalSolutions: kingdom.supernaturalSolutions ?? 0,
    activities: built,
    events: builtEvents,
    ongoingEvents: ongoing.map((o) => ({
      id: o.id,
      stage: o.stage ?? 0,
      ...(o.settlementSceneId ? { settlementSceneId: o.settlementSceneId } : {}),
      ...(o.becameContinuous ? { becameContinuous: true } : {}),
    })),
    eventBonuses: { structure: structureEventBonus(current, kingdom), leader: leaderEventBonus(kingdom.level ?? 1) },
  };
}
