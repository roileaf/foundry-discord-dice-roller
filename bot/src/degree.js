export const DEGREE_LABELS = ['Critical Failure', 'Failure', 'Success', 'Critical Success'];

/** PF2e degree of success: 0 crit fail, 1 fail, 2 success, 3 crit success. */
export function degreeOf(total, dc, natural) {
  let degree = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
  if (natural === 20) degree += 1;
  else if (natural === 1) degree -= 1;
  return Math.max(0, Math.min(3, degree));
}
