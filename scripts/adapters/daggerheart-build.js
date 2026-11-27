const ADV = ['advantage', 'disadvantage'];

/** Sum of the dice maxima in a formula ("2d8+3" → 16): Daggerheart crit damage bonus. */
export function maxOfDice(formula) {
  let total = 0;
  for (const m of String(formula).matchAll(/(\d*)d(\d+)/g)) total += (Number(m[1]) || 1) * Number(m[2]);
  return total;
}

const duality = (key, label, group, mod, rule = 'duality') => ({ key, label, group, dice: 'duality', mod, rule, modes: ADV });

/**
 * Pure: build rollables from the plain data daggerheart.js extracts from a character.
 * data: { traits: {key: {label, value}}, experiences: [{id, name, value}], attacks: [{id, name, mod, damage, type}], spellcast: {label, value} }
 */
export function daggerheartRollables(data) {
  const out = [];
  const traits = Object.entries(data.traits ?? {});
  for (const [key, t] of traits) out.push(duality(`trait:${key}`, t.label, 'Trait', t.value));
  for (const [key, t] of traits) {
    for (const e of data.experiences ?? []) out.push(duality(`trait:${key}:exp:${e.id}`, `${t.label} + ${e.name}`, 'Experience', t.value + e.value));
  }
  for (const a of data.attacks ?? []) {
    const r = duality(`attack:${a.id}`, a.name, 'Attack', a.mod);
    if (a.damage) {
      const type = a.type ? ` ${a.type}` : '';
      r.damage = { normal: `${a.damage}${type}`, critical: `${maxOfDice(a.damage)} + ${a.damage}${type}` };
    }
    out.push(r);
  }
  if (data.spellcast) out.push(duality('spellcast', data.spellcast.label, 'Spell', data.spellcast.value));
  for (const [key, t] of traits) out.push(duality(`reaction:${key}`, `${t.label} Reaction`, 'Reaction', t.value, 'duality-reaction'));
  return out;
}
