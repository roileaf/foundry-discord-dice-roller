// Pure kingdom-sheet math for the PF2e Kingmaker Tools flag (v6.4.x).
// No Foundry globals: `localize` and `events` are injected into buildKingdom.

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
const isLeaderVacant = (kingdom, leader) => {
  const l = kingdom.leaders?.[leader];
  return !l || l.vacant === true || !l.uuid;
};

export function sizeBand(size) {
  const b = SIZE_BANDS.find((x) => size >= x.from);
  return { die: b.die, storage: b.storage, sizeMod: b.sizeMod };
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
const BOOL_OPS = new Set(['eq', 'lt', 'lte', 'gt', 'gte', 'in', 'not', 'all', 'some', 'and', 'or']);

class Unsupported extends Error {}

function operand(value, ctx) {
  if (typeof value === 'string' && value.startsWith('@')) {
    const key = value.slice(1);
    if (!SUPPORTED_KEYS.has(key)) throw new Unsupported(value);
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
    const unsupported = keys.filter((k) => !SUPPORTED_KEYS.has(k));
    if (unsupported.length || m.valueExpression) {
      const why = m.valueExpression && !unsupported.length ? 'computed value' : `unsupported condition ${unsupported.map((k) => `@${k.replace('?', '')}`).join(', ')}`;
      skipped.push(`Modifier "${m.name}" not applied (${why})`);
    } else if (keys.includes('activity') || keys.includes('phase')) {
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
function activityMods(kingdom, act, customBase, scoped) {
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
    const ctx = { skill, ability, activity: act.id, phase: act.phase };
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

export function parseEffects(text) {
  const effects = [];
  const replaced = String(text ?? '').replace(TOKEN, (_, mode, multiple, value, resource, next) => {
    const isEvent = resource.endsWith('Event');
    const amount = isEvent ? 1 : /^\d+$/.test(value) ? Number(value) : value;
    const name = isEvent ? words(resource) : (RESOURCE_LABEL[resource] ?? words(resource));
    const label = `${mode} ${amount} ${name}${multiple ? ' (multiple)' : ''}${next ? ' next turn' : ''}`;
    if (isEvent || multiple || resource === 'Xp') {
      effects.push({ manual: true, label });
    } else {
      effects.push({ resource, amount, sign: mode === 'gain' ? 1 : -1, nextTurn: Boolean(next), label });
    }
    return label;
  });
  return { text: stripMarkup(replaced), effects };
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
  const { text, effects } = parseEffects(raw);
  return { text, effects, modifiers: outcomeModifiers(result.modifiers, builtin ? localize : undefined) };
}

export function buildKingdom(kingdom, activities, { localize = (k) => k, events = [] } = {}) {
  const band = sizeBand(kingdom.size ?? 0);
  const ctrl = controlDC(kingdom);
  const { base, scoped } = classifyModifiers(kingdom);
  const settings = kingdom.settings ?? {};

  const homebrew = kingdom.homebrewActivities ?? [];
  const homebrewIds = new Set(homebrew.map((a) => a.id));
  const blacklist = new Set(kingdom.activityBlacklist ?? []);
  const all = [
    ...(activities ?? []).filter((a) => !homebrewIds.has(a.id)).map((a) => ({ a, builtin: true })),
    ...homebrew.map((a) => ({ a, builtin: false })),
  ].filter(({ a }) => !blacklist.has(a.id));

  const built = [];
  for (const { a, builtin } of all) {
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
      mods: activityMods(kingdom, a, base, scoped),
      outcomes: Object.fromEntries(OUTCOMES.map((o) => [o, buildOutcome(a[o], localize, builtin)])),
    });
  }

  const skipped = skippedModifiers(kingdom);
  if (settings.automateStats === true) skipped.push('Ability scores and skill ranks: ability scores taken as stored');

  const ws = kingdom.workSites ?? {};
  const now = kingdom.commodities?.now ?? {};
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o?.[k] ?? 0]));
  const rv = (r) => ({ value: r?.value ?? 0, threshold: r?.threshold ?? 10, penalty: r?.penalty ?? 0 });

  return {
    name: kingdom.name,
    level: kingdom.level,
    controlDC: ctrl,
    size: kingdom.size,
    unrest: kingdom.unrest ?? 0,
    fame: { now: kingdom.fame?.now ?? 0, next: kingdom.fame?.next ?? 0, type: kingdom.fame?.type ?? 'famous' },
    resourcePoints: { now: kingdom.resourcePoints?.now ?? 0, next: kingdom.resourcePoints?.next ?? 0 },
    resourceDice: { now: kingdom.resourceDice?.now ?? 0, next: kingdom.resourceDice?.next ?? 0 },
    resourceDie: band.die,
    resourceDiceCount: 4 + (kingdom.level ?? 1) + (kingdom.resourceDice?.now ?? 0),
    consumption: {
      armies: kingdom.consumption?.armies ?? 0,
      now: kingdom.consumption?.now ?? 0,
      next: kingdom.consumption?.next ?? 0,
    },
    commodities: pick(now, ['food', 'lumber', 'luxuries', 'ore', 'stone']),
    storage: band.storage,
    worksites: {
      food: ws.farmlands?.quantity ?? 0,
      lumber: ws.lumberCamps?.quantity ?? 0,
      luxuries: ws.luxurySources?.quantity ?? 0,
      ore: ws.mines?.quantity ?? 0,
      stone: ws.quarries?.quantity ?? 0,
    },
    ruin: {
      corruption: rv(kingdom.ruin?.corruption),
      crime: rv(kingdom.ruin?.crime),
      decay: rv(kingdom.ruin?.decay),
      strife: rv(kingdom.ruin?.strife),
    },
    leaders: Object.fromEntries(
      LEADERS.map((l) => [l, {
        vacant: isLeaderVacant(kingdom, l),
        invested: kingdom.leaders?.[l]?.invested === true,
        uuid: kingdom.leaders?.[l]?.uuid ?? null,
      }]),
    ),
    skills: skillModifiers(kingdom),
    skipped,
    groups: (kingdom.groups ?? []).map((g) => ({ name: g.name, negotiationDC: g.negotiationDC })),
    eventDC: Math.max(1, (settings.eventDc ?? 16) - (kingdom.turnsWithoutEvent ?? 0) * (settings.eventDcStep ?? 5)),
    unrestIncrease: unrestIncrease(kingdom),
    creativeSolutions: kingdom.creativeSolutions ?? 0,
    supernaturalSolutions: kingdom.supernaturalSolutions ?? 0,
    activities: built,
    events: events ?? [],
  };
}
