// Pure kingdom-turn logic for the PF2e Kingmaker Tools snapshot (see scripts/lib/kingdom.js).
import { rollFormula } from './dice.js';
import { judge, penalty } from './rules.js';

export const DEGREE_KEYS = ['criticalFailure', 'failure', 'success', 'criticalSuccess'];

const both = (path) => ({ now: path, next: path });
const commodity = (name) => ({ now: `commodities.now.${name}`, next: `commodities.next.${name}` });
const ruin = (name) => both(`ruin.${name}.value`);

/** Kingmaker token resource -> flag path to change this turn (now) or next turn (next). */
export const RESOURCE_PATHS = {
  Unrest: both('unrest'),
  Decay: ruin('decay'),
  Corruption: ruin('corruption'),
  Crime: ruin('crime'),
  Strife: ruin('strife'),
  ResourcePoints: { now: 'resourcePoints.now', next: 'resourcePoints.next' },
  ResourceDice: { now: 'resourceDice.now', next: 'resourceDice.next' },
  Fame: { now: 'fame.now', next: 'fame.next' },
  Infamy: { now: 'fame.now', next: 'fame.next' },
  Food: commodity('food'),
  Lumber: commodity('lumber'),
  Luxuries: commodity('luxuries'),
  Ore: commodity('ore'),
  Stone: commodity('stone'),
  CreativeSolution: both('creativeSolutions'),
  CreativeSolutions: both('creativeSolutions'),
  SupernaturalSolution: both('supernaturalSolutions'),
  SupernaturalSolutions: both('supernaturalSolutions'),
};

const SHORT = { ResourcePoints: 'RP', ResourceDice: 'RD', CreativeSolution: 'Creative Solution', SupernaturalSolution: 'Supernatural Solution' };
const words = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const resourceName = (r) => SHORT[r] ?? words(r);
const num = (value) => ({ type: 'number', value: Math.abs(value), sign: value < 0 ? -1 : 1 });
const find = (kingdom, id) => (kingdom.activities ?? []).find((a) => a.id === id);

export function activityChoices(kingdom, query = '') {
  const q = String(query ?? '').trim().toLowerCase();
  return (kingdom.activities ?? [])
    .filter((a) => !q || a.title.toLowerCase().includes(q) || a.id.toLowerCase().includes(q))
    .slice(0, 25)
    .map((a) => ({ name: a.title, value: a.id }));
}

export function skillChoices(kingdom, activityId) {
  const act = find(kingdom, activityId);
  if (!act) return [];
  return Object.entries(act.skills ?? {})
    .filter(([skill, min]) => kingdom.skills?.[skill] && kingdom.skills[skill].rank >= min)
    .map(([skill]) => ({ name: `${cap(skill)} (${penalty(kingdom.skills[skill].mod)})`, value: skill }));
}

function resolveDc(act, kingdom, groupIndex) {
  if (typeof act.dc === 'number') return act.dc;
  const adjust = act.dcAdjustment ?? 0;
  if (act.dc === 'negotiation' || act.dc === 'negotiationOrControl') {
    const group = groupIndex === null || groupIndex === undefined ? null : kingdom.groups?.[groupIndex];
    if (!group) return null;
    const base = act.dc === 'negotiation' ? group.negotiationDC : Math.max(kingdom.controlDC ?? 0, group.negotiationDC);
    return base + adjust;
  }
  return null;
}

export function kingdomRoll(kingdom, activityId, skill, { modifier = 0, groupIndex = null, leader = null, rng = Math.random } = {}) {
  const act = find(kingdom, activityId);
  if (!act) throw new Error('bad-activity');
  const sk = kingdom.skills?.[skill];
  if (!sk && !(skill in (act.skills ?? {}))) throw new Error('bad-skill');
  const extra = Number(modifier) || 0;
  const leaderBonus = act.phase === 'leadership' && leader ? (kingdom.leaderMods?.[leader] ?? 0) : 0;
  const mod = (sk?.mod ?? 0) + (act.mods?.[skill] ?? 0) + leaderBonus + extra;
  const d20 = rollFormula('1d20', rng);
  const natural = d20.terms[0].results[0];
  const partial = {
    kind: 'kingdom',
    rule: 'pf2e-degrees',
    key: `kingdom:${act.id}:${skill}`,
    label: `${act.title} (${cap(skill)})`,
    activityId: act.id,
    skill,
    mod,
    natural,
    total: natural + mod,
    formula: `1d20${mod ? (mod < 0 ? `-${Math.abs(mod)}` : `+${mod}`) : ''}`,
    terms: [d20.terms[0], num(mod)],
    modifier: extra,
    ...(leaderBonus ? { leaderBonus } : {}),
    ...(kingdom.settlement?.name ? { settlement: kingdom.settlement.name } : {}),
    fortune: Boolean(act.fortune),
    oncePerRound: Boolean(act.oncePerRound),
    outcomes: act.outcomes,
    ...(act.costs?.length ? { costs: act.costs } : {}),
    needs: 'dc',
  };
  if (natural === 20) partial.publicResult = 'Natural 20!';
  else if (natural === 1) partial.publicResult = 'Natural 1!';
  const dc = resolveDc(act, kingdom, groupIndex);
  if (dc !== null) {
    Object.assign(partial, { dc, presetDc: true, needs: null }, judge(partial, dc));
  }
  return partial;
}

/**
 * The effects of a roll: the activity's costs first (tagged cost, whatever the degree, so their indices
 * never move), then the outcome's parsed token effects, then its modifiers as addModifier ops.
 */
export function effectsOf(roll) {
  if (roll.effects) return roll.effects;
  const costs = (roll.costs ?? []).map((c) => ({ ...c, cost: true }));
  const outcome = roll.outcomes?.[DEGREE_KEYS[roll.degree]];
  if (!outcome) return costs;
  return [
    ...costs,
    ...(outcome.effects ?? []),
    ...(outcome.modifiers ?? []).map(({ modifier, label }) => ({ label, ops: [{ op: 'addModifier', modifier }] })),
  ];
}

/** Does the judged outcome say "choose one" without splitting into options? */
export const possibleChoiceOf = (roll) => !roll.effects && !!roll.outcomes?.[DEGREE_KEYS[roll.degree]]?.possibleChoice;

/** A kingdom effect the bot can't turn into ops: the GM applies it in Foundry. */
export function manualEffect(effect) {
  return !!effect.manual || (!effect.ops && effect.resource !== 'RolledResourceDice' && !RESOURCE_PATHS[effect.resource]);
}

const SENT = ['queued', 'applied'];
// states that mean an option was picked (a failed effect was still sent; 'chosen' marks a manual one)
const PICKED = ['queued', 'applied', 'failed', 'chosen'];

/** The choice groups of a roll's effects, in order: [{group, options: [{option, idxs}]}]. */
export function choiceGroups(effects) {
  const groups = [];
  effects.forEach((e, idx) => {
    if (!e.choice) return;
    let g = groups.find((x) => x.group === e.choice.group);
    if (!g) groups.push((g = { group: e.choice.group, options: [] }));
    let o = g.options.find((x) => x.option === e.choice.option);
    if (!o) g.options.push((o = { option: e.choice.option, idxs: [] }));
    o.idxs.push(idx);
  });
  return groups;
}

/** The option picked in a choice group, or null while it is undecided. */
export function chosenOption(effects, states, group) {
  const idx = effects.findIndex((e, n) => e.choice?.group === group && PICKED.includes(states?.[n]?.state));
  return idx < 0 ? null : effects[idx].choice.option;
}

/**
 * Indices of the effects Apply may queue: not manual, not sent yet, and outside choice groups
 * (an effect of the picked option only to retry a failed one). Apply all passes `skipCosts` and
 * `skipMaybeChoice`: costs are press-only, since Kingmaker Tools never deducts them and the table may have
 * paid in Foundry; maybeChoice effects (the alternatives of a "choose one" that didn't split) too.
 */
export function applicableEffects(effects, states, { skipCosts = false, skipMaybeChoice = false } = {}) {
  return effects
    .map((effect, idx) => ({ effect, idx, state: states?.[idx]?.state }))
    .filter(({ effect, state }) => !manualEffect(effect) && !SENT.includes(state) && state !== 'notChosen')
    .filter(({ effect }) => !(skipCosts && effect.cost))
    .filter(({ effect }) => !(skipMaybeChoice && effect.maybeChoice))
    .filter(({ effect, state }) => !effect.choice || (state === 'failed' && chosenOption(effects, states, effect.choice.group) === effect.choice.option))
    .map(({ idx }) => idx);
}

/** "Cost", "Cost (Mountains)", "Cost option 2", "Option 1" or '' : what an effect line and its button start with. */
export function effectTag(effect) {
  const parts = [];
  if (effect.cost) parts.push('Cost');
  if (effect.choice && !effect.situation) parts.push(`option ${effect.choice.option}`);
  if (effect.situation) parts.push(`(${effect.situation})`);
  return cap(parts.join(' '));
}

const rollAmount = (amount, rng) => (typeof amount === 'number' ? amount : rollFormula(String(amount), rng).total);

/** Turn an effect into concrete ops (rolling dice amounts) and a display label. */
export function effectOps(effect, kingdom, rng = Math.random) {
  if (effect.manual) throw new Error('manual-effect');
  if (effect.ops) return { ops: effect.ops, label: effect.label };
  const sign = effect.sign === -1 ? -1 : 1;
  const verb = sign > 0 ? 'gain' : 'lose';
  const when = effect.nextTurn ? 'next' : 'now';

  if (effect.resource === 'RolledResourceDice') {
    const count = rollAmount(effect.amount, rng);
    const roll = rollFormula(`${count}${kingdom.resourceDie}`, rng);
    // "… and also increase your Crime by an equal amount"
    const also = effect.also ? RESOURCE_PATHS[effect.also] : null;
    return {
      ops: [{ path: `resourcePoints.${when}`, delta: sign * roll.total }, ...(also ? [{ path: also[when], delta: roll.total }] : [])],
      label: `${verb} ${count} resource ${count === 1 ? 'die' : 'dice'} → ${roll.total} RP${also ? ` and ${roll.total} ${effect.also}` : ''}`,
    };
  }
  const paths = RESOURCE_PATHS[effect.resource];
  if (!paths) throw new Error('manual-effect');
  const total = rollAmount(effect.amount, rng);
  const dice = typeof effect.amount !== 'number';
  const label = `${verb} ${effect.amount} ${resourceName(effect.resource)}${effect.nextTurn ? ' next turn' : ''}${dice ? ` → ${total}` : ''}`;
  return { ops: [{ path: paths[when], delta: sign * total }], label };
}

/** Food the kingdom eats this turn: Kingmaker Tools' consumption total (older snapshots: now + armies). */
function consumptionTotal(kingdom) {
  const c = kingdom.consumption ?? {};
  return typeof c.total === 'number' ? c.total : (c.now ?? 0) + (c.armies ?? 0);
}

/** "(+ settlements)" when part of the consumption couldn't be computed. */
function consumptionExtra(kingdom) {
  const unknown = kingdom.consumption?.unknown ?? [];
  if (!unknown.length) return '';
  const parts = [...new Set(unknown.map((u) => (/^Settlement/.test(u) ? 'settlements' : 'modifiers')))];
  return ` (+ ${parts.join(', ')})`;
}

export function statusLines(kingdom) {
  const rd = kingdom.resourceDice ?? {};
  const c = kingdom.commodities ?? {};
  // storage is per commodity (older snapshots: one number for all)
  const cap_ = (name) => (typeof kingdom.storage === 'number' ? kingdom.storage : kingdom.storage?.[name]);
  const stock = (name) => (cap_(name) === undefined ? `${c[name] ?? 0}` : `${c[name] ?? 0}/${cap_(name)}`);
  const consumption = `${consumptionTotal(kingdom)} consumed${consumptionExtra(kingdom)}`;
  return [
    ...(kingdom.settlement?.name ? [`Settlement: ${kingdom.settlement.name} (${kingdom.settlement.type})`] : []),
    `${kingdom.name ?? 'Kingdom'} · level ${kingdom.level} · size ${kingdom.size ?? 0} · Control DC ${kingdom.controlDC}`,
    `Unrest ${kingdom.unrest} · Fame ${kingdom.fame?.now ?? 0}`,
    `Resource Points ${kingdom.resourcePoints?.now ?? 0} (next ${kingdom.resourcePoints?.next ?? 0}) · Resource Dice ${rd.now ?? 0} (next ${rd.next ?? 0})`,
    `Food ${stock('food')} · ${consumption} · Lumber ${stock('lumber')} · Luxuries ${stock('luxuries')} · Ore ${stock('ore')} · Stone ${stock('stone')}`,
    `Ruin: Corruption ${kingdom.ruin?.corruption?.value ?? 0}, Crime ${kingdom.ruin?.crime?.value ?? 0}, Decay ${kingdom.ruin?.decay?.value ?? 0}, Strife ${kingdom.ruin?.strife?.value ?? 0}`,
  ];
}

/** What `/kingdom` can't apply in v1, whatever the kingdom. */
export const NOT_APPLIED = ['Feat and feature modifiers', 'Leadership-modifier mode', 'Army penalties'];

/** The fixed v1 list plus the module's skipped notes, one per line, within a 1024-char embed field. */
export function notAppliedText(kingdom, max = 1024) {
  const lines = [...NOT_APPLIED, ...(kingdom.skipped ?? [])].map((l) => `• ${l}`);
  const tail = (rest) => (rest ? `\n… and ${rest} more` : '');
  const out = [];
  for (const line of lines) {
    const candidate = [...out, line];
    if (candidate.join('\n').length + tail(lines.length - candidate.length).length > max) break;
    out.push(line);
  }
  return `${out.join('\n')}${tail(lines.length - out.length)}`;
}

// Kingmaker Tools' collectResources gains RP, lumber, luxuries, ore and stone: no food.
const WORKSITE_ORDER = ['lumber', 'luxuries', 'ore', 'stone'];
const notesOf = (list) => (list?.length ? { notes: [...list] } : {});

export function collectPartial(kingdom, rng = Math.random) {
  const count = kingdom.resourceDiceCount ?? 0;
  const roll = rollFormula(`${count}${kingdom.resourceDie}`, rng);
  const ops = [{ path: 'resourcePoints.now', delta: roll.total }];
  const gained = [];
  for (const name of WORKSITE_ORDER) {
    const qty = kingdom.worksites?.[name] ?? 0;
    if (qty > 0) {
      ops.push({ path: `commodities.now.${name}`, delta: qty });
      gained.push(`${qty} ${name}`);
    }
  }
  ops.push({ path: 'resourceDice.now', set: 0 });
  return {
    kind: 'kingdom-collect',
    rule: 'total',
    key: 'kingdom:collect',
    label: 'Collect Resources',
    formula: `${count}${kingdom.resourceDie}`,
    terms: roll.terms,
    total: roll.total,
    needs: null,
    effects: [{ label: `gain ${roll.total} RP${gained.length ? `, ${gained.join(', ')}` : ''}`, ops }],
    ...notesOf(kingdom.collectUnknown),
  };
}

export function upkeepPartial(kingdom) {
  const effects = [];
  const increase = kingdom.unrestIncrease?.total ?? 0;
  if (increase > 0) effects.push({ resource: 'Unrest', amount: increase, sign: 1, nextTurn: false, label: `gain ${increase} Unrest (unrest increase)` });
  const food = kingdom.commodities?.food ?? 0;
  const needed = consumptionTotal(kingdom);
  const pay = Math.min(food, needed);
  if (pay > 0) effects.push({ label: `pay ${pay} Food`, ops: [{ path: 'commodities.now.food', delta: -pay }] });
  if (needed > food) effects.push({ resource: 'Unrest', amount: '1d4', sign: 1, nextTurn: false, label: 'food shortfall: gain 1d4 Unrest' });
  return { kind: 'kingdom-upkeep', rule: 'info', key: 'kingdom:upkeep', label: 'Pay Consumption', needs: null, effects, ...notesOf(kingdom.consumption?.unknown) };
}

export function eventPartial(kingdom, rng = Math.random) {
  const d20 = rollFormula('1d20', rng);
  const natural = d20.terms[0].results[0];
  const dc = kingdom.eventDC;
  const base = {
    kind: 'kingdom-event',
    rule: 'flat',
    key: 'kingdom:event',
    label: 'Kingdom Event',
    natural,
    total: natural,
    dc,
    formula: '1d20',
    terms: d20.terms,
    needs: null,
  };
  if (natural < dc) {
    return { ...base, publicResult: `No event (${natural} vs DC ${dc})`, effects: [{ label: 'no event', ops: [{ path: 'turnsWithoutEvent', delta: 1 }] }] };
  }
  const events = kingdom.events ?? [];
  const event = events.length ? events[Math.floor(rng() * events.length)] : null;
  const title = event ? eventTitle(event) : '';
  return {
    ...base,
    publicResult: `Event!${title ? ` ${title}` : ''} (${natural} vs DC ${dc})`,
    ...(event ? { event } : {}),
    effects: [{ label: title ? `event: ${title}` : 'event', ops: [{ path: 'turnsWithoutEvent', set: 0 }] }],
  };
}

export const eventTitle = (event) => event.title ?? event.name ?? 'Event';

/**
 * A check against a kingdom event's stage: DC = Control DC + the event's modifier. The modifier adds the
 * event's own modifiers, the settlement's structure event bonus and, for the stage's leader, the leader bonus.
 */
export function eventRoll(kingdom, eventId, skill, { stage = 0, leader = null, modifier = 0, rng = Math.random } = {}) {
  const event = (kingdom.events ?? []).find((e) => e.id === eventId);
  if (!event) throw new Error('bad-event');
  const st = event.stages?.[stage];
  if (!st) throw new Error('bad-stage');
  if (!(st.skills ?? []).includes(skill)) throw new Error('bad-skill');
  const extra = Number(modifier) || 0;
  const structureBonus = kingdom.eventBonuses?.structure ?? 0;
  const leaderBonus = leader && leader === st.leader ? (kingdom.eventBonuses?.leader ?? 0) : 0;
  const mod = (kingdom.skills?.[skill]?.mod ?? 0) + (event.mods?.[skill] ?? 0) + structureBonus + leaderBonus + extra;
  const d20 = rollFormula('1d20', rng);
  const natural = d20.terms[0].results[0];
  const stageCount = event.stages.length;
  const dc = (kingdom.controlDC ?? 0) + (event.modifier ?? 0);
  const partial = {
    kind: 'kingdom-eventcheck',
    rule: 'pf2e-degrees',
    key: `kingdom:event:${event.id}:${skill}`,
    label: `${eventTitle(event)}${stageCount > 1 ? ` · stage ${stage + 1}/${stageCount}` : ''} (${cap(skill)})`,
    eventId: event.id,
    eventTitle: eventTitle(event),
    stage,
    stageCount,
    stageLeader: st.leader ?? null,
    continuous: !!event.continuous,
    resolvedOn: [...(event.resolvedOn ?? [])],
    skill,
    mod,
    natural,
    total: natural + mod,
    formula: `1d20${mod ? (mod < 0 ? `-${Math.abs(mod)}` : `+${mod}`) : ''}`,
    terms: [d20.terms[0], num(mod)],
    modifier: extra,
    ...(structureBonus ? { structureBonus } : {}),
    ...(leaderBonus ? { leaderBonus } : {}),
    outcomes: st.outcomes,
    dc,
    presetDc: true,
    needs: null,
  };
  if (natural === 20) partial.publicResult = 'Natural 20!';
  else if (natural === 1) partial.publicResult = 'Natural 1!';
  return Object.assign(partial, judge(partial, dc));
}

/**
 * What a judged check of an ongoing event can do next: go to the next stage when there is one; on the last
 * stage, resolve the event when the degree is in resolvedOn or the event isn't continuous (Kingmaker Tools' rule).
 */
export function eventCheckSteps(roll) {
  const judged = roll.degree !== undefined && roll.degree !== null;
  if (roll.kind !== 'kingdom-eventcheck' || !roll.ongoing || !judged) return { next: false, resolve: false };
  const last = roll.stage >= (roll.stageCount ?? 1) - 1;
  return { next: !last, resolve: last && (!roll.continuous || (roll.resolvedOn ?? []).includes(DEGREE_KEYS[roll.degree])) };
}

/** The event's stage skills the kingdom can use, with the modifier before leader and situational bonuses. */
export function eventSkillChoices(kingdom, eventId, stage = 0) {
  const event = (kingdom.events ?? []).find((e) => e.id === eventId);
  const st = event?.stages?.[stage];
  if (!st) return [];
  return (st.skills ?? []).slice(0, 25).map((skill) => {
    const mod = (kingdom.skills?.[skill]?.mod ?? 0) + (event.mods?.[skill] ?? 0) + (kingdom.eventBonuses?.structure ?? 0);
    return { name: `${cap(skill)} (${penalty(mod)})`, value: skill };
  });
}

export function endTurnPartial() {
  return { kind: 'kingdom-endturn', rule: 'info', key: 'kingdom:endturn', label: 'End Turn', needs: null, effects: [{ label: 'End the turn', ops: [{ op: 'endTurn' }] }] };
}
