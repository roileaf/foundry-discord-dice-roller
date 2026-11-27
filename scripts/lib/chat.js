const MODULE_ID = 'pf2e-discord-roller';
const DEGREE_LABELS = ['Critical Failure', 'Failure', 'Success', 'Critical Success'];
const DEGREE_CLASSES = ['criticalFailure', 'failure', 'success', 'criticalSuccess'];
const KIND_LABELS = { check: 'Check', strike: 'Strike', spell: 'Spell Attack', damage: 'Damage', critical: 'Critical Damage', free: 'Roll' };

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const signed = (n) => (n < 0 ? `${n}` : `+${n}`);
const chip = (faces, value, extra = '') => `<span class="dr-die d${faces}${extra ? ` ${extra}` : ''}">${value}</span>`;
const mod = (n, extra = '') => `<span class="dr-mod${extra ? ` ${extra}` : ''}">${signed(n)}</span>`;

function d20Dice(roll) {
  const nat = roll.natural === 20 ? 'max' : roll.natural === 1 ? 'min' : '';
  let html = chip(20, roll.natural, nat) + mod(roll.baseMod ?? 0);
  if (roll.modifier) html += mod(roll.modifier, 'situational');
  return html;
}

function termsDice(terms) {
  return terms
    .map((t, i) => {
      if (t.type === 'number') return i === 0 && t.sign > 0 ? `<span class="dr-mod">${t.value}</span>` : mod(t.sign * t.value);
      const dice = t.results.map((v, j) => chip(t.faces, v, t.kept[j] ? '' : 'discarded')).join('');
      return (t.sign < 0 ? '<span class="dr-op">−</span>' : i ? '<span class="dr-op">+</span>' : '') + dice;
    })
    .join('');
}

/** Turn the bot's "2 * (1d8 [5] + 1) + 1d10 [7]" text into chips. Input is escaped first. */
function partDice(part) {
  const html = escapeHtml(part.text)
    .replace(/\*/g, '×')
    .replace(/\d*d(\d+)(?:k[hl]\d*)? \[([^\]]*)\]/g, (_, faces, list) =>
      list
        .split(', ')
        .map((v) => {
          const dropped = v.match(/^~~(\d+)~~$/);
          return dropped ? chip(faces, dropped[1], 'discarded') : chip(faces, v);
        })
        .join(''),
    );
  return `${html}${part.type ? ` <span class="dr-dmg-type">${escapeHtml(part.type)}</span>` : ''}`;
}

function diceHtml(roll) {
  if (roll.natural !== undefined && roll.baseMod !== undefined) return d20Dice(roll);
  if (roll.parts?.length) return roll.parts.map(partDice).join(' <span class="dr-op">+</span> ');
  return termsDice(roll.terms ?? []);
}

/** DC + degree block, or '' when neither is known. gmOnly marks it as visible to GMs only. */
export function outcomeHtml(roll, { gmOnly = false } = {}) {
  const hasDc = roll.dc !== undefined && roll.dc !== null;
  const hasDegree = roll.degree !== undefined && roll.degree !== null;
  if (!hasDc && !hasDegree) return '';
  const cls = ['dr-outcome', hasDegree ? DEGREE_CLASSES[roll.degree] : 'pending', gmOnly ? 'dr-gm-outcome' : ''].filter(Boolean).join(' ');
  const icon = gmOnly ? '<i class="fa-solid fa-eye-slash" data-tooltip="GM only"></i>' : '';
  const dc = hasDc ? `<span class="dr-dc">DC ${escapeHtml(roll.dc)}</span>` : '';
  const degree = hasDegree ? `<span class="dr-degree">${DEGREE_LABELS[roll.degree]}</span>` : '';
  return `<div class="${cls}">${icon}${dc}${degree}</div>`;
}

/**
 * Chat message flavor + content for an imported Discord roll. Pure; no Foundry globals.
 * showOutcome:false leaves DC/degree out (players must not see them; GMs get them via a render hook).
 */
export function rollChatData(roll, actorName, { formatDate = (iso) => new Date(iso).toLocaleString(), showOutcome = true } = {}) {
  const tags = [];
  if (roll.secret) tags.push('<span class="dr-tag secret">Secret</span>');
  if (roll.modifier) tags.push(`<span class="dr-tag">Situational ${signed(roll.modifier)}</span>`);
  const content = [
    `<div class="discord-roller-chat">`,
    `<header class="dr-header"><i class="fa-brands fa-discord"></i><h3>${escapeHtml(roll.label)}</h3><span class="dr-kind">${KIND_LABELS[roll.kind] ?? 'Roll'}</span></header>`,
    `<div class="dr-dice">${diceHtml(roll)}</div>`,
    `<div class="dr-total">${escapeHtml(roll.total)}</div>`,
    showOutcome ? outcomeHtml(roll) : '',
    tags.length ? `<div class="dr-tags">${tags.join('')}</div>` : '',
    `</div>`,
  ].join('');
  return { flavor: `Rolled in Discord · ${escapeHtml(formatDate(roll.at))}`, content };
}

/** Find an already-imported chat message for a roll id. */
export function findExisting(messages, rollId) {
  for (const m of messages) if (m.flags?.[MODULE_ID]?.rollId === rollId) return m;
  return undefined;
}
