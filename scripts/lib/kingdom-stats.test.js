import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateScore, kingdomStats, kingmakerRealm } from './kingdom-stats.js';
import { KMT, automatedKingdom } from './fixtures/kingdom-kmt.js';

test('calculateScore matches Kingmaker Tools', () => {
  assert.equal(calculateScore(0, 0), 10);
  assert.equal(calculateScore(1, 1), 10);
  assert.equal(calculateScore(0, 1), 8);
  assert.equal(calculateScore(3, 0), 16);
  assert.equal(calculateScore(4, 0), 18);
  assert.equal(calculateScore(5, 0), 19);
});

test('automated ability scores from charter, heartland, government, features and extra boosts', () => {
  const s = kingdomStats(automatedKingdom(), KMT);
  assert.equal(s.automated, true);
  // culture: heartland + feature - charter flaw; economy: charter free + government;
  // loyalty: charter + government; stability: government choice + feature + extra boost
  assert.deepEqual(s.abilityScores, { culture: 12, economy: 14, loyalty: 14, stability: 16 });
});

test('automated skill ranks: government, feats and initial proficiencies train; skill increases add', () => {
  const s = kingdomStats(automatedKingdom(), KMT);
  assert.equal(s.skillRanks.trade, 3); // initial + two increases (level 3 and 5)
  assert.equal(s.skillRanks.arts, 1); // government (the level-7 increase is above the kingdom level)
  assert.equal(s.skillRanks.industry, 1);
  assert.equal(s.skillRanks.magic, 1); // feat at level 2
  assert.equal(s.skillRanks.scholarship, 1);
  assert.equal(s.skillRanks.boating, 0); // feat at level 6 is above the kingdom level
  assert.equal(s.skillRanks.warfare, 0);
});

test('skill ranks cap at 4 and blacklisted feats do not train', () => {
  const k = automatedKingdom({ featBlacklist: ['skill-training-magic'] });
  k.level = 20;
  k.features.push(...[7, 9, 11, 13].map((l) => ({ id: `skill-increase-level-${l}`, skillIncrease: 'trade', featRuinThresholdIncreases: [] })));
  const s = kingdomStats(k, KMT);
  assert.equal(s.skillRanks.trade, 4);
  assert.equal(s.skillRanks.magic, 0);
});

test('kingdomSkillIncreaseEveryLevel opens skill increases at even levels', () => {
  const k = automatedKingdom();
  k.features.push({ id: 'skill-increase-level-4', skillIncrease: 'warfare', featRuinThresholdIncreases: [] });
  assert.equal(kingdomStats(k, KMT).skillRanks.warfare, 0);
  k.settings.kingdomSkillIncreaseEveryLevel = true;
  assert.equal(kingdomStats(k, KMT).skillRanks.warfare, 1);
});

test('automated ruin thresholds: setting base plus feature, government and bonus feat increases', () => {
  const s = kingdomStats(automatedKingdom(), KMT);
  assert.deepEqual(s.ruinThresholds, { corruption: 10, crime: 12, decay: 13, strife: 11 });
});

test('homebrew government overrides the built-in one with the same id', () => {
  const k = automatedKingdom({ homebrewGovernments: [{ id: 'oligarchy', boosts: ['culture'], bonusFeat: 'fortified-fiefs', skillProficiencies: ['warfare'] }] });
  const s = kingdomStats(k, KMT);
  assert.equal(s.skillRanks.warfare, 1);
  assert.equal(s.skillRanks.arts, 0);
  assert.equal(s.abilityScores.culture, 14);
});

test('chosen feats give resource dice and luxury income bonuses', () => {
  assert.equal(kingdomStats(automatedKingdom(), KMT).featResourceDice, 1); // insider-trading via oligarchy
  const k = automatedKingdom({ bonusFeats: [{ id: 'quality-of-life', ruinThresholdIncreases: [] }] });
  assert.equal(kingdomStats(k, KMT).increaseGainedLuxuries, 1);
});

test('automateStats off: stored scores, ranks and thresholds', () => {
  const k = automatedKingdom({ abilityScores: { culture: 18, economy: 10, loyalty: 12, stability: 10 }, skillRanks: { trade: 2 } });
  k.settings.automateStats = false;
  k.ruin.crime.threshold = 15;
  const s = kingdomStats(k, KMT);
  assert.equal(s.automated, false);
  assert.equal(s.abilityScores.culture, 18);
  assert.equal(s.skillRanks.trade, 2);
  assert.equal(s.ruinThresholds.crime, 15);
});

test('automateStats on but Kingmaker Tools data missing: stored values, flagged', () => {
  const s = kingdomStats(automatedKingdom(), null);
  assert.equal(s.automated, false);
  assert.equal(s.dataMissing, true);
  assert.equal(s.abilityScores.culture, 10);
  assert.equal(s.ruinThresholds.crime, 10);
});

test('kingmakerRealm counts claimed hexes, camps and commodities like Kingmaker Tools', () => {
  const hexes = [
    { claimed: true, camp: 'mine', commodity: 'ore', features: [] },
    { claimed: true, camp: 'mine', commodity: 'luxuries', features: [] },
    { claimed: true, camp: 'quarry', commodity: '', features: [{ type: 'farmland' }] },
    { claimed: true, camp: 'lumber', commodity: 'lumber', features: [] },
    { claimed: true, camp: '', commodity: 'food', features: [{ type: 'farmland' }] },
    { claimed: false, camp: 'mine', commodity: 'ore', features: [{ type: 'farmland' }] },
  ];
  const r = kingmakerRealm(hexes);
  assert.equal(r.size, 5);
  assert.deepEqual(r.worksites.farmlands, { quantity: 2, resources: 1 });
  assert.deepEqual(r.worksites.mines, { quantity: 1, resources: 1 });
  assert.deepEqual(r.worksites.luxurySources, { quantity: 1, resources: 0 });
  assert.deepEqual(r.worksites.quarries, { quantity: 1, resources: 0 });
  assert.deepEqual(r.worksites.lumberCamps, { quantity: 1, resources: 1 });
});
