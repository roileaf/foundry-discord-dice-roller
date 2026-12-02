// How much of a turn a token's movement uses, in each system's terms (Strides, Dash, move actions, range bands).

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ordinal = (n) => `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

/** PF2e / SF2e: each Stride is an action and moves up to Speed; three actions a turn. */
function strides(feet, speed, u) {
  const n = Math.ceil(feet / speed);
  if (n > 3) return `This turn: ${feet} ${u} = ${plural(n, 'Stride')}: more than the 3 actions of one turn.`;
  const head = `This turn: ${feet} ${u} = ${plural(n, 'Stride')} (${plural(n, 'action')})`;
  const left = n * speed - feet;
  if (left > 0) return `${head}, ${left} ${u} left in ${n === 1 ? 'it' : 'this Stride'}.`;
  return n < 3 ? `${head}. Moving on takes a ${ordinal(n + 1)} action.` : `${head}: all 3 actions.`;
}

/** D&D 5e: Speed, then the Dash action adds Speed again. */
function dash(feet, speed, u) {
  if (feet <= speed) return `This turn: ${feet} ${u} of ${speed} ${u} Speed, ${speed - feet} ${u} left.${feet === speed ? ' Moving on takes the Dash action.' : ''}`;
  if (feet <= 2 * speed) return `This turn: ${feet} ${u}: needs the Dash action, ${2 * speed - feet} ${u} left.`;
  return `This turn: ${feet} ${u}: more than Speed + Dash (${2 * speed} ${u}).`;
}

/** Draw Steel: Speed in squares per move action; the main action can be a move too. */
function moves(squares, speed) {
  if (squares <= speed) return `This turn: ${squares} of ${speed} squares (move action), ${speed - squares} left.`;
  if (squares <= 2 * speed) return `This turn: ${squares} squares: move action + main action, ${2 * speed - squares} left.`;
  return `This turn: ${squares} squares: more than two moves (${2 * speed} squares).`;
}

/** Daggerheart: no Speed. Moving within Close range (6 squares) is part of an action; farther may need an Agility Roll. */
function bands(squares) {
  if (squares <= 6) return `This turn: ${plural(squares, 'square')}, within Close range (part of an action), ${6 - squares} left.`;
  if (squares <= 12) return `This turn: ${squares} squares, beyond Close range: may need an Agility Roll.`;
  return `This turn: ${squares} squares, beyond Far range.`;
}

/**
 * feet: distance moved this turn in scene units (grid.distance per square); speed: the token's Speed
 * (squares in Draw Steel), or null. Returns one line for the map card.
 */
export function movementText(system, { feet, speed, grid }) {
  const u = grid?.units || 'ft';
  const squares = Math.round(feet / (grid?.distance || 5));
  if (system === 'daggerheart') return bands(squares);
  if (!speed) return `This turn: ${feet} ${u}.`;
  if (system === 'pf2e' || system === 'sf2e') return strides(feet, speed, u);
  if (system === 'dnd5e') return dash(feet, speed, u);
  if (system === 'draw-steel') return moves(squares, speed);
  return feet <= speed ? `This turn: ${feet} ${u} of ${speed} ${u} Speed, ${speed - feet} ${u} left.` : `This turn: ${feet} ${u} of ${speed} ${u} Speed (over Speed).`;
}
