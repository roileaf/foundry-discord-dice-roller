export class DiceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DiceError';
  }
}

const MAX_DICE = 100;
const MIN_FACES = 2;
const MAX_FACES = 1000;
const TERM_RE = /([+-])?(?:(\d*)d(\d+)(?:(kh|kl)(\d+)?)?|(\d+))/gy;

function rollDie(faces, rng) {
  return 1 + Math.floor(rng() * faces);
}

/**
 * Roll a dice formula like "2d6+3", "4d6kh3", "1d20-1".
 * @returns {{formula: string, terms: object[], total: number}}
 */
export function rollFormula(formula, rng = Math.random) {
  const src = String(formula ?? '').replace(/\s+/g, '').toLowerCase();
  if (!src) throw new DiceError('Empty formula');

  const terms = [];
  let diceCount = 0;
  let total = 0;
  TERM_RE.lastIndex = 0;
  while (TERM_RE.lastIndex < src.length) {
    const start = TERM_RE.lastIndex;
    const m = TERM_RE.exec(src);
    if (!m || m.index !== start) throw new DiceError(`Bad formula: ${formula}`);
    const [, signChar, countStr, facesStr, mod, modCountStr, num] = m;
    if (start > 0 && !signChar) throw new DiceError(`Bad formula: ${formula}`);
    const sign = signChar === '-' ? -1 : 1;

    if (num !== undefined) {
      const value = Number(num);
      terms.push({ type: 'number', value, sign });
      total += sign * value;
      continue;
    }

    const count = countStr === '' ? 1 : Number(countStr);
    const faces = Number(facesStr);
    if (count < 1) throw new DiceError('Need at least one die');
    if (faces < MIN_FACES || faces > MAX_FACES) throw new DiceError(`Dice faces must be ${MIN_FACES}-${MAX_FACES}`);
    diceCount += count;
    if (diceCount > MAX_DICE) throw new DiceError(`At most ${MAX_DICE} dice`);

    const results = Array.from({ length: count }, () => rollDie(faces, rng));
    let kept = results.map(() => true);
    let modCount;
    if (mod) {
      modCount = modCountStr === undefined ? 1 : Number(modCountStr);
      if (modCount < 1 || modCount > count) throw new DiceError(`Can't keep ${modCount} of ${count} dice`);
      const order = results.map((v, i) => [v, i]).sort((a, b) => (mod === 'kh' ? b[0] - a[0] : a[0] - b[0]));
      const keep = new Set(order.slice(0, modCount).map(([, i]) => i));
      kept = results.map((_, i) => keep.has(i));
    }
    const sum = results.reduce((acc, v, i) => acc + (kept[i] ? v : 0), 0);
    total += sign * sum;
    const term = { type: 'dice', count, faces, results, kept, sign };
    if (mod) Object.assign(term, { mod, modCount });
    terms.push(term);
  }
  return { formula: src, terms, total };
}

/** Roll 1d20 + modifier, reporting the natural die. */
export function rollD20(modifier, rng = Math.random) {
  const mod = Number(modifier) || 0;
  const formula = mod === 0 ? '1d20' : `1d20${mod > 0 ? '+' : '-'}${Math.abs(mod)}`;
  const r = rollFormula(formula, rng);
  return { ...r, formula, natural: r.terms[0].results[0] };
}
