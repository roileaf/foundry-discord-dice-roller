import { rollD20, rollFormula } from './dice.js';
import { degreeOf } from './degree.js';
import { getStat } from './actors.js';

function d20Roll(base, { modifier = 0, dc, rng }) {
  const extra = Number(modifier) || 0;
  const r = rollD20(base + extra, rng);
  const out = { formula: r.formula, terms: r.terms, total: r.total, natural: r.natural, baseMod: base, modifier: extra };
  if (dc !== undefined && dc !== null) {
    out.dc = Number(dc);
    out.degree = degreeOf(r.total, out.dc, r.natural);
  }
  return out;
}

export function checkRoll(actor, statKey, opts = {}) {
  const stat = getStat(actor, statKey);
  if (!stat) throw new Error('unknown-stat');
  return { kind: 'check', actorId: actor.actorId, stat: stat.key, label: stat.label, ...d20Roll(stat.mod, opts) };
}

function findStrike(actor, slug) {
  const strike = (actor.strikes ?? []).find((s) => s.slug === slug);
  if (!strike) throw new Error('unknown-strike');
  return strike;
}

export function strikeRoll(actor, strikeSlug, { map = 1, ...opts } = {}) {
  const strike = findStrike(actor, strikeSlug);
  const idx = Math.min(Math.max(1, Number(map) || 1), strike.attack.length) - 1;
  const label = idx === 0 ? `${strike.label} Strike` : `${strike.label} Strike (MAP ${idx + 1})`;
  return { kind: 'strike', actorId: actor.actorId, strikeSlug: strike.slug, label, ...d20Roll(strike.attack[idx], opts) };
}

const DAMAGE_TOKEN = /\d*d\d+(?:k[hl]\d*)?|\d+|[+-]|[a-z]+/gi;

/** Split a PF2e damage string like "(1d8 + 4) slashing + 1d6 fire" into [{formula, type}]. */
export function parseDamage(text) {
  const tokens = String(text ?? '').replace(/[(){}\[\],]/g, ' ').match(DAMAGE_TOKEN) ?? [];
  const parts = [];
  let current = null;
  let pendingSign = '';
  for (const tok of tokens) {
    if (tok === '+' || tok === '-') {
      if (current && !current.type) current.formula += tok;
      else pendingSign = tok === '-' ? '-' : '';
    } else if (/^[a-z]+$/i.test(tok) && !/^\d*d\d+/i.test(tok)) {
      if (!current) continue;
      current.type = current.type ? `${current.type} ${tok}` : tok;
    } else {
      if (!current || current.type) {
        current = { formula: pendingSign, type: '' };
        parts.push(current);
      }
      current.formula += tok;
      pendingSign = '';
    }
  }
  return parts.filter((p) => p.formula.replace(/[+-]/g, '')).map((p) => ({ formula: p.formula.replace(/[+-]+$/, ''), type: p.type }));
}

export function damageRoll(actor, strikeSlug, { critical = false, rng } = {}) {
  const strike = findStrike(actor, strikeSlug);
  const parts = parseDamage(critical ? strike.critDamage : strike.damage);
  if (!parts.length) throw new Error('no-damage');
  const rolled = parts.map((p) => ({ ...p, ...rollFormula(p.formula, rng) }));
  const types = rolled.map((p) => p.type).filter(Boolean);
  return {
    kind: critical ? 'critical' : 'damage',
    actorId: actor.actorId,
    strikeSlug: strike.slug,
    label: `${strike.label} ${critical ? 'Critical Damage' : 'Damage'}${types.length ? ` (${types.join(', ')})` : ''}`,
    formula: rolled.map((p) => p.formula).join('+'),
    terms: rolled.flatMap((p) => p.terms),
    parts: rolled.map(({ formula, type, total }) => ({ formula, type, total })),
    total: rolled.reduce((acc, p) => acc + p.total, 0),
  };
}

export function spellAttackRoll(actor, { entry, ...opts } = {}) {
  const entries = actor.spellcasting ?? [];
  if (!entries.length) throw new Error('no-spellcasting');
  const e = entry ? entries.find((x) => x.name === entry) : entries[0];
  if (!e) throw new Error('no-spellcasting');
  return { kind: 'spell', actorId: actor.actorId, label: `${e.name} Spell Attack`, ...d20Roll(e.attack, opts) };
}

export function freeRoll(formula, { rng } = {}) {
  const r = rollFormula(formula, rng);
  return { kind: 'free', label: r.formula, formula: r.formula, terms: r.terms, total: r.total };
}
