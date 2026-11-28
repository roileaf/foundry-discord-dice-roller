const MODULE_ID = 'discord-roller';
const LEGACY_ID = 'pf2e-discord-roller'; // module id before the rename; old chat cards still carry it

/** This module's flags on a chat message, from either the current or the pre-rename id. */
export function rollFlags(message) {
  return message?.flags?.[MODULE_ID] ?? message?.flags?.[LEGACY_ID] ?? null;
}
const DEGREE_LABELS = ['Critical Failure', 'Failure', 'Success', 'Critical Success'];
const DEGREE_CLASSES = ['criticalFailure', 'failure', 'success', 'criticalSuccess'];
const MODE_LABELS = { advantage: 'Advantage', disadvantage: 'Disadvantage', edge: 'Edge', bane: 'Bane', 'double-edge': 'Double Edge', 'double-bane': 'Double Bane' };

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const signed = (n) => (n < 0 ? `${n}` : `+${n}`);
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const chip = (faces, value, extra = '') => `<span class="dr-die d${faces}${extra ? ` ${extra}` : ''}">${value}</span>`;
const mod = (n, extra = '') => `<span class="dr-mod${extra ? ` ${extra}` : ''}">${signed(n)}</span>`;
const OP_PLUS = '<span class="dr-op">+</span>';
const OP_MINUS = '<span class="dr-op">−</span>';

function modsHtml(roll, edge = 0) {
  let html = roll.baseMod ? mod(roll.baseMod) : '';
  if (edge) html += mod(edge, 'edge');
  if (roll.modifier) html += mod(roll.modifier, 'situational');
  return html;
}

function d20Dice(roll) {
  const nat = roll.natural === 20 ? 'max' : roll.natural === 1 ? 'min' : '';
  if (roll.d20s) {
    const kept = roll.terms?.[0]?.kept ?? roll.d20s.map((v) => v === roll.natural);
    return roll.d20s.map((v, i) => chip(20, v, kept[i] ? nat : 'discarded')).join('') + modsHtml(roll);
  }
  return chip(20, roll.natural, nat) + (roll.baseMod === undefined ? '' : modsHtml(roll) || mod(roll.baseMod));
}

function d10Dice(roll) {
  const edge = roll.mode === 'edge' ? 2 : roll.mode === 'bane' ? -2 : 0;
  return roll.d10s.map((v) => chip(10, v)).join('') + modsHtml(roll, edge);
}

function termsDice(terms) {
  return terms
    .map((t, i) => {
      if (t.type === 'number') {
        if (!t.value && i > 0) return '';
        return i === 0 && t.sign > 0 ? `<span class="dr-mod">${t.value}</span>` : mod(t.sign * t.value);
      }
      const extra = t.hope ? 'hope' : t.fear ? 'fear' : '';
      const dice = t.results.map((v, j) => chip(t.faces, v, t.kept?.[j] === false ? 'discarded' : extra)).join('');
      return (t.sign < 0 ? OP_MINUS : i ? OP_PLUS : '') + dice;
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
  if (roll.parts?.length) return roll.parts.map(partDice).join(` ${OP_PLUS} `);
  if (roll.d10s) return d10Dice(roll);
  if (roll.hope !== undefined) return termsDice(roll.terms ?? []);
  if (roll.natural !== undefined && roll.baseMod !== undefined) return d20Dice(roll);
  return termsDice(roll.terms ?? []);
}

function kindLabel(roll) {
  if (roll.kind === 'damage') return 'Damage';
  if (roll.kind === 'critical') return 'Critical Damage';
  if (roll.kind === 'free') return 'Roll';
  if (String(roll.kind ?? '').startsWith('kingdom')) return 'Kingdom';
  return escapeHtml(roll.group ?? 'Roll');
}

/** Public result: Draw Steel tier badge + effect, or a plain result line. */
function resultHtml(roll) {
  if (!roll.publicResult) return '';
  if (roll.rule === 'ds-tiers' && roll.tier) {
    const [, effect] = String(roll.publicResult).split(' — ');
    const badge = `<div class="dr-tier tier-${roll.tier}">Tier ${roll.tier}${roll.critical ? ' · Critical' : ''}</div>`;
    return badge + (effect ? `<div class="dr-result">${escapeHtml(effect)}</div>` : '');
  }
  const cls = /Hope/.test(roll.publicResult) ? ' hope' : /Fear/.test(roll.publicResult) ? ' fear' : '';
  return `<div class="dr-result${cls}">${escapeHtml(roll.publicResult)}</div>`;
}

/** What the GM set: AC for attacks, Difficulty for Daggerheart, otherwise DC (matches the bot). */
export function targetLabel(roll) {
  if (roll.rule === 'duality' || roll.rule === 'duality-reaction') return 'Difficulty';
  if (roll.group === 'Attack') return 'AC';
  return 'DC';
}

/** DC/difficulty + outcome block, or '' when no outcome is known. gmOnly marks it as visible to GMs only. */
export function outcomeHtml(roll, { gmOnly = false } = {}) {
  const hasDegree = roll.degree !== undefined && roll.degree !== null;
  const outcome = roll.outcome ?? (hasDegree ? DEGREE_LABELS[roll.degree] : null);
  if (!outcome) return '';
  const cls = ['dr-outcome', hasDegree ? DEGREE_CLASSES[roll.degree] : 'pending', gmOnly ? 'dr-gm-outcome' : ''].filter(Boolean).join(' ');
  const icon = gmOnly ? '<i class="fa-solid fa-eye-slash" data-tooltip="GM only"></i>' : '';
  const target = roll.difficulty ? cap(roll.difficulty) : roll.dc !== undefined && roll.dc !== null ? `${targetLabel(roll)} ${escapeHtml(roll.dc)}` : '';
  return `<div class="${cls}">${icon}${target ? `<span class="dr-dc">${target}</span>` : ''}<span class="dr-degree">${escapeHtml(outcome)}</span></div>`;
}

/**
 * Chat message flavor + content for an imported Discord roll. Pure; no Foundry globals.
 * showOutcome:false leaves the GM-judged outcome out (players must not see it; GMs get it via a render hook).
 */
export function rollChatData(roll, actorName, { formatDate = (iso) => new Date(iso).toLocaleString(), showOutcome = true } = {}) {
  const tags = [];
  if (roll.secret) tags.push('<span class="dr-tag secret">Secret</span>');
  if (roll.variantLabel) tags.push(`<span class="dr-tag">${escapeHtml(roll.variantLabel)}</span>`);
  if (roll.mode) tags.push(`<span class="dr-tag">${MODE_LABELS[roll.mode] ?? escapeHtml(roll.mode)}</span>`);
  if (roll.modifier) tags.push(`<span class="dr-tag">Situational ${signed(roll.modifier)}</span>`);
  const content = [
    `<div class="discord-roller-chat">`,
    `<header class="dr-header"><i class="fa-brands fa-discord"></i><h3>${escapeHtml(roll.label)}</h3><span class="dr-kind">${kindLabel(roll)}</span></header>`,
    roll.total === null || roll.total === undefined ? '' : `<div class="dr-dice">${diceHtml(roll)}</div><div class="dr-total">${escapeHtml(roll.total)}</div>`,
    resultHtml(roll),
    showOutcome ? outcomeHtml(roll) : '',
    tags.length ? `<div class="dr-tags">${tags.join('')}</div>` : '',
    `</div>`,
  ].join('');
  return { flavor: `Rolled in Discord · ${escapeHtml(formatDate(roll.at))}`, content };
}

/** Find an already-imported chat message for a roll id. */
export function findExisting(messages, rollId) {
  for (const m of messages) if (rollFlags(m)?.rollId === rollId) return m;
  return undefined;
}
