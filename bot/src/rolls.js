import { rollD20, rollFormula, evaluateExpression } from './dice.js';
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

const DAMAGE_TOKEN = /\d*d\d+(?:k[hl]\d*)?|\d+|[+\-*()]|[a-z]+/gi;
const isWord = (tok) => /^[a-z]+$/i.test(tok) && !/^\d*d\d+/i.test(tok);

/**
 * Split a PF2e damage string into typed groups, e.g.
 * "2 * (1d8 + 1 + 1d4) + 1d10 piercing + 1d6 fire" → [{formula:"2*(1d8+1+1d4)+1d10", type:"piercing"}, {formula:"1d6", type:"fire"}].
 */
export function parseDamage(text) {
  const tokens = String(text ?? '').replace(/[{}\[\],]/g, ' ').match(DAMAGE_TOKEN) ?? [];
  const groups = [];
  let current = null;
  for (const tok of tokens) {
    if (isWord(tok)) {
      if (current) current.type = current.type ? `${current.type} ${tok}` : tok;
      continue;
    }
    // A "+" right after a type word joins two typed groups; it isn't part of either formula.
    if (current?.type && (tok === '+' || tok === '-')) {
      current = null;
      continue;
    }
    if (!current || current.type) {
      current = { formula: '', type: '' };
      groups.push(current);
    }
    current.formula += tok;
  }
  return groups.map((g) => ({ formula: g.formula.replace(/[+\-*]+$/, ''), type: g.type })).filter((g) => /\d/.test(g.formula));
}

export function damageRoll(actor, strikeSlug, { critical = false, rng } = {}) {
  const strike = findStrike(actor, strikeSlug);
  const groups = parseDamage(critical ? strike.critDamage : strike.damage);
  if (!groups.length) throw new Error('no-damage');
  const rolled = groups.map((g) => ({ ...g, ...evaluateExpression(g.formula, rng) }));
  const types = [...new Set(rolled.map((p) => p.type).filter(Boolean))];
  return {
    kind: critical ? 'critical' : 'damage',
    actorId: actor.actorId,
    strikeSlug: strike.slug,
    label: `${strike.label} ${critical ? 'Critical Damage' : 'Damage'}${types.length ? ` (${types.join(', ')})` : ''}`,
    formula: rolled.map((p) => p.formula).join('+'),
    terms: rolled.flatMap((p) => p.terms),
    parts: rolled.map(({ formula, type, total, text }) => ({ formula, type, total, text })),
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
