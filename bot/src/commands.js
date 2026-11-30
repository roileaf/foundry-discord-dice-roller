// Slash command definitions (raw Discord API JSON). Same for every game system.
const SUBCOMMAND = 1;
const STRING = 3;
const INTEGER = 4;
const BOOLEAN = 5;
const USER = 6;

const secretOption = { type: BOOLEAN, name: 'secret', description: 'Only the GM sees the result' };

export const commands = [
  {
    name: 'roll',
    description: "Roll anything your character can roll (skills, saves, attacks, abilities, …)",
    options: [
      { type: STRING, name: 'what', description: 'What to roll', required: true, autocomplete: true },
      { type: STRING, name: 'mode', description: 'Advantage, edge, bane…  (only options that fit this roll)', autocomplete: true },
      { type: STRING, name: 'variant', description: 'Attack variant, e.g. MAP 2 / MAP 3', autocomplete: true },
      { type: INTEGER, name: 'modifier', description: 'Extra situational bonus/penalty, e.g. 2 or -1', min_value: -20, max_value: 20 },
      secretOption,
      { type: STRING, name: 'target', description: 'A creature on the active scene you attack or use a skill action on (sets the AC/DC)', autocomplete: true },
      { type: STRING, name: 'pc', description: 'GM only: roll as this PC', autocomplete: true },
      { type: STRING, name: 'npc', description: 'GM only: roll as a creature on the active scene', autocomplete: true },
      { type: BOOLEAN, name: 'initiative', description: 'Use this roll as initiative (sets it in the Foundry combat tracker)' },
      { type: INTEGER, name: 'dc', description: 'GM only: judge the roll against this DC', min_value: 0, max_value: 99 },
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
      { type: STRING, name: 'what', description: 'What they roll (leave empty to open the request form)', autocomplete: true },
      { type: STRING, name: 'what2', description: 'Another roll (they roll each, or only one with pickone)', autocomplete: true },
      { type: STRING, name: 'what3', description: 'Another roll', autocomplete: true },
      { type: STRING, name: 'what4', description: 'Another roll', autocomplete: true },
      { type: USER, name: 'player', description: 'Who should roll (or use everyone)' },
      { type: BOOLEAN, name: 'everyone', description: 'Ask every player in this campaign to roll' },
      { type: INTEGER, name: 'dc', description: 'Hidden DC / Difficulty (for what, and any roll without its own DC)', min_value: 0, max_value: 99 },
      { type: INTEGER, name: 'dc2', description: 'Hidden DC for what2', min_value: 0, max_value: 99 },
      { type: INTEGER, name: 'dc3', description: 'Hidden DC for what3', min_value: 0, max_value: 99 },
      { type: INTEGER, name: 'dc4', description: 'Hidden DC for what4', min_value: 0, max_value: 99 },
      { type: BOOLEAN, name: 'pickone', description: 'With several rolls: the player rolls only one of them' },
      { type: STRING, name: 'target', description: 'Attacks and skill actions: the creature they roll against (its AC/DC is used)', autocomplete: true },
      secretOption,
    ],
  },
  {
    name: 'target',
    description: 'GM only: set the creature attacks in this thread are against (or clear it)',
    options: [
      { type: STRING, name: 'target', description: 'A creature on the active scene, or "clear"', required: true, autocomplete: true },
      { type: BOOLEAN, name: 'offguard', description: 'Treat it as off-guard (flanked, can\'t see the attacker, …)' },
    ],
  },
  {
    name: 'hero',
    description: 'GM only: give a player Hero Points (negative amount takes them away)',
    options: [
      { type: USER, name: 'player', description: 'Who gets the Hero Point', required: true },
      { type: INTEGER, name: 'amount', description: 'How many (default 1; e.g. -1 to take one away)', min_value: -3, max_value: 3 },
    ],
  },
  {
    name: 'kingdom',
    description: 'Kingmaker kingdom turn: status, activity checks and the GM turn steps',
    options: [
      { type: SUBCOMMAND, name: 'status', description: "Show the kingdom's resources, Unrest and Control DC" },
      {
        type: SUBCOMMAND,
        name: 'roll',
        description: 'Roll a kingdom activity check',
        options: [
          { type: STRING, name: 'activity', description: 'The kingdom activity', required: true, autocomplete: true },
          { type: STRING, name: 'skill', description: 'The kingdom skill to use', required: true, autocomplete: true },
          { type: STRING, name: 'group', description: 'The group you negotiate with (diplomacy activities)', autocomplete: true },
          { type: STRING, name: 'leader', description: 'The leader performing it (default: the role your character holds)', autocomplete: true },
          { type: INTEGER, name: 'modifier', description: 'Extra situational bonus/penalty, e.g. 2 or -1', min_value: -20, max_value: 20 },
          secretOption,
        ],
      },
      {
        type: SUBCOMMAND,
        name: 'eventroll',
        description: "Roll a check against this turn's kingdom event or an ongoing event",
        options: [
          { type: STRING, name: 'event', description: "This turn's event or an ongoing event", required: true, autocomplete: true },
          { type: STRING, name: 'skill', description: "A skill the event's stage allows", required: true, autocomplete: true },
          { type: STRING, name: 'leader', description: 'The leader rolling (default: the role your character holds)', autocomplete: true },
          { type: INTEGER, name: 'modifier', description: 'Extra situational bonus/penalty, e.g. 2 or -1', min_value: -20, max_value: 20 },
          secretOption,
        ],
      },
      { type: SUBCOMMAND, name: 'collect', description: 'GM only: roll the resource dice and collect worksite commodities' },
      { type: SUBCOMMAND, name: 'upkeep', description: 'GM only: pay consumption and add the unrest increase' },
      { type: SUBCOMMAND, name: 'event', description: 'GM only: roll the kingdom event check' },
      { type: SUBCOMMAND, name: 'turn', description: 'Repost the kingdom turn tracker in this channel' },
      { type: SUBCOMMAND, name: 'endturn', description: 'GM only: end the kingdom turn' },
    ],
  },
  { name: 'link', description: 'Show your Discord ID, this channel ID and your linked character' },
];
