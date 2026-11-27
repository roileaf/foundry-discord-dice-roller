/**
 * Split a damage string like "2d6 fire + 1d6 persistent fire" into a rollable formula
 * ("2d6+1d6") and its damage types ("fire, persistent fire"). Shared by adapters for
 * damage-only rollables (save spells, hit dice).
 */
export function splitDamageText(text) {
  const tokens = String(text ?? '').replace(/[{}\[\],]/g, ' ').match(/\d*d\d+(?:k[hl]\d*)?|\d+|[+\-*()]|[a-z]+/gi) ?? [];
  const formula = [];
  const types = [];
  let currentType = [];
  for (const tok of tokens) {
    if (/^[a-z]+$/i.test(tok) && !/^\d*d\d+/i.test(tok)) {
      currentType.push(tok);
      continue;
    }
    if (currentType.length) {
      types.push(currentType.join(' '));
      currentType = [];
    }
    formula.push(tok);
  }
  if (currentType.length) types.push(currentType.join(' '));
  return { formula: formula.join('').replace(/^[+]+|[+\-*]+$/g, '').replace(/\+{2,}/g, '+'), types: [...new Set(types)] };
}
