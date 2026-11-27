import { DEGREE_LABELS } from './degree.js';

const COLOR_NEUTRAL = 0x5865f2;
const DEGREE_COLORS = [0xb3261e, 0xe8710a, 0x1e8e3e, 0x0b8043];
const STALE_DAYS = 14;

const signed = (n) => (n < 0 ? `- ${Math.abs(n)}` : `+ ${n}`);

function termText(t) {
  if (t.type === 'number') return String(t.value);
  const name = `${t.count}d${t.faces}${t.mod ? `${t.mod}${t.modCount}` : ''}`;
  const dice = t.results.map((v, i) => (t.kept[i] ? String(v) : `~~${v}~~`)).join(', ');
  return `${name} [${dice}]`;
}

/** Human-readable roll breakdown, e.g. "1d20 [14] + 12 = **26**". */
export function breakdown(roll) {
  if (roll.natural !== undefined) {
    let s = `1d20 [${roll.natural}] ${signed(roll.baseMod ?? 0)}`;
    if (roll.modifier) s += ` ${signed(roll.modifier)} (situational)`;
    return `${s} = **${roll.total}**`;
  }
  if (roll.parts?.length) {
    return `${roll.parts.map((p) => `${p.text}${p.type ? ` ${p.type}` : ''}`).join(' + ')} = **${roll.total}**`;
  }
  const parts = roll.terms.map((t, i) => {
    const text = termText(t);
    if (i === 0) return t.sign < 0 ? `-${text}` : text;
    return `${t.sign < 0 ? '-' : '+'} ${text}`;
  });
  return `${parts.join(' ')} = **${roll.total}**`;
}

function title(roll, actor, userName) {
  return `${actor?.name ?? userName ?? 'Someone'} — ${roll.label}`;
}

function natNote(roll) {
  if (roll.natural === 20) return '\nNatural 20!';
  if (roll.natural === 1) return '\nNatural 1!';
  return '';
}

function footerText(ageDays) {
  if (ageDays > STALE_DAYS) return `⚠️ Stats are ${ageDays} days old — ask your GM to open Foundry`;
  if (ageDays === 0) return 'Stats synced today';
  return `Stats synced ${ageDays} ${ageDays === 1 ? 'day' : 'days'} ago`;
}

/** Public embed. Never includes DC or degree. */
export function publicRollEmbed(roll, actor, ageDays, { userName } = {}) {
  const embed = { title: title(roll, actor, userName), description: breakdown(roll) + natNote(roll), color: COLOR_NEUTRAL };
  if (actor?.img && /^https?:\/\//.test(actor.img)) embed.thumbnail = { url: actor.img };
  if (ageDays !== null && ageDays !== undefined) embed.footer = { text: footerText(ageDays) };
  return embed;
}

/** Private embed for GMs, with DC and outcome when known. */
export function gmDmEmbed(roll, actor, messageUrl, { userName } = {}) {
  const hasDegree = roll.degree !== undefined && roll.degree !== null;
  const embed = {
    title: title(roll, actor, userName),
    description: breakdown(roll) + natNote(roll),
    color: hasDegree ? DEGREE_COLORS[roll.degree] : COLOR_NEUTRAL,
    fields: [],
  };
  if (roll.natural !== undefined) {
    embed.fields.push({ name: 'DC', value: roll.dc !== undefined && roll.dc !== null ? String(roll.dc) : 'not set', inline: true });
    embed.fields.push({ name: 'Outcome', value: hasDegree ? DEGREE_LABELS[roll.degree] : '—', inline: true });
  }
  if (roll.secret) embed.fields.push({ name: 'Secret', value: 'Yes — the player did not see the result', inline: true });
  if (roll.revealed) embed.fields.push({ name: 'Revealed', value: 'Outcome posted in thread', inline: true });
  if (messageUrl) embed.url = messageUrl;
  return embed;
}

export function revealText(roll) {
  return `Outcome: ${DEGREE_LABELS[roll.degree]}`;
}
