/** Deterministic rng returning the given values in order, then repeating the last. */
export function seq(...values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}
