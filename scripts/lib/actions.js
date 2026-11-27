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
