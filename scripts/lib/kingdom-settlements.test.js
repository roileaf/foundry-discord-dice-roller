import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  settlementsOf,
  structureBonuses,
  rulerBonus,
  structureEventBonus,
  leaderEventBonus,
  settlementConsumption,
  settlementResourceDice,
  settlementStorage,
} from './kingdom-settlements.js';
import { stack } from './kingdom.js';

// Entries copied from pf2e-kingmaker-tools structures.json (only the fields these rules read).
const REAL = {
  library: { id: 'library', name: 'Library', skillBonusRules: [{ value: 1, skill: 'scholarship', activity: 'rest-and-relax' }] },
  jail: { id: 'jail', name: 'Jail', skillBonusRules: [{ value: 1, skill: 'intrigue', activity: 'quell-unrest' }] },
  tavernLuxury: {
    id: 'tavern-luxury', name: 'Luxury Tavern',
    skillBonusRules: [{ value: 2, skill: 'trade', activity: 'rest-and-relax' }],
    activityBonusRules: [{ value: 2, activity: 'hire-adventurers' }],
  },
  watchtower: { id: 'watchtower', name: 'Watchtower', settlementEventRules: [{ value: 1 }] },
  watchtowerStone: { id: 'watchtower-stone', name: 'Stone Watchtower', stacksWith: 'watchtower', settlementEventRules: [{ value: 1 }] },
  palace: { id: 'palace', name: 'Palace', leadershipActivityRules: [{ value: 3 }] },
  palaceVk: { id: 'palace-vk', name: 'Palace', leadershipActivityRules: [{ value: 3 }], maximumCivicRdLimit: 4 },
  castleVk: { id: 'castle-vk', name: 'Castle', maximumCivicRdLimit: 3 },
  townHallVk: { id: 'town-hall-vk', name: 'Town Hall', maximumCivicRdLimit: 2 },
  mill: { id: 'mill', name: 'Mill', consumptionReduction: 1 },
  pierVk: { id: 'pier-vk', name: 'Pier', consumptionReduction: 1 },
  fishingFleets: { id: 'fishing-fleets-vk', name: 'Fishing Fleets', consumptionReduction: 1, consumptionReductionStacks: true },
  waterfront: { id: 'waterfront-vk', name: 'Waterfront', consumptionReduction: 2, ignoreConsumptionReductionOf: ['pier-vk'] },
  granary: { id: 'granary', name: 'Granary', storage: { food: 1 } },
  foundry: { id: 'foundry', name: 'Foundry', storage: { ore: 1 } },
  lumberyard: { id: 'lumberyard', name: 'Lumberyard', storage: { lumber: 1 } },
  stonemason: { id: 'stonemason', name: 'Stonemason', storage: { stone: 1 } },
  warehouse: { id: 'secure-warehouse', name: 'Secure Warehouse', storage: { luxuries: 1 } },
};

const built = (data) => ({ data, slowed: false, hp: { value: 10, max: 10 } });
const slowed = (data) => ({ data, slowed: true, hp: { value: 10, max: 10 } });
const unpaid = (data) => ({ data, slowed: false, hp: { value: 4, max: 10 } });

const raw = (sceneId, extra = {}) => ({ sceneId, type: 'settlement', lots: 1, ...extra });
const kingdom = (settlements, settings = {}, level = 20) => ({
  level,
  settlements,
  settings: { autoCalculateSettlementLevel: true, ...settings },
});

// One settlement 's1' on a scene with the given structures; blocks = occupied block count.
function one(blocks, structures, settings = {}, level = 20, rawExtra = {}) {
  const k = kingdom([raw('s1', rawExtra)], settings, level);
  const info = { s1: { name: 'Oakvale', structures, blockLevel: blocks } };
  const [s] = settlementsOf(k, info, {});
  return { k, s };
}

// ---------------------------------------------------------------- settlementsOf

test('settlementsOf: no settlements, missing scene, gone actor: no throw, empty', () => {
  assert.deepEqual(settlementsOf({}, {}, {}), []);
  assert.deepEqual(settlementsOf(null, null, null), []);
  assert.deepEqual(settlementsOf(kingdom([]), {}, {}), []);
  assert.deepEqual(settlementsOf(kingdom([raw('gone')]), {}, {}), []);
  assert.deepEqual(settlementsOf(kingdom([raw('s1')]), { s1: null }, {}), []);
  const { s } = one(2, [built(REAL.library), { data: null, slowed: false, hp: { value: 1, max: 1 } }, null, undefined]);
  assert.deepEqual(s.built.map((d) => d.id), ['library']);
  const bare = settlementsOf(kingdom([raw('s1')]), { s1: { name: 'X' } }, {});
  assert.equal(bare.length, 1);
  assert.deepEqual(bare[0].built, []);
});

test('settlementsOf: size bands follow KMT levels 1 / 2-4 / 5-9 / 10+', () => {
  const sizes = [0, 1, 2, 4, 5, 9, 10, 27].map((b) => one(b, []).s.size);
  assert.deepEqual(sizes, ['village', 'village', 'town', 'town', 'city', 'city', 'metropolis', 'metropolis']);
});

test('settlementsOf: level is max(1, occupied blocks), auto uses blockLevel', () => {
  assert.equal(one(0, []).s.level, 1);
  assert.equal(one(3, []).s.level, 3);
  assert.equal(one(3, [], {}, 20, { lots: 7 }).s.level, 3);
});

test('settlementsOf: manualSettlementLevel or auto off uses raw lots', () => {
  assert.equal(one(3, [], {}, 20, { lots: 7, manualSettlementLevel: true }).s.level, 7);
  assert.equal(one(3, [], { autoCalculateSettlementLevel: false }, 20, { lots: 5 }).s.level, 5);
  assert.equal(one(3, [], { autoCalculateSettlementLevel: false }, 20, { lots: 5 }).s.size, 'city');
});

test('settlementsOf: shape, type and structures that count as built', () => {
  const k = kingdom([raw('s1', { type: 'capital' }), raw('s2')]);
  const info = {
    s1: { name: 'Capital', structures: [built(REAL.library), slowed(REAL.jail), unpaid(REAL.mill)], blockLevel: 2 },
    s2: { name: 'Hamlet', structures: [], blockLevel: 1 },
  };
  const list = settlementsOf(k, info, {});
  assert.equal(list.length, 2);
  assert.equal(list[0].sceneId, 's1');
  assert.equal(list[0].name, 'Capital');
  assert.equal(list[0].type, 'capital');
  assert.equal(list[0].size, 'town');
  assert.deepEqual(list[0].built, [REAL.library]);
  assert.equal(list[1].type, 'settlement');
  assert.equal(list[1].size, 'village');
});

test('settlementsOf: structure ids resolve through structuresById when data only carries an id/ref', () => {
  const k = kingdom([raw('s1')]);
  const info = { s1: { name: 'A', structures: [built({ ref: 'library' })], blockLevel: 1 } };
  const [s] = settlementsOf(k, info, { library: REAL.library });
  assert.deepEqual(s.built, [REAL.library]);
});

// ---------------------------------------------------------------- structureBonuses

const b = (s, kingdomObj, capital = null) => structureBonuses(s, capital, kingdomObj);

test('structureBonuses: no current settlement -> empty', () => {
  assert.deepEqual(structureBonuses(null, null, kingdom([])), []);
  assert.deepEqual(structureBonuses(undefined, undefined, {}), []);
});

test('structureBonuses: one library in a town is a +1 item bonus scoped to skill and activity', () => {
  const { k, s } = one(3, [built(REAL.library)]);
  const out = b(s, k);
  assert.equal(out.length, 1);
  assert.equal(out[0].type, 'item');
  assert.equal(out[0].value, 1);
  assert.deepEqual(out[0].applyIf, [{ eq: ['@skill', 'scholarship'] }, { eq: ['@activity', 'rest-and-relax'] }]);
  assert.equal(out[0].name, 'Oakvale (Library)');
});

test('structureBonuses: two libraries (same id) sum but cap at a town max item bonus of 1', () => {
  const { k, s } = one(3, [built(REAL.library), built(REAL.library)]);
  assert.deepEqual(b(s, k).map((m) => m.value), [1]);
});

test('structureBonuses: two libraries in a city sum to 2, a third is capped at 2', () => {
  const two = one(6, [built(REAL.library), built(REAL.library)]);
  assert.deepEqual(b(two.s, two.k).map((m) => m.value), [2]);
  const three = one(6, [built(REAL.library), built(REAL.library), built(REAL.library)]);
  assert.deepEqual(b(three.s, three.k).map((m) => m.value), [2]);
});

test('structureBonuses: different structures sharing a stacksWith group stack, capped', () => {
  const a = { id: 'a', name: 'A', stacksWith: 'grp', skillBonusRules: [{ value: 1, skill: 'magic', activity: 'quell-unrest' }] };
  const c = { id: 'c', name: 'C', stacksWith: 'grp', skillBonusRules: [{ value: 1, skill: 'magic', activity: 'quell-unrest' }] };
  const town = one(3, [built(a), built(c)]);
  assert.deepEqual(b(town.s, town.k).map((m) => m.value), [1]);
  const city = one(6, [built(a), built(c)]);
  const out = b(city.s, city.k);
  assert.deepEqual(out.map((m) => m.value), [2]);
  assert.equal(out[0].name, 'Oakvale (A)');
});

test('structureBonuses: structures that do not share a group do not stack (highest wins)', () => {
  const a = { id: 'a', name: 'A', skillBonusRules: [{ value: 1, skill: 'magic', activity: 'quell-unrest' }] };
  const c = { id: 'c', name: 'C', skillBonusRules: [{ value: 2, skill: 'magic', activity: 'quell-unrest' }] };
  const { k, s } = one(6, [built(a), built(c)]);
  const out = b(s, k);
  assert.deepEqual(out.map((m) => m.value), [2]);
  assert.equal(stack(out), 2);
});

test('structureBonuses: kingdomAllStructureItemBonusesStack stacks every structure, capped', () => {
  const a = { id: 'a', name: 'A', skillBonusRules: [{ value: 1, skill: 'magic', activity: 'quell-unrest' }] };
  const c = { id: 'c', name: 'C', skillBonusRules: [{ value: 1, skill: 'magic', activity: 'quell-unrest' }] };
  const off = one(6, [built(a), built(c)]);
  assert.deepEqual(b(off.s, off.k).map((m) => m.value), [1]);
  const on = one(6, [built(a), built(c)], { kingdomAllStructureItemBonusesStack: true });
  assert.deepEqual(b(on.s, on.k).map((m) => m.value), [2]);
});

test('structureBonuses: activity-only rules have no skill clause; skills and activities apply separately', () => {
  const { k, s } = one(6, [built(REAL.tavernLuxury)]);
  const out = b(s, k);
  assert.equal(out.length, 2);
  const skill = out.find((m) => m.applyIf.length === 2);
  const activity = out.find((m) => m.applyIf.length === 1);
  assert.equal(skill.value, 2);
  assert.deepEqual(activity.applyIf, [{ eq: ['@activity', 'hire-adventurers'] }]);
  assert.equal(activity.value, 2);
});

test('structureBonuses: capStructureBonusAtKingdomLevel caps by kingdom level (<=4 -> 1)', () => {
  const lib2 = [built(REAL.library), built(REAL.library)];
  const free = one(6, lib2, {}, 3);
  assert.deepEqual(b(free.s, free.k).map((m) => m.value), [2]);
  const capped = one(6, lib2, { capStructureBonusAtKingdomLevel: true }, 3);
  assert.deepEqual(b(capped.s, capped.k).map((m) => m.value), [1]);
  const lvl9 = one(12, [built(REAL.library), built(REAL.library), built(REAL.library)], { capStructureBonusAtKingdomLevel: true }, 9);
  assert.deepEqual(b(lvl9.s, lvl9.k).map((m) => m.value), [2]);
});

test('structureBonuses: slowed and unpaid structures are ignored', () => {
  const { k, s } = one(6, [built(REAL.library), slowed(REAL.library), unpaid(REAL.jail)]);
  const out = b(s, k);
  assert.equal(out.length, 1);
  assert.equal(out[0].value, 1);
  assert.equal(out[0].name, 'Oakvale (Library)');
});

test('structureBonuses: capital included only with includeCapitalItemModifier, highest per skill/activity wins', () => {
  const k0 = kingdom([raw('cap', { type: 'capital' }), raw('s1')], {});
  const info = {
    cap: { name: 'Capital', blockLevel: 6, structures: [built(REAL.tavernLuxury), built(REAL.jail)] },
    s1: { name: 'Oakvale', blockLevel: 6, structures: [built(REAL.library), built({ ...REAL.tavernLuxury, id: 'tl2', skillBonusRules: [{ value: 1, skill: 'trade', activity: 'rest-and-relax' }] })] },
  };
  const [capital, current] = settlementsOf(k0, info, {});
  const without = structureBonuses(current, capital, k0);
  assert.equal(without.length, 3); // library + tl2 skill + tl2 activity
  assert.deepEqual(without.map((m) => m.name).sort(), ['Oakvale (Library)', 'Oakvale (Luxury Tavern)', 'Oakvale (Luxury Tavern)'].sort());
  const k1 = { ...k0, settings: { ...k0.settings, includeCapitalItemModifier: true } };
  const withCap = structureBonuses(current, capital, k1);
  const trade = withCap.find((m) => m.applyIf.some((e) => e.eq[1] === 'trade'));
  assert.equal(trade.value, 2);
  assert.equal(trade.name, 'Capital (Luxury Tavern)');
  const intrigue = withCap.find((m) => m.applyIf.some((e) => e.eq[1] === 'intrigue'));
  assert.equal(intrigue.value, 1);
  assert.ok(withCap.find((m) => m.value === 1 && m.name === 'Oakvale (Library)'));
  // no capital settlement: nothing extra, no throw
  assert.equal(structureBonuses(current, null, k1).length, 3);
  assert.equal(structureBonuses(current, undefined, k1).length, 3);
});

// ---------------------------------------------------------------- ruler / events

test('rulerBonus: highest leadershipActivityRules value of built structures, else 0', () => {
  assert.equal(rulerBonus([]), 0);
  assert.equal(rulerBonus(null), 0);
  const a = one(3, [built(REAL.library)]).s;
  assert.equal(rulerBonus([a]), 0);
  const p = one(3, [built(REAL.palace)]).s;
  assert.equal(rulerBonus([a, p]), 3);
  const unbuilt = one(3, []);
  const slow = settlementsOf(kingdom([raw('s1')]), { s1: { name: 'X', structures: [slowed(REAL.palace)] } }, {})[0];
  assert.equal(rulerBonus([unbuilt.s, slow]), 0);
});

test('structureEventBonus: sum of settlementEventRules capped at max item bonus', () => {
  assert.equal(structureEventBonus(null, kingdom([])), 0);
  const town = one(3, [built(REAL.watchtower), built(REAL.watchtowerStone)]);
  assert.equal(structureEventBonus(town.s, town.k), 1);
  const city = one(6, [built(REAL.watchtower), built(REAL.watchtowerStone)]);
  assert.equal(structureEventBonus(city.s, city.k), 2);
  const city3 = one(6, [built(REAL.watchtower), built(REAL.watchtower), built(REAL.watchtower)]);
  assert.equal(structureEventBonus(city3.s, city3.k), 2);
  const none = one(6, [slowed(REAL.watchtower)]);
  assert.equal(structureEventBonus(none.s, none.k), 0);
  const cappedByLevel = one(6, [built(REAL.watchtower), built(REAL.watchtower)], { capStructureBonusAtKingdomLevel: true }, 3);
  assert.equal(structureEventBonus(cappedByLevel.s, cappedByLevel.k), 1);
});

test('leaderEventBonus: 1 below level 9, 2 from 9, 3 from 15', () => {
  assert.deepEqual([1, 8, 9, 14, 15, 20].map(leaderEventBonus), [1, 1, 2, 2, 3, 3]);
});

// ---------------------------------------------------------------- consumption

const cons = (blocks, structures) => settlementConsumption([one(blocks, structures).s]);

test('settlementConsumption: base by size, no settlements -> zero', () => {
  assert.deepEqual(settlementConsumption([]), { total: 0, surplus: 0 });
  assert.deepEqual(settlementConsumption(null), { total: 0, surplus: 0 });
  assert.deepEqual(cons(1, []), { total: 1, surplus: 0 });
  assert.deepEqual(cons(3, []), { total: 2, surplus: 0 });
  assert.deepEqual(cons(6, []), { total: 4, surplus: 0 });
  assert.deepEqual(cons(12, []), { total: 6, surplus: 0 });
});

test('settlementConsumption: totals add across settlements', () => {
  const k = kingdom([raw('a'), raw('b')]);
  const list = settlementsOf(k, { a: { name: 'A', blockLevel: 3 }, b: { name: 'B', blockLevel: 6 } }, {});
  assert.deepEqual(settlementConsumption(list), { total: 6, surplus: 0 });
});

test('settlementConsumption: non-stacking reductions count once per structure (mills)', () => {
  assert.deepEqual(cons(6, [built(REAL.mill)]), { total: 3, surplus: 0 });
  assert.deepEqual(cons(6, [built(REAL.mill), built(REAL.mill)]), { total: 3, surplus: 0 });
  assert.deepEqual(cons(6, [built(REAL.mill), built(REAL.pierVk)]), { total: 2, surplus: 0 });
});

test('settlementConsumption: stacking reductions all count (consumptionReductionStacks)', () => {
  assert.deepEqual(cons(12, [built(REAL.fishingFleets), built(REAL.fishingFleets)]), { total: 4, surplus: 0 });
});

test('settlementConsumption: stacksWith de-duplicates non-stacking reductions', () => {
  const a = { id: 'a', consumptionReduction: 1, stacksWith: 'g' };
  const c = { id: 'c', consumptionReduction: 1, stacksWith: 'g' };
  assert.deepEqual(cons(12, [built(a), built(c)]), { total: 5, surplus: 0 });
});

test('settlementConsumption: ignoreConsumptionReductionOf removes the ignored structure', () => {
  assert.deepEqual(cons(6, [built(REAL.waterfront), built(REAL.pierVk)]), { total: 2, surplus: 0 });
  assert.deepEqual(cons(6, [built(REAL.pierVk)]), { total: 3, surplus: 0 });
});

test('settlementConsumption: reductions beyond consumption become surplus', () => {
  assert.deepEqual(cons(1, [built(REAL.waterfront)]), { total: 0, surplus: 1 });
  assert.deepEqual(cons(3, [built(REAL.waterfront), built(REAL.mill), built(REAL.fishingFleets)]), { total: 0, surplus: 2 });
});

test('settlementConsumption: slowed and unpaid structures reduce nothing', () => {
  assert.deepEqual(cons(6, [slowed(REAL.mill), unpaid(REAL.mill)]), { total: 4, surplus: 0 });
});

// ---------------------------------------------------------------- resource dice

const rd = (blocks, structures, on = true) => {
  const { k, s } = one(blocks, structures, { settlementsGenerateRd: on });
  return settlementResourceDice([s], k);
};

test('settlementResourceDice: 0 when settlementsGenerateRd is off or nothing to count', () => {
  assert.equal(rd(12, [built(REAL.palaceVk)], false), 0);
  assert.equal(settlementResourceDice([], kingdom([], { settlementsGenerateRd: true })), 0);
  assert.equal(settlementResourceDice(null, null), 0);
  assert.equal(settlementResourceDice([one(3, []).s], null), 0);
});

test('settlementResourceDice: villages never, towns min(limit,1)', () => {
  assert.equal(rd(1, [built(REAL.palaceVk)]), 0);
  assert.equal(rd(3, []), 0);
  assert.equal(rd(3, [built(REAL.castleVk)]), 1);
});

test('settlementResourceDice: cities max(1, min(limit,2))', () => {
  assert.equal(rd(6, []), 1);
  assert.equal(rd(6, [built(REAL.townHallVk)]), 2);
  assert.equal(rd(6, [built(REAL.palaceVk)]), 2);
});

test('settlementResourceDice: metropolises max(1, min(limit,4)); settlements add up', () => {
  assert.equal(rd(12, []), 1);
  assert.equal(rd(12, [built(REAL.castleVk)]), 3);
  assert.equal(rd(12, [built(REAL.palaceVk), built(REAL.castleVk)]), 4);
  const k = kingdom([raw('a'), raw('b'), raw('c')], { settlementsGenerateRd: true });
  const list = settlementsOf(k, {
    a: { name: 'A', blockLevel: 3, structures: [built(REAL.castleVk)] },
    b: { name: 'B', blockLevel: 6, structures: [] },
    c: { name: 'C', blockLevel: 12, structures: [built(REAL.palaceVk)] },
  }, {});
  assert.equal(settlementResourceDice(list, k), 1 + 1 + 4);
});

test('settlementResourceDice: like KMT, the civic limit counts every structure incl. slowed ones', () => {
  assert.equal(rd(3, [slowed(REAL.castleVk)]), 1);
});

// ---------------------------------------------------------------- storage

test('settlementStorage: sums built structures across settlements, ignores unbuilt', () => {
  assert.deepEqual(settlementStorage([]), { food: 0, lumber: 0, luxuries: 0, ore: 0, stone: 0 });
  assert.deepEqual(settlementStorage(null), { food: 0, lumber: 0, luxuries: 0, ore: 0, stone: 0 });
  const k = kingdom([raw('a'), raw('b')]);
  const list = settlementsOf(k, {
    a: { name: 'A', blockLevel: 3, structures: [built(REAL.granary), built(REAL.granary), built(REAL.foundry), slowed(REAL.lumberyard)] },
    b: { name: 'B', blockLevel: 3, structures: [built(REAL.lumberyard), built(REAL.stonemason), built(REAL.warehouse), unpaid(REAL.foundry), built(REAL.library)] },
  }, {});
  assert.deepEqual(settlementStorage(list), { food: 2, lumber: 1, luxuries: 1, ore: 1, stone: 1 });
});

test('no settlements: every export returns zero/empty', () => {
  const k = kingdom([]);
  const list = settlementsOf(k, {}, {});
  assert.deepEqual(list, []);
  assert.deepEqual(structureBonuses(undefined, undefined, k), []);
  assert.equal(rulerBonus(list), 0);
  assert.equal(structureEventBonus(undefined, k), 0);
  assert.deepEqual(settlementConsumption(list), { total: 0, surplus: 0 });
  assert.equal(settlementResourceDice(list, k), 0);
  assert.deepEqual(settlementStorage(list), { food: 0, lumber: 0, luxuries: 0, ore: 0, stone: 0 });
});
