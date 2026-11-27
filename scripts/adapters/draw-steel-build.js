const DS_MODES = ['edge', 'bane', 'double-edge', 'double-bane'];
const SKILL_BONUS = 2; // a skill that applies to a test adds +2

/**
 * Pure: build rollables from the plain data draw-steel.js extracts from a hero.
 * data: { characteristics: {key: {label, value}}, skills: [{key, label}], abilities: [{id, name, mod, tiers}] }
 */
export function drawSteelRollables(data) {
  const out = [];
  const chars = Object.entries(data.characteristics ?? {});
  for (const [key, c] of chars) {
    out.push({ key: `test:${key}`, label: `${c.label} Test`, group: 'Test', dice: '2d10', mod: c.value, rule: 'ds-tiers', modes: DS_MODES, test: true });
  }
  for (const [key, c] of chars) {
    for (const s of data.skills ?? []) {
      out.push({ key: `test:${key}:${s.key}`, label: `${c.label} Test (${s.label})`, group: 'Test', dice: '2d10', mod: c.value + SKILL_BONUS, rule: 'ds-tiers', modes: DS_MODES, test: true });
    }
  }
  for (const a of data.abilities ?? []) {
    const r = { key: `ability:${a.id}`, label: a.name, group: 'Ability', dice: '2d10', mod: a.mod, rule: 'ds-tiers', modes: DS_MODES };
    if (a.tiers?.some(Boolean)) r.tiers = a.tiers;
    out.push(r);
  }
  return out;
}
