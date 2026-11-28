// Kingmaker Tools' derived kingdom stats, ported from its Kotlin (6.4.1) as pure functions.
// `data` is Kingmaker Tools' dist JSON: { charters, heartlands, governments, features, feats }.
//   parseAbilityScores / parseSkillRanks / parseRuins  -> kingdom/KingdomData.kt
//   getChosenFeatures / getChosenFeats / getChosen*    -> kingdom/data/RawLevelUpChoices.kt, RawFeat.kt
//   calculateScore                                     -> data/kingdom/KingdomAbility.kt
//   parseKingmaker (realm from the Kingmaker module)   -> kingdom/Realm.kt

const ABILITIES = ['culture', 'economy', 'loyalty', 'stability'];
const SKILLS = [
  'agriculture', 'arts', 'boating', 'defense', 'engineering', 'exploration', 'folklore', 'industry',
  'intrigue', 'magic', 'politics', 'scholarship', 'statecraft', 'trade', 'warfare', 'wilderness',
];
const RUINS = ['corruption', 'crime', 'decay', 'strife'];

const arr = (v) => (Array.isArray(v) ? v : []);

export function calculateScore(boosts, flaws) {
  const total = boosts - flaws;
  return total < 4 ? 10 + total * 2 : 18 + (total - 4);
}

/** RawAbilityBoostChoices.getBoosts */
const getBoosts = (choices) => ABILITIES.filter((a) => choices?.[a] === true);

/** homebrew entries first, built-ins whose id a homebrew one doesn't override */
function withHomebrew(builtin, homebrew) {
  const overrides = new Set(arr(homebrew).map((x) => x.id));
  return [...arr(homebrew), ...arr(builtin).filter((x) => !overrides.has(x.id))];
}

function explodedFeatures(kingdom, data) {
  return arr(data.features).flatMap((f) => {
    const levels = kingdom.settings?.kingdomSkillIncreaseEveryLevel && f.id === 'skill-increase'
      ? Array.from({ length: 19 }, (_, i) => i + 2)
      : arr(f.levels);
    return levels.map((level) => ({ ...f, id: `${f.id}-level-${level}`, level }));
  });
}

function chosenFeatures(kingdom, exploded) {
  const choices = new Map(arr(kingdom.features).map((c) => [c.id, c]));
  const level = kingdom.level ?? 1;
  return exploded
    .filter((f) => f.level <= level && choices.has(f.id))
    .map((feature) => ({ feature, choice: choices.get(feature.id) }));
}

function chosenFeats(kingdom, features, exploded, feats, government) {
  const featsById = new Map(feats.map((f) => [f.id, f]));
  const explodedIds = new Set(exploded.map((f) => f.id));
  const blacklist = new Set(arr(kingdom.featBlacklist));
  const fromFeatures = features
    .map((c) => c.choice)
    .filter((c) => c.featId && !blacklist.has(c.featId) && featsById.has(c.featId) && explodedIds.has(c.id))
    .map((c) => featsById.get(c.featId));
  const governmentFeat = featsById.get(government?.bonusFeat);
  const bonus = arr(kingdom.bonusFeats).map((b) => featsById.get(b.id)).filter(Boolean);
  return [...fromFeatures, ...(governmentFeat ? [governmentFeat] : []), ...bonus];
}

function storedStats(kingdom) {
  return {
    abilityScores: Object.fromEntries(ABILITIES.map((a) => [a, kingdom.abilityScores?.[a] ?? 10])),
    skillRanks: Object.fromEntries(SKILLS.map((s) => [s, kingdom.skillRanks?.[s] ?? 0])),
    ruinThresholds: Object.fromEntries(RUINS.map((r) => [r, kingdom.ruin?.[r]?.threshold ?? 10])),
  };
}

function abilityScores(kingdom, charter, heartland, government, features) {
  const boostList = [
    ...getBoosts(kingdom.charter?.abilityBoosts),
    ...(charter?.boost ? [charter.boost] : []),
    ...(heartland?.boost ? [heartland.boost] : []),
    ...arr(government?.boosts),
    ...getBoosts(kingdom.government?.abilityBoosts),
    ...features.flatMap((c) => (c.choice.abilityBoosts ? getBoosts(c.choice.abilityBoosts) : [])),
    ...getBoosts(kingdom.abilityBoosts),
  ];
  const flaws = charter?.flaw ? [charter.flaw] : [];
  const count = (list, a) => list.filter((x) => x === a).length;
  return Object.fromEntries(ABILITIES.map((a) => [a, calculateScore(count(boostList, a), count(flaws, a))]));
}

function skillRanks(kingdom, features, feats, government) {
  const trained = new Set(
    [...arr(government?.skillProficiencies), ...feats.map((f) => f.trainSkill), ...arr(kingdom.initialProficiencies)]
      .filter((s) => SKILLS.includes(s)),
  );
  const increases = features.map((c) => c.choice.skillIncrease).filter((s) => SKILLS.includes(s));
  return Object.fromEntries(SKILLS.map((s) => {
    const rank = (trained.has(s) ? 1 : 0) + increases.filter((x) => x === s).length;
    return [s, Math.min(4, Math.max(0, rank))];
  }));
}

/** RawRuinThresholdIncreasesContext.parse */
const parseIncrease = (ctx) => Object.fromEntries(RUINS.map((r) => [r, ctx?.[r]?.increase ? (ctx[r].value ?? 0) : 0]));

function ruinThresholds(kingdom, features) {
  const base = kingdom.settings?.ruinThreshold ?? 10;
  const increases = [
    ...features.flatMap((c) => [...(c.choice.ruinThresholdIncreases ? [c.choice.ruinThresholdIncreases] : []), ...arr(c.choice.featRuinThresholdIncreases)]),
    ...arr(kingdom.bonusFeats).flatMap((b) => arr(b.ruinThresholdIncreases)),
    ...arr(kingdom.government?.featRuinThresholdIncreases),
  ].map(parseIncrease);
  return Object.fromEntries(RUINS.map((r) => [r, base + increases.reduce((s, i) => s + i[r], 0)]));
}

/**
 * The kingdom's ability scores, skill ranks and ruin thresholds as Kingmaker Tools uses them:
 * computed when `settings.automateStats` is on, else the stored values.
 * Also the chosen feats' resource dice and luxury bonus (used whatever automateStats says).
 * `data` null (dist JSON not loaded): stored values, `dataMissing: true`.
 */
export function kingdomStats(kingdom, data) {
  const stored = storedStats(kingdom);
  const automate = kingdom.settings?.automateStats === true;
  if (!data) return { ...stored, automated: false, dataMissing: automate, featResourceDice: 0, increaseGainedLuxuries: 0 };

  const exploded = explodedFeatures(kingdom, data);
  const features = chosenFeatures(kingdom, exploded);
  const government = withHomebrew(data.governments, kingdom.homebrewGovernments).find((g) => g.id === kingdom.government?.type);
  const feats = chosenFeats(kingdom, features, exploded, withHomebrew(data.feats, kingdom.homebrewFeats), government);
  const extras = {
    featResourceDice: feats.reduce((s, f) => s + (f.resourceDice ?? 0), 0),
    increaseGainedLuxuries: feats.reduce((s, f) => s + (f.increaseGainedLuxuriesOncePerTurnBy ?? 0), 0),
  };
  if (!automate) return { ...stored, automated: false, dataMissing: false, ...extras };

  const charter = withHomebrew(data.charters, kingdom.homebrewCharters).find((c) => c.id === kingdom.charter?.type);
  const heartland = withHomebrew(data.heartlands, kingdom.homebrewHeartlands).find((h) => h.id === kingdom.heartland?.type);
  return {
    abilityScores: abilityScores(kingdom, charter, heartland, government, features),
    skillRanks: skillRanks(kingdom, features, feats, government),
    ruinThresholds: ruinThresholds(kingdom, features),
    automated: true,
    dataMissing: false,
    ...extras,
  };
}

// ---------------------------------------------------------------------------
// realm (worksites and size) when Kingmaker Tools reads them from the Kingmaker module

const site = (quantity = 0, resources = 0) => ({ quantity, resources });
const addSite = (a, b) => site(a.quantity + b.quantity, a.resources + b.resources);

function kingmakerWorksite(hexes, type, commodity) {
  return hexes
    .filter((h) => h.camp === type)
    .map((h) => {
      if (type === 'mine' && commodity === 'luxuries') return site(h.commodity === commodity ? 1 : 0, 0);
      if (h.commodity !== 'luxuries') return site(1, h.commodity === commodity ? 1 : 0);
      return site();
    })
    .reduce(addSite, site());
}

/** Realm data from the Kingmaker module's hex states (`kingmaker.state.hexes` values). */
export function kingmakerRealm(hexStates) {
  const claimed = arr(hexStates).filter((h) => h?.claimed === true);
  return {
    size: claimed.length,
    worksites: {
      farmlands: site(
        claimed.filter((h) => arr(h.features).some((f) => f?.type === 'farmland')).length,
        claimed.filter((h) => h.commodity === 'food').length,
      ),
      quarries: kingmakerWorksite(claimed, 'quarry', 'stone'),
      mines: kingmakerWorksite(claimed, 'mine', 'ore'),
      lumberCamps: kingmakerWorksite(claimed, 'lumber', 'lumber'),
      luxurySources: kingmakerWorksite(claimed, 'mine', 'luxuries'),
    },
  };
}

/** Realm data from the sheet's own numbers (Kingmaker Tools' manual mode). */
export function sheetRealm(kingdom) {
  const ws = kingdom.workSites ?? {};
  const s = (w) => site(ws[w]?.quantity ?? 0, ws[w]?.resources ?? 0);
  return {
    size: kingdom.size ?? 0,
    worksites: { farmlands: s('farmlands'), lumberCamps: s('lumberCamps'), mines: s('mines'), quarries: s('quarries'), luxurySources: s('luxurySources') },
  };
}
