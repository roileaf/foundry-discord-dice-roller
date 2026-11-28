/**
 * Scale typed damage parts by a multiplier (½ for half, 2 for double). The total follows PF2e:
 * half rounds the whole total down; the rounding remainder goes to the first part.
 */
export function scaleParts(parts, multiplier) {
  if (multiplier === 1) return parts.map((p) => ({ ...p }));
  const target = Math.floor(parts.reduce((a, p) => a + p.total, 0) * multiplier);
  const scaled = parts.map((p) => ({ ...p, total: Math.floor(p.total * multiplier) }));
  const diff = target - scaled.reduce((a, p) => a + p.total, 0);
  if (scaled.length) scaled[0].total += diff;
  return scaled;
}

/**
 * D&D 5e damage descriptions for actor.applyDamage: [{ value, type }], with the type label from
 * Discord ("Fire") mapped to its 5e key ("fire"). typeLabels: { key: label }.
 */
export function dnd5eDamages(parts, typeLabels) {
  const keyOf = (type) => {
    const t = String(type ?? '').trim().toLowerCase();
    if (!t) return '';
    const hit = Object.entries(typeLabels ?? {}).find(([key, label]) => key.toLowerCase() === t || String(label).toLowerCase() === t);
    return hit ? hit[0] : '';
  };
  return parts.filter((p) => p.total > 0).map((p) => ({ value: p.total, type: keyOf(p.type) }));
}

/** Sheet updates for a death save result (same rules as dnd5e's applyDeathSaveResult). */
export function deathSaveUpdates(death, { total, natural }) {
  const success = (Number(death?.success) || 0);
  const failure = (Number(death?.failure) || 0);
  if (natural === 20) return { 'system.attributes.death.success': 0, 'system.attributes.death.failure': 0, 'system.attributes.hp.value': 1 };
  if (total >= 10) {
    if (success + 1 >= 3) return { 'system.attributes.death.success': 0, 'system.attributes.death.failure': 0 };
    return { 'system.attributes.death.success': success + 1 };
  }
  return { 'system.attributes.death.failure': Math.min(3, failure + (natural === 1 ? 2 : 1)) };
}

/** "{8[piercing], 4[fire]}" — a fixed-number PF2e DamageRoll formula, so Foundry applies IWR by type. */
export function damageRollFormula(parts) {
  const terms = parts
    .filter((p) => p.total > 0)
    .map((p) => {
      const words = String(p.type ?? '').trim().split(/\s+/).filter(Boolean);
      return `${p.total}[${words.length ? words.join(',') : 'untyped'}]`;
    });
  return `{${terms.join(', ')}}`;
}
