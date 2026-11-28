// Fixtures for the Kingmaker Tools derived-stats tests.
// Trimmed copies of Kingmaker Tools 6.4.1 dist JSON (only the fields the stats use).
export const KMT = {
  charters: [
    { id: 'conquest', boost: 'loyalty', flaw: 'culture', freeBoosts: 1 },
    { id: 'expansion', boost: 'culture', flaw: 'stability', freeBoosts: 1 },
    { id: 'open', boost: null, flaw: null, freeBoosts: 1 },
  ],
  heartlands: [
    { id: 'forest-or-swamp', boost: 'culture' },
    { id: 'hill-or-plain', boost: 'loyalty' },
  ],
  governments: [
    { id: 'oligarchy', boosts: ['loyalty', 'economy'], freeBoosts: 1, bonusFeat: 'insider-trading', skillProficiencies: ['arts', 'industry'] },
    { id: 'feudalism', boosts: ['stability', 'culture'], freeBoosts: 1, bonusFeat: 'fortified-fiefs', skillProficiencies: ['defense', 'trade'] },
  ],
  features: [
    { id: 'ability-boosts', levels: [5, 10, 15, 20], abilityBoosts: 2 },
    { id: 'kingdom-feat', levels: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20], kingdomFeat: true },
    { id: 'ruin-resistance', levels: [5, 8, 11, 14, 17, 20], ruinThresholdIncreases: { amount: 1, increase: 2 } },
    { id: 'skill-increase', levels: [3, 5, 7, 9, 11, 13, 15, 17, 19], skillIncrease: true },
  ],
  feats: [
    { id: 'insider-trading', level: 1, resourceDice: 1 },
    { id: 'fortified-fiefs', level: 1 },
    { id: 'quality-of-life', level: 1, increaseGainedLuxuriesOncePerTurnBy: 1 },
    { id: 'skill-training-magic', level: 1, trainSkill: 'magic' },
    { id: 'skill-training-boating', level: 1, trainSkill: 'boating' },
  ],
};

const boosts = (...on) => ({ culture: on.includes('culture'), economy: on.includes('economy'), loyalty: on.includes('loyalty'), stability: on.includes('stability') });
const ruinInc = (o) => Object.fromEntries(['crime', 'corruption', 'strife', 'decay'].map((r) => [r, { value: o[r] ?? 0, increase: r in o }]));

/** A level-5 kingdom built in Kingmaker Tools with stats automated (the default). */
export function automatedKingdom(extra = {}) {
  return {
    level: 5,
    settings: { automateStats: true, ruinThreshold: 10, kingdomSkillIncreaseEveryLevel: false },
    // stored defaults, which Kingmaker Tools ignores when automateStats is on
    abilityScores: { culture: 10, economy: 10, loyalty: 10, stability: 10 },
    skillRanks: {},
    ruin: {
      corruption: { value: 0, threshold: 10, penalty: 0 },
      crime: { value: 0, threshold: 10, penalty: 0 },
      decay: { value: 0, threshold: 10, penalty: 0 },
      strife: { value: 0, threshold: 10, penalty: 0 },
    },
    charter: { type: 'conquest', abilityBoosts: boosts('economy') },
    heartland: { type: 'forest-or-swamp' },
    government: { type: 'oligarchy', abilityBoosts: boosts('stability'), featRuinThresholdIncreases: [ruinInc({ strife: 1 })] },
    abilityBoosts: boosts('stability'),
    initialProficiencies: ['trade', 'scholarship', null],
    features: [
      { id: 'ability-boosts-level-5', abilityBoosts: boosts('culture', 'stability'), featRuinThresholdIncreases: [] },
      { id: 'kingdom-feat-level-2', featId: 'skill-training-magic', featRuinThresholdIncreases: [] },
      { id: 'kingdom-feat-level-6', featId: 'skill-training-boating', featRuinThresholdIncreases: [] },
      { id: 'skill-increase-level-3', skillIncrease: 'trade', featRuinThresholdIncreases: [] },
      { id: 'skill-increase-level-5', skillIncrease: 'trade', featRuinThresholdIncreases: [] },
      { id: 'skill-increase-level-7', skillIncrease: 'arts', featRuinThresholdIncreases: [] },
      { id: 'ruin-resistance-level-5', ruinThresholdIncreases: { ...ruinInc({ crime: 2 }), corruption: { value: 2, increase: false } }, featRuinThresholdIncreases: [] },
    ],
    bonusFeats: [{ id: 'civil-service', ruinThresholdIncreases: [ruinInc({ decay: 3 })] }],
    featBlacklist: [],
    homebrewCharters: [],
    homebrewHeartlands: [],
    homebrewGovernments: [],
    homebrewFeats: [],
    ...extra,
  };
}
