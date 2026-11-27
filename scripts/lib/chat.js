const MODULE_ID = 'pf2e-discord-roller';
const DEGREE_LABELS = ['Critical Failure', 'Failure', 'Success', 'Critical Success'];
const DEGREE_CLASSES = ['criticalFailure', 'failure', 'success', 'criticalSuccess'];

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function termHtml(t) {
  if (t.type === 'number') return String(t.value);
  const name = `${t.count}d${t.faces}${t.mod ? `${t.mod}${t.modCount}` : ''}`;
  const dice = t.results.map((v, i) => (t.kept[i] ? String(v) : `<s>${v}</s>`)).join(', ');
  return `${name} [${dice}]`;
}

function diceHtml(roll) {
  if (roll.natural !== undefined && roll.baseMod !== undefined) {
    const sign = (n) => (n < 0 ? `${n}` : `+${n}`);
    let s = `1d20 [${roll.natural}] ${sign(roll.baseMod)}`;
    if (roll.modifier) s += ` ${sign(roll.modifier)} situational`;
    return s;
  }
  if (roll.parts?.length) {
    return roll.parts.map((p) => `${escapeHtml(p.text).replace(/~~(\d+)~~/g, '<s>$1</s>')}${p.type ? ` ${escapeHtml(p.type)}` : ''}`).join(' + ');
  }
  return (roll.terms ?? [])
    .map((t, i) => (i === 0 ? (t.sign < 0 ? '-' : '') : t.sign < 0 ? ' - ' : ' + ') + termHtml(t))
    .join('');
}

/** "DC 20 · Success" line for a roll, or '' when neither is known. */
export function outcomeHtml(roll) {
  const meta = [];
  if (roll.dc !== undefined && roll.dc !== null) meta.push(`DC ${escapeHtml(roll.dc)}`);
  if (roll.degree !== undefined && roll.degree !== null) meta.push(`<span class="${DEGREE_CLASSES[roll.degree]}">${DEGREE_LABELS[roll.degree]}</span>`);
  return meta.join(' · ');
}

/**
 * Chat message flavor + content for an imported Discord roll. Pure; no Foundry globals.
 * showOutcome:false leaves DC/degree out (players must not see them; GMs get them via a render hook).
 */
export function rollChatData(roll, actorName, { formatDate = (iso) => new Date(iso).toLocaleString(), showOutcome = true } = {}) {
  const meta = [];
  const outcome = showOutcome ? outcomeHtml(roll) : '';
  if (outcome) meta.push(outcome);
  if (roll.secret) meta.push('Secret');
  const who = actorName ?? roll.userName;
  const content = [
    `<div class="discord-roller-chat">`,
    `<div class="dr-label"><strong>${escapeHtml(roll.label)}</strong>${who ? ` — ${escapeHtml(who)}` : ''}</div>`,
    `<div class="dr-dice">${diceHtml(roll)}</div>`,
    `<div class="dr-total">${escapeHtml(roll.total)}</div>`,
    meta.length ? `<div class="dr-meta">${meta.join(' · ')}</div>` : '',
    `</div>`,
  ].join('');
  return { flavor: `🎲 Rolled in Discord · ${escapeHtml(formatDate(roll.at))}`, content };
}

/** Find an already-imported chat message for a roll id. */
export function findExisting(messages, rollId) {
  for (const m of messages) if (m.flags?.[MODULE_ID]?.rollId === rollId) return m;
  return undefined;
}
