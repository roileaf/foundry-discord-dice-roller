// The kingdom turn tracker: a pure summary of this turn's kingdom rolls, shown as one embed per turn.
import { eventTitle } from './kingdom.js';

const COMMERCE = [
  ['collect-taxes', 'Collect Taxes'],
  ['improve-lifestyle', 'Improve Lifestyle'],
  ['trade-commodities', 'Trade Commodities'],
];
const LEADER_ORDER = ['ruler', 'counselor', 'emissary', 'general', 'magister', 'treasurer', 'viceroy', 'warden'];
const DEGREE_ICON = ['💀', '❌', '✅', '✨'];
const FIELD_MAX = 1024;
const FIELDS_MAX = 25;
const DESCRIPTION_MAX = 4096;

const roleLabel = (role) => role.charAt(0).toUpperCase() + role.slice(1);
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
// a secret roll's result stays hidden until the GM reveals it
const outcomeIcon = (roll) => roll.secret && !roll.revealed ? '🤫' : (Number.isInteger(roll.degree) && DEGREE_ICON[roll.degree]) || '⏳';

/**
 * The rolls of the turn to show: those after the last End Turn, or, when End Turn is the latest
 * kingdom roll, the turn it closed. `since` is the id of the roll the turn starts after (its identity).
 */
export function turnRolls(rolls) {
  const all = rolls.filter((r) => String(r.kind ?? '').startsWith('kingdom')).sort((a, b) => a.id - b.id);
  const ends = all.filter((r) => r.kind === 'kingdom-endturn');
  const lastEnd = ends.at(-1);
  if (lastEnd && all.at(-1) === lastEnd) {
    const since = ends.at(-2)?.id ?? 0;
    return { since, closed: true, rolls: all.filter((r) => r.id > since && r.id <= lastEnd.id) };
  }
  const since = lastEnd?.id ?? 0;
  return { since, closed: false, rolls: all.filter((r) => r.id > since) };
}

/** The tracker embed for a world's kingdom rolls (any order, any age). */
export function turnSummary(rolls, kingdom = {}) {
  const turn = turnRolls(rolls);
  const live = turn.rolls.filter((r) => !r.rerolled); // a Fame reroll replaces the roll it rerolled
  const titleOf = (r) => (kingdom.activities ?? []).find((a) => a.id === r.activityId)?.title ?? String(r.label ?? 'Activity').split(' · ')[0];
  const has = (kind) => live.some((r) => r.kind === kind);
  const tick = (done) => (done ? '✅' : '⏳');

  const commerceIds = new Set(COMMERCE.map(([id]) => id));
  const commerce = COMMERCE.map(([id, name]) => {
    const rolled = live.filter((r) => r.kind === 'kingdom' && r.activityId === id);
    return rolled.length ? `${rolled.map(outcomeIcon).join(' ')} ${name}` : `⏳ ${name}`;
  });

  const byLeader = new Map();
  for (const r of live.filter((x) => x.kind === 'kingdom' && !commerceIds.has(x.activityId))) {
    const key = r.leader ?? '';
    if (!byLeader.has(key)) byLeader.set(key, []);
    byLeader.get(key).push(r);
  }
  const leaderKeys = [...byLeader.keys()].sort((a, b) => {
    const ia = LEADER_ORDER.indexOf(a);
    const ib = LEADER_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const activityFields = leaderKeys.map((key) => {
    const name = key ? kingdom.leaders?.[key]?.name ?? byLeader.get(key).find((r) => r.leaderName)?.leaderName : null;
    const who = key ? (name ? `${roleLabel(key)}: ${name}` : roleLabel(key)) : 'No leader';
    return {
      name: clip(who, 256),
      value: clip(byLeader.get(key).map((r) => `${outcomeIcon(r)} ${titleOf(r)}`).join('\n'), FIELD_MAX),
      inline: true,
    };
  });

  const eventRoll = live.filter((r) => r.kind === 'kingdom-event').at(-1);
  const eventLine = !eventRoll ? '⏳ not rolled' : eventRoll.event ? `⚠️ happened: ${eventTitle(eventRoll.event)}` : '✅ rolled: no event';

  const description = [
    `${tick(has('kingdom-upkeep'))} Upkeep`,
    `${tick(has('kingdom-collect'))} Collect resources`,
    `Event: ${eventLine}`,
    `${tick(turn.closed)} End turn`,
  ].join('\n');

  const fields = [{ name: 'Commerce', value: commerce.join('\n'), inline: false }, ...activityFields];
  if (!activityFields.length) fields.push({ name: 'Activities', value: 'None yet', inline: false });
  return {
    title: `👑 ${kingdom.name ?? 'Kingdom'} · turn tracker`,
    description: clip(description, DESCRIPTION_MAX),
    color: turn.closed ? 0x57f287 : 0x5865f2,
    fields: fields.slice(0, FIELDS_MAX),
  };
}
