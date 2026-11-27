// Slash command definitions (raw Discord API JSON).
const STRING = 3;
const INTEGER = 4;
const BOOLEAN = 5;
const USER = 6;

const pcOption = { type: STRING, name: 'pc', description: 'GM only: roll as this PC', autocomplete: true };
const modifierOption = { type: INTEGER, name: 'modifier', description: 'Extra situational bonus/penalty, e.g. 2 or -1', min_value: -20, max_value: 20 };
const secretOption = { type: BOOLEAN, name: 'secret', description: 'Only the GM sees the result' };

export const commands = [
  {
    name: 'check',
    description: 'Roll a skill, save, Perception or Lore check for your character',
    options: [
      { type: STRING, name: 'stat', description: 'What to roll', required: true, autocomplete: true },
      modifierOption,
      secretOption,
      pcOption,
    ],
  },
  {
    name: 'strike',
    description: 'Roll a Strike with one of your weapons',
    options: [
      { type: STRING, name: 'weapon', description: 'Weapon or attack', required: true, autocomplete: true },
      { type: INTEGER, name: 'map', description: 'Attack number this turn (multiple attack penalty)', choices: [1, 2, 3].map((n) => ({ name: String(n), value: n })) },
      modifierOption,
      pcOption,
    ],
  },
  {
    name: 'spell',
    description: 'Roll a spell attack or show your spell DC',
    options: [
      { type: STRING, name: 'mode', description: 'Attack roll or DC', required: true, choices: [{ name: 'attack', value: 'attack' }, { name: 'dc', value: 'dc' }] },
      { type: STRING, name: 'entry', description: 'Spellcasting entry (default: first)', autocomplete: true },
      modifierOption,
      pcOption,
    ],
  },
  {
    name: 'r',
    description: 'Roll any dice, e.g. 2d6+3 or 4d6kh3',
    options: [{ type: STRING, name: 'formula', description: 'Dice formula', required: true, max_length: 100 }, secretOption],
  },
  {
    name: 'request',
    description: 'GM only: ask a player to roll, with a hidden DC',
    options: [
      { type: USER, name: 'player', description: 'Who should roll', required: true },
      { type: STRING, name: 'stat', description: 'What they roll', required: true, autocomplete: true },
      { type: INTEGER, name: 'dc', description: 'Hidden DC', min_value: 0, max_value: 99 },
      secretOption,
    ],
  },
  { name: 'link', description: 'Show your Discord ID and linked character' },
];
