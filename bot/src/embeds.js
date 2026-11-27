import { DEGREE_LABELS } from './degree.js';

const COLOR_NEUTRAL = 0x5865f2; // Discord blurple
const COLOR_PENDING = 0x4f545c; // grey: GM hasn't set a DC yet
const COLOR_SECRET = 0x9b59b6; // purple
const DEGREE_COLORS = [0xb3261e, 0xe8710a, 0x1e8e3e, 0x0b8043];
const DEGREE_ICONS = ['💀', '❌', '✅', '💥'];
const KIND_ICONS = { check: '🎲', strike: '🗡️', spell: '✨', damage: '💥', critical: '💥', free: '🎲' };
const STALE_DAYS = 14;

const signed = (n) => (n < 0 ? `- ${Math.abs(n)}` : `+ ${n}`);
const hasDegree = (roll) => roll.degree !== undefined && roll.degree !== null;

function termText(t) {
  if (t.type === 'number') return String(t.value);
  const name = `${t.count}d${t.faces}${t.mod ? `${t.mod}${t.modCount}` : ''}`;
  const dice = t.results.map((v, i) => (t.kept[i] ? String(v) : `~~${v}~~`)).join(', ');
  return `${name} [${dice}]`;
}

/** The dice part of a roll without the total, e.g. "1d20 [14] + 12". */
export function expression(roll) {
  if (roll.natural !== undefined) {
    let s = `1d20 [${roll.natural}] ${signed(roll.baseMod ?? 0)}`;
    if (roll.modifier) s += ` ${signed(roll.modifier)} (situational)`;
    return s;
  }
  if (roll.parts?.length) return roll.parts.map((p) => `${p.text}${p.type ? ` ${p.type}` : ''}`).join(' + ');
  return roll.terms
    .map((t, i) => {
      const text = termText(t);
      if (i === 0) return t.sign < 0 ? `-${text}` : text;
      return `${t.sign < 0 ? '-' : '+'} ${text}`;
    })
    .join(' ');
}

/** Human-readable roll breakdown, e.g. "1d20 [14] + 12 = **26**". */
export function breakdown(roll) {
  return `${expression(roll)} = **${roll.total}**`;
}

function natLine(roll) {
  if (roll.natural === 20) return '\n🌟 **Natural 20!**';
  if (roll.natural === 1) return '\n💀 **Natural 1!**';
  return '';
}

function body(roll) {
  return `## ${roll.total}\n-# ${expression(roll)}${natLine(roll)}`;
}

function header(roll, actor, userName) {
  const author = { name: actor?.name ?? userName ?? 'Someone' };
  if (actor?.img && /^https?:\/\//.test(actor.img)) author.icon_url = actor.img;
  return { author, title: `${KIND_ICONS[roll.kind] ?? '🎲'} ${roll.label}` };
}

function footerText(ageDays) {
  if (ageDays > STALE_DAYS) return `⚠️ Stats are ${ageDays} days old — ask your GM to open Foundry`;
  if (ageDays === 0) return 'Stats synced today';
  return `Stats synced ${ageDays} ${ageDays === 1 ? 'day' : 'days'} ago`;
}

/** Public embed. Never includes DC or degree. */
export function publicRollEmbed(roll, actor, ageDays, { userName } = {}) {
  const embed = { ...header(roll, actor, userName), description: body(roll), color: COLOR_NEUTRAL };
  if (ageDays !== null && ageDays !== undefined) embed.footer = { text: footerText(ageDays) };
  if (roll.at) embed.timestamp = roll.at;
  return embed;
}

/** Private embed for GMs, with DC and outcome when known. */
export function gmDmEmbed(roll, actor, messageUrl, { userName } = {}) {
  const embed = {
    ...header(roll, actor, userName ?? roll.userName),
    description: body(roll),
    color: hasDegree(roll) ? DEGREE_COLORS[roll.degree] : roll.secret ? COLOR_SECRET : COLOR_PENDING,
    fields: [],
  };
  if (roll.natural !== undefined) {
    const dcKnown = roll.dc !== undefined && roll.dc !== null;
    embed.fields.push({ name: 'DC', value: dcKnown ? `**${roll.dc}**` : '❔ Not set', inline: true });
    embed.fields.push({
      name: 'Outcome',
      value: hasDegree(roll) ? `${DEGREE_ICONS[roll.degree]} **${DEGREE_LABELS[roll.degree]}**` : '⏳ Waiting for DC',
      inline: true,
    });
  }
  const footer = [];
  if (roll.secret) footer.push("🤫 Secret roll — the player didn't see this");
  if (roll.revealed) footer.push('📢 Outcome revealed in the thread');
  if (roll.userName) footer.push(`rolled by ${roll.userName}`);
  if (footer.length) embed.footer = { text: footer.join(' · ') };
  if (messageUrl) embed.url = messageUrl;
  if (roll.at) embed.timestamp = roll.at;
  return embed;
}

export function revealText(roll) {
  return `Outcome: ${DEGREE_LABELS[roll.degree]}`;
}
