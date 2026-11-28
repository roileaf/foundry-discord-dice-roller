import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SKILLS,
  SKILL_ABILITY,
  controlDC,
  sizeBand,
  evalApplyIf,
  stack,
  skillModifiers,
  skippedModifiers,
  resolveDc,
  parseEffects,
  outcomeModifiers,
  unrestIncrease,
  buildKingdom,
  kingdomEvents,
} from './kingdom.js';
import { KMT, automatedKingdom } from './fixtures/kingdom-kmt.js';
import { REAL_EVENTS } from './fixtures/kingdom-events.js';

const leader = (extra = {}) => ({ uuid: 'Actor.x', vacant: false, invested: false, type: 'pc', ...extra });

function makeK() {
  return {
    name: 'Testland',
    level: 5,
    size: 30,
    atWar: false,
    unrest: 6,
    fame: { now: 1, next: 0, type: 'famous' },
    resourcePoints: { now: 10, next: 2 },
    resourceDice: { now: 4, next: 1 },
    consumption: { armies: 1, now: 3, next: 0 },
    commodities: { now: { food: 1, lumber: 2, luxuries: 3, ore: 4, stone: 5 }, next: {} },
    workSites: {
      farmlands: { quantity: 2, resources: 1 },
      lumberCamps: { quantity: 1, resources: 0 },
      mines: { quantity: 0, resources: 0 },
      quarries: { quantity: 3, resources: 0 },
      luxurySources: { quantity: 1, resources: 0 },
    },
    abilityScores: { culture: 14, economy: 12, loyalty: 10, stability: 16 },
    skillRanks: { trade: 1, politics: 0 },
    ruin: {
      corruption: { value: 0, threshold: 10, penalty: 0 },
      crime: { value: 3, threshold: 10, penalty: 1 },
      decay: { value: 0, threshold: 10, penalty: 0 },
      strife: { value: 0, threshold: 10, penalty: 0 },
    },
    leaders: {
      ruler: leader(),
      counselor: leader({ invested: true }),
      emissary: leader(),
      general: leader(),
      magister: leader(),
      treasurer: leader({ uuid: null, vacant: true }),
      viceroy: leader(),
      warden: leader(),
    },
    settings: { proficiencyMode: 'none' },
    modifiers: [
      {
        name: 'Collect Taxes',
        type: 'circumstance',
        value: 1,
        applyIf: [{ eq: ['@ability', 'economy'] }],
        enabled: true,
        turns: 1,
      },
    ],
    groups: [{ name: 'Elves', negotiationDC: 12 }],
    activityBlacklist: [],
    homebrewActivities: [],
    turnsWithoutEvent: 1,
  };
}

const activity = (id, extra = {}) => ({
  id,
  title: `activities.${id}.title`,
  phase: 'commerce',
  dc: 'control',
  fortune: false,
  oncePerRound: false,
  skills: { trade: 1 },
  success: { msg: `activities.${id}.success.msg` },
  ...extra,
});

const localize = (key) => `L:${key}`;

test('SKILLS and SKILL_ABILITY', () => {
  assert.equal(SKILLS.length, 16);
  assert.equal(SKILL_ABILITY.trade, 'economy');
  assert.equal(SKILL_ABILITY.politics, 'loyalty');
  assert.equal(SKILL_ABILITY.agriculture, 'stability');
  assert.equal(SKILL_ABILITY.arts, 'culture');
  for (const s of SKILLS) assert.ok(SKILL_ABILITY[s], s);
});

test('controlDC uses level, size band and ruler vacancy', () => {
  const K = makeK();
  assert.equal(controlDC(K), 22);
  K.leaders.ruler.vacant = true;
  assert.equal(controlDC(K), 24);
});

test('controlDC uses level - 1 below level 5', () => {
  const K = makeK();
  K.level = 3;
  K.size = 5;
  assert.equal(controlDC(K), 14 + 2 + 0 + 0);
});

test('sizeBand', () => {
  assert.deepEqual(sizeBand(30), { die: 'd8', storage: 12, sizeMod: 2 });
  assert.equal(sizeBand(9).die, 'd4');
  assert.equal(sizeBand(100).die, 'd12');
  assert.deepEqual(sizeBand(10), { die: 'd6', storage: 8, sizeMod: 1 });
  assert.deepEqual(sizeBand(50), { die: 'd10', storage: 16, sizeMod: 3 });
});

test('evalApplyIf', () => {
  assert.equal(evalApplyIf([{ eq: ['@ability', 'economy'] }], { ability: 'economy' }), true);
  assert.equal(evalApplyIf([{ eq: ['@ability', 'economy'] }], { ability: 'culture' }), false);
  assert.equal(evalApplyIf([{ eq: ['@leader', 'ruler'] }], {}), null);
  assert.equal(evalApplyIf([{ hasRollOption: 'x' }], {}), null);
  assert.equal(evalApplyIf([], {}), true);
  assert.equal(evalApplyIf(undefined, {}), true);
  assert.equal(evalApplyIf([{ in: ['@skill', ['trade', 'arts']] }], { skill: 'arts' }), true);
  assert.equal(evalApplyIf([{ not: { eq: ['@skill', 'trade'] } }], { skill: 'arts' }), true);
  assert.equal(evalApplyIf([{ some: [{ eq: ['@skill', 'trade'] }, { eq: ['@skill', 'arts'] }] }], { skill: 'arts' }), true);
  assert.equal(evalApplyIf([{ all: [{ eq: ['@skill', 'trade'] }, { eq: ['@skill', 'arts'] }] }], { skill: 'arts' }), false);
  assert.equal(evalApplyIf([{ gte: ['@x', 1] }], {}), null);
});

test('stack: best bonus and worst penalty per type, untyped all', () => {
  assert.equal(
    stack([
      { type: 'status', value: 2 },
      { type: 'status', value: 1 },
      { type: 'status', value: -1 },
      { type: 'status', value: -3 },
      { type: 'untyped', value: 1 },
      { type: 'untyped', value: 1 },
    ]),
    1,
  );
  assert.equal(stack([]), 0);
});

test('skillModifiers: trade totals every piece', () => {
  const K = makeK();
  const sm = skillModifiers(K);
  assert.equal(sm.trade.mod, 5);
  assert.equal(sm.trade.rank, 1);
  assert.equal(sm.trade.ability, 'economy');
  const byType = Object.fromEntries(sm.trade.breakdown.map((b) => [b.type, b.value]));
  assert.deepEqual(byType, { ability: 1, proficiency: 7, vacancy: -1, status: -2, item: -1, circumstance: 1 });
  assert.equal(sm.trade.breakdown.reduce((a, b) => a + b.value, 0), 5);
  assert.ok(sm.trade.breakdown.every((b) => typeof b.label === 'string' && b.label));
});

test('skillModifiers: untrained politics in mode none', () => {
  assert.equal(skillModifiers(makeK()).politics.mod, -2);
  assert.equal(Object.keys(skillModifiers(makeK())).length, 16);
});

test('skillModifiers: untrained proficiency modes, invested status, vacant ruler', () => {
  const K = makeK();
  K.unrest = 0;
  K.settings.proficiencyMode = 'half';
  assert.equal(skillModifiers(K).politics.mod, 0 + 2);
  K.settings.proficiencyMode = 'full';
  assert.equal(skillModifiers(K).politics.mod, 5);
  // counselor invested at level 5: +1 status to culture skills
  assert.equal(skillModifiers(K).arts.mod, 2 + 1 + 5);
  K.level = 8;
  assert.equal(skillModifiers(K).arts.mod, 2 + 2 + 8);
  K.level = 16;
  assert.equal(skillModifiers(K).arts.mod, 2 + 3 + 16);
  // ruler vacant: treasurer vacancy becomes -2 on economy
  K.level = 5;
  K.leaders.ruler.vacant = true;
  K.settings.proficiencyMode = 'none';
  assert.equal(skillModifiers(K).trade.mod, 1 + 7 - 2 - 1 + 1);
});

test('skillModifiers: unrest bands', () => {
  const K = makeK();
  K.modifiers = [];
  K.ruin.crime.penalty = 0;
  K.leaders.treasurer = leader();
  for (const [unrest, pen] of [[0, 0], [1, 1], [4, 1], [5, 2], [10, 3], [15, 4]]) {
    K.unrest = unrest;
    assert.equal(skillModifiers(K).trade.mod, 1 + 7 - pen, `unrest ${unrest}`);
  }
});

test('skippedModifiers lists unsupported conditions and automateStats', () => {
  const K = makeK();
  assert.deepEqual(skippedModifiers(K), []);
  K.modifiers.push({ name: 'Leader thing', type: 'status', value: 1, applyIf: [{ eq: ['@leader', 'ruler'] }], enabled: true });
  K.modifiers.push({ name: 'Disabled', type: 'status', value: 1, applyIf: [{ eq: ['@leader', 'ruler'] }], enabled: false });
  const skipped = skippedModifiers(K);
  assert.equal(skipped.length, 1);
  assert.match(skipped[0], /Leader thing/);
  assert.equal(skillModifiers(K).trade.mod, 5);

  K.settings.automateStats = true;
  const b = buildKingdom(K, [], { localize, events: [] });
  assert.ok(b.skipped.some((s) => /taken as stored/i.test(s)));
  assert.ok(b.skipped.some((s) => /Leader thing/.test(s)));
});

// A full kingdom (leaders, resources) whose stats Kingmaker Tools automates.
function automatedFull(extra = {}) {
  const base = makeK();
  return { ...base, ...automatedKingdom(), unrest: 0, ruin: automatedKingdom().ruin, modifiers: [], leaders: base.leaders, ...extra };
}

test('buildKingdom: automateStats uses the computed scores, ranks and ruin thresholds', () => {
  const K = automatedFull();
  K.leaders.treasurer = leader(); // nothing vacant
  K.leaders.counselor = leader();
  const b = buildKingdom(K, [], { localize, events: [], kmt: KMT });
  // economy 14 (+2), trade rank 3 at level 5 (+11)
  assert.equal(b.skills.trade.rank, 3);
  assert.equal(b.skills.trade.mod, 13);
  assert.deepEqual(b.skills.trade.breakdown.find((p) => p.type === 'ability'), { label: 'Economy', value: 2, type: 'ability' });
  // culture 12 (+1), magic trained by a feat (+7)
  assert.equal(b.skills.magic.mod, 8);
  // stored stats would give an untrained, +0 warfare: loyalty 14 still counts
  assert.equal(b.skills.warfare.mod, 2);
  assert.deepEqual(
    Object.fromEntries(Object.entries(b.ruin).map(([r, v]) => [r, v.threshold])),
    { corruption: 10, crime: 12, decay: 13, strife: 11 },
  );
  assert.ok(!b.skipped.some((s) => /taken as stored/i.test(s)));
  // 4 + level 5 + 1 from the oligarchy's Insider Trading feat + 4 resource dice now
  assert.equal(b.resourceDiceCount, 14);
});

test('buildKingdom: automateStats without Kingmaker Tools data keeps stored stats and says so', () => {
  const b = buildKingdom(automatedFull(), [], { localize, events: [] });
  assert.equal(b.skills.trade.rank, 0);
  assert.ok(b.skipped.some((s) => /taken as stored/i.test(s)));
});

test('buildKingdom: automateStats off ignores the computed values', () => {
  const K = automatedFull({ skillRanks: { trade: 2 } });
  K.settings = { ...K.settings, automateStats: false };
  const b = buildKingdom(K, [], { localize, events: [], kmt: KMT });
  assert.equal(b.skills.trade.rank, 2);
  assert.equal(b.ruin.crime.threshold, 10);
});

test('buildKingdom: consumption counts consumption modifiers and names what it cannot compute', () => {
  const K = makeK();
  K.modifiers.push(
    { name: 'Feast', type: 'untyped', value: 2, selector: 'consumption', enabled: true },
    { name: 'Granary', type: 'untyped', value: -1, selector: 'consumption', enabled: false },
    { name: 'Odd', type: 'untyped', value: 1, selector: 'consumption', enabled: true, applyIf: [{ eq: ['@leader', 'ruler'] }] },
  );
  const b = buildKingdom(K, [], { localize, events: [] });
  // 3 now + 1 armies + 2 Feast - 2 farmlands - 1 food
  assert.equal(b.consumption.modifiers, 2);
  assert.equal(b.consumption.total, 3);
  assert.ok(b.consumption.unknown.some((u) => /Odd/.test(u)));
  // floored at 0
  K.workSites.farmlands = { quantity: 20, resources: 0 };
  assert.equal(buildKingdom(K, [], { localize, events: [] }).consumption.total, 0);
});

test('buildKingdom: worksite income adds resource hexes and the luxury feat bonus', () => {
  const K = makeK();
  K.workSites.mines = { quantity: 2, resources: 1 };
  K.workSites.luxurySources = { quantity: 1, resources: 1 };
  const b = buildKingdom(K, [], { localize, events: [] });
  assert.deepEqual(b.worksites, { lumber: 1, luxuries: 2, ore: 3, stone: 3 });
  const L = automatedFull({ workSites: K.workSites, bonusFeats: [{ id: 'quality-of-life', ruinThresholdIncreases: [] }] });
  assert.equal(buildKingdom(L, [], { localize, events: [], kmt: KMT }).worksites.luxuries, 3);
});

test('buildKingdom: realm data from the Kingmaker module replaces sheet worksites and size', () => {
  const K = makeK();
  const realm = { size: 52, worksites: { farmlands: { quantity: 1, resources: 0 }, lumberCamps: { quantity: 4, resources: 1 }, mines: { quantity: 0, resources: 0 }, quarries: { quantity: 0, resources: 0 }, luxurySources: { quantity: 0, resources: 0 } } };
  const b = buildKingdom(K, [], { localize, events: [], realm });
  assert.equal(b.size, 52);
  assert.equal(b.resourceDie, 'd10');
  assert.deepEqual(b.storage, { food: 16, lumber: 16, luxuries: 16, ore: 16, stone: 16 });
  assert.equal(b.worksites.lumber, 5);
  assert.equal(b.consumption.farmlands, 1);
});

test('buildKingdom: collect still names unread realm tiles', () => {
  const K = makeK();
  K.settings = { ...K.settings, automateResources: 'tileBased', realmSceneId: 'S' };
  const b = buildKingdom(K, [], { localize, events: [], realmUnread: true });
  assert.ok(b.collectUnknown.some((u) => /realm/i.test(u)));
});

test('kingdomEvents: homebrew events replace built-ins, blacklisted ones are dropped', () => {
  const builtin = [
    { id: 'a', name: 'events.a.name', description: 'events.a.desc' },
    { id: 'b', name: 'events.b.name', description: 'events.b.desc' },
    { id: 'c', name: 'events.c.name', description: 'events.c.desc' },
  ];
  const K = { homebrewKingdomEvents: [{ id: 'b', name: 'My B', description: '<p>Home</p>' }, { id: 'h', name: 'New', description: 'x' }], kingdomEventBlacklist: ['c', 'h'] };
  const events = kingdomEvents(K, builtin, localize);
  assert.deepEqual(events.map((e) => e.id).sort(), ['a', 'b']);
  const b = events.find((e) => e.id === 'b');
  assert.deepEqual([b.id, b.title, b.text], ['b', 'My B', 'Home']);
  assert.equal(events.find((e) => e.id === 'a').title, 'L:events.a.name');
});

test('resolveDc', () => {
  const K = makeK();
  assert.equal(resolveDc({ dc: 'control', dcAdjustment: 2 }, K, 22), 24);
  assert.equal(resolveDc({ dc: 'control' }, K, 22), 22);
  assert.equal(resolveDc({ dc: '15' }, K, 22), 15);
  assert.equal(resolveDc({ dc: 20 }, K, 22), 20);
  assert.equal(resolveDc({ dc: 'custom' }, K, 22), 'custom');
  assert.equal(resolveDc({ dc: 'none' }, K, 22), null);
  assert.equal(resolveDc({ dc: 'negotiation' }, K, 22), 'negotiation');
  assert.equal(resolveDc({ dc: 'negotiationOrControl' }, K, 22), 'negotiationOrControl');
  assert.equal(resolveDc({ dc: 'scouting' }, K, 22), 'custom');
  assert.equal(resolveDc({ dc: 'event' }, K, 22), 'custom');
});

test('parseEffects', () => {
  const r = parseEffects(
    '<p>You gain @gain1d4Unrest and @lose2ResourcePointsNextTurn. @gain1SquattersEvent See @UUID[Compendium.pf2e.x.Item.abc]{Treasure} &amp; @Check[type:flat|dc:11].</p>',
  );
  assert.deepEqual(r.effects, [
    { resource: 'Unrest', amount: '1d4', sign: 1, nextTurn: false, label: 'gain 1d4 Unrest' },
    { resource: 'ResourcePoints', amount: 2, sign: -1, nextTurn: true, label: 'lose 2 RP next turn' },
    { manual: true, label: 'gain 1 Squatters Event' },
  ]);
  assert.equal(
    r.text,
    'You gain gain 1d4 Unrest and lose 2 RP next turn. gain 1 Squatters Event See Treasure & DC 11 flat check.',
  );
});

test('parseEffects: XP tokens are manual notes', () => {
  const r = parseEffects('@gain2Xp and @lose1XpNextTurn');
  assert.deepEqual(r.effects, [
    { manual: true, label: 'gain 2 XP' },
    { manual: true, label: 'lose 1 XP next turn' },
  ]);
});

test('evalApplyIf: and / or', () => {
  const both = [{ and: [{ eq: ['@skill', 'trade'] }, { eq: ['@phase', 'commerce'] }] }];
  assert.equal(evalApplyIf(both, { skill: 'trade', phase: 'commerce' }), true);
  assert.equal(evalApplyIf(both, { skill: 'trade', phase: 'army' }), false);
  const either = [{ or: [{ eq: ['@skill', 'trade'] }, { eq: ['@skill', 'arts'] }] }];
  assert.equal(evalApplyIf(either, { skill: 'arts' }), true);
  assert.equal(evalApplyIf(either, { skill: 'magic' }), false);
  assert.equal(evalApplyIf([{ or: [{ eq: ['@leader', 'x'] }] }], {}), null);
});

test('and/or modifiers over supported keys are applied, not skipped', () => {
  const K = makeK();
  K.modifiers = [
    { name: 'AndOr', type: 'item', value: 2, enabled: true,
      applyIf: [{ and: [{ or: [{ eq: ['@skill', 'trade'] }, { eq: ['@skill', 'arts'] }] }, { not: { eq: ['@phase', 'x'] } }] }] },
  ];
  assert.deepEqual(skippedModifiers(K), []);
  const b = buildKingdom(K, [activity('a')], { localize, events: [] });
  assert.equal(b.activities[0].mods.trade, 2);
});

test('activities carry dcAdjustment; negotiation stays a string', () => {
  const K = makeK();
  const b = buildKingdom(K, [
    activity('request-foreign-aid', { dc: 'negotiation', dcAdjustment: 2 }),
    activity('plain'),
  ], { localize, events: [] });
  const a = b.activities.find((x) => x.id === 'request-foreign-aid');
  assert.equal(a.dc, 'negotiation');
  assert.equal(a.dcAdjustment, 2);
  assert.equal(b.activities.find((x) => x.id === 'plain').dcAdjustment, 0);
});

test('parseEffects: paragraphs, lists, multiple and rolled dice', () => {
  const r = parseEffects('<p>One</p><ul><li>a @gainMultiple2ResourcePoints</li><li>b @gain2RolledResourceDice</li></ul>');
  assert.equal(r.text, 'One\n- a gain 2 RP (multiple)\n- b gain 2 rolled RD');
  assert.deepEqual(r.effects[0], { manual: true, label: 'gain 2 RP (multiple)' });
  assert.equal(r.effects[1].resource, 'RolledResourceDice');
  assert.deepEqual(parseEffects(''), { text: '', effects: [] });
  assert.deepEqual(parseEffects(undefined), { text: '', effects: [] });
  assert.equal(parseEffects('@gain1FameNextTurn').effects[0].label, 'gain 1 Fame next turn');
});

test('outcomeModifiers keeps enabled modifiers with a label', () => {
  const m = { name: 'n', buttonLabel: '+1 Circumstance to Economy', enabled: true, value: 1, type: 'circumstance' };
  const off = { name: 'off', enabled: false };
  assert.deepEqual(outcomeModifiers([m, off]), [{ modifier: m, label: '+1 Circumstance to Economy' }]);
  assert.equal(outcomeModifiers([{ name: 'Only name' }])[0].label, 'Only name');
  assert.deepEqual(outcomeModifiers(undefined), []);
  assert.equal(outcomeModifiers([m], localize)[0].label, 'L:+1 Circumstance to Economy');
});

test('unrestIncrease', () => {
  const K = makeK();
  let u = unrestIncrease(K);
  assert.equal(u.total, 0);
  assert.deepEqual(u.parts, []);
  assert.ok(u.unknown.length >= 2);
  K.atWar = true;
  K.leaders.ruler.vacant = true;
  u = unrestIncrease(K);
  assert.equal(u.total, 2);
  assert.equal(u.parts.length, 2);
});

test('buildKingdom: snapshot shape', () => {
  const K = makeK();
  const b = buildKingdom(K, [activity('collect-taxes')], { localize, events: [{ id: 'e', title: 'T', text: 'x' }] });
  assert.equal(b.name, 'Testland');
  assert.equal(b.level, 5);
  assert.equal(b.controlDC, 22);
  assert.equal(b.size, 30);
  assert.equal(b.unrest, 6);
  assert.deepEqual(b.fame, { now: 1, next: 0, type: 'famous' });
  assert.deepEqual(b.resourcePoints, { now: 10, next: 2 });
  assert.deepEqual(b.resourceDice, { now: 4, next: 1 });
  assert.equal(b.resourceDie, 'd8');
  assert.equal(b.resourceDiceCount, 13);
  // Kingmaker Tools' calculateConsumption: now + armies (+ settlements + modifiers) - farmlands - food sources
  assert.deepEqual(b.consumption, { armies: 1, now: 3, next: 0, settlements: 0, modifiers: 0, farmlands: 2, food: 1, total: 1, unknown: [] });
  assert.deepEqual(b.commodities, { food: 1, lumber: 2, luxuries: 3, ore: 4, stone: 5 });
  assert.deepEqual(b.storage, { food: 12, lumber: 12, luxuries: 12, ore: 12, stone: 12 });
  // collect income per commodity (worksites + resource hexes); no food
  assert.deepEqual(b.worksites, { lumber: 1, luxuries: 1, ore: 0, stone: 3 });
  assert.deepEqual(b.collectUnknown, []);
  assert.deepEqual(b.ruin.crime, { value: 3, threshold: 10, penalty: 1 });
  assert.deepEqual(Object.keys(b.ruin).sort(), ['corruption', 'crime', 'decay', 'strife']);
  assert.deepEqual(b.leaders.treasurer, { vacant: true, invested: false, uuid: null, actorId: null, name: null });
  assert.deepEqual(b.leaders.counselor, { vacant: false, invested: true, uuid: 'Actor.x', actorId: null, name: null });
  assert.equal(Object.keys(b.leaders).length, 8);
  assert.equal(b.skills.trade.mod, 5);
  assert.deepEqual(b.groups, [{ name: 'Elves', negotiationDC: 12 }]);
  assert.equal(b.eventDC, 11);
  assert.deepEqual(b.unrestIncrease.unknown.length >= 2, true);
  assert.equal(b.creativeSolutions, 0);
  assert.equal(b.supernaturalSolutions, 0);
  assert.deepEqual(b.events, [{ id: 'e', title: 'T', text: 'x', mods: {} }]);
  const a = b.activities[0];
  assert.equal(a.id, 'collect-taxes');
  assert.equal(a.title, 'L:activities.collect-taxes.title');
  assert.equal(a.phase, 'commerce');
  assert.equal(a.dc, 22);
  assert.deepEqual(a.skills, { trade: 1 });
  assert.equal(a.outcomes.success.text, 'L:activities.collect-taxes.success.msg');
  assert.deepEqual(a.outcomes.criticalFailure, { text: '', effects: [], modifiers: [] });
});

test('buildKingdom: eventDC defaults and floor', () => {
  const K = makeK();
  K.turnsWithoutEvent = 0;
  assert.equal(buildKingdom(K, [], { localize, events: [] }).eventDC, 16);
  K.turnsWithoutEvent = 10;
  assert.equal(buildKingdom(K, [], { localize, events: [] }).eventDC, 1);
  K.settings.eventDc = 20;
  K.settings.eventDcStep = 2;
  K.turnsWithoutEvent = 3;
  assert.equal(buildKingdom(K, [], { localize, events: [] }).eventDC, 14);
});

test('buildKingdom: activity-scoped modifier adds only the stacking difference', () => {
  const K = makeK();
  K.modifiers.push({
    name: 'Extra',
    type: 'circumstance',
    value: 2,
    applyIf: [{ eq: ['@activity', 'collect-taxes'] }],
    enabled: true,
  });
  const b = buildKingdom(K, [activity('collect-taxes'), activity('other', { skills: { trade: 1, arts: 0 } })], {
    localize,
    events: [],
  });
  assert.equal(b.activities.find((x) => x.id === 'collect-taxes').mods.trade, 1);
  assert.deepEqual(b.activities.find((x) => x.id === 'other').mods, {});
  assert.equal(b.skills.trade.mod, 5);
  assert.deepEqual(b.skipped, []);
});

test('buildKingdom: phase vacancy penalties apply to that phase only', () => {
  const K = makeK();
  K.leaders.general.vacant = true;
  K.leaders.magister.vacant = true;
  K.leaders.warden.vacant = true;
  const b = buildKingdom(
    K,
    [
      activity('war', { phase: 'army', skills: { warfare: 1 } }),
      activity('reg', { phase: 'region', skills: { wilderness: 1 } }),
      activity('com', { phase: 'commerce', skills: { trade: 1 } }),
    ],
    { localize, events: [] },
  );
  const get = (id) => b.activities.find((x) => x.id === id);
  assert.equal(get('war').mods.warfare, -4);
  assert.equal(get('reg').mods.wilderness, -4);
  assert.deepEqual(get('com').mods, {});
});

test('buildKingdom: filters none, blacklist; homebrew replaces built-in', () => {
  const K = makeK();
  K.activityBlacklist = ['blacklisted'];
  K.homebrewActivities = [
    activity('control', { title: 'My Control', success: { msg: 'my text' }, dc: '18' }),
  ];
  const b = buildKingdom(
    K,
    [activity('control'), activity('none-dc', { dc: 'none' }), activity('blacklisted'), activity('plain')],
    { localize, events: [] },
  );
  assert.deepEqual(b.activities.map((x) => x.id).sort(), ['control', 'plain']);
  const c = b.activities.find((x) => x.id === 'control');
  assert.equal(c.title, 'My Control');
  assert.equal(c.dc, 18);
  assert.equal(c.outcomes.success.text, 'my text');
});

test('buildKingdom: effects and modifiers in outcomes', () => {
  const K = makeK();
  const act = activity('x', {
    success: {
      msg: 'activities.x.success.msg',
      modifiers: [{ buttonLabel: 'activities.x.btn', name: 'n', enabled: true, value: 1, type: 'circumstance' }],
    },
  });
  const loc = (k) => (k === 'activities.x.success.msg' ? '<p>Get @gain1Fame.</p>' : `L:${k}`);
  const o = buildKingdom(K, [act], { localize: loc, events: [] }).activities[0].outcomes.success;
  assert.equal(o.text, 'Get gain 1 Fame.');
  assert.equal(o.effects[0].resource, 'Fame');
  assert.equal(o.modifiers[0].label, 'L:activities.x.btn');
});

test('buildKingdom: leaders carry the holder actor id and name from leaderActor', () => {
  const b = buildKingdom(makeK(), [], { leaderActor: (uuid) => (uuid === 'Actor.x' ? { actorId: 'x', name: 'Valeros' } : null) });
  assert.deepEqual(b.leaders.counselor, { vacant: false, invested: true, uuid: 'Actor.x', actorId: 'x', name: 'Valeros' });
  assert.deepEqual(b.leaders.treasurer, { vacant: true, invested: false, uuid: null, actorId: null, name: null });
});

test('a leader supported by a feat or the government is not vacant (Control DC, penalties)', () => {
  const k = makeK();
  k.leaders.ruler = { uuid: null, vacant: true, invested: false, type: 'pc' };
  assert.equal(controlDC(k), 24);
  assert.equal(controlDC({ ...k, government: { ...(k.government ?? {}), featSupportedLeader: 'ruler' } }), 22);
  assert.equal(controlDC({ ...k, bonusFeats: [{ id: 'civil-service', supportedLeader: 'ruler' }] }), 22);
  assert.equal(controlDC({ ...k, features: [{ id: 'some-feature', supportedLeader: 'ruler' }] }), 22);
  const t = makeK();
  t.bonusFeats = [{ id: 'civil-service', supportedLeader: 'treasurer' }];
  assert.equal(skillModifiers(t).trade.mod, skillModifiers(makeK()).trade.mod + 1); // no treasurer vacancy −1
});

// ---------------------------------------------------------------- settlements (v2)

const S = (structures, extra = {}) => ({ name: 'Oakvale', type: 'settlement', level: 1, size: 'village', built: structures, maximumCivicRdLimit: 0, sceneId: 's1', ...extra });
const withSettlements = (all, current = all[0] ?? null, capital = null) => ({ all, current, capital });
const tradePlus = { id: 'market', name: 'Market', skillBonusRules: [{ value: 1, skill: 'trade' }] };
const taxBonus = { id: 'counting-house', name: 'Counting House', activityBonusRules: [{ value: 1, activity: 'collect-taxes' }] };
const activityWith = (id) => ({ id, title: id, phase: 'region', skills: { trade: 0, politics: 0 }, dc: 'control', outcomes: {} });
const build = (K, settlements, acts = []) => buildKingdom(K, acts, { localize, events: [], ...(settlements ? { settlements } : {}) });

test('buildKingdom: a structure item bonus raises the skill; an existing item bonus does not stack', () => {
  const K = makeK();
  const before = build(K).skills;
  const after = build(K, withSettlements([S([tradePlus])])).skills;
  assert.equal(after.trade.mod, before.trade.mod + 1);
  assert.equal(after.politics.mod, before.politics.mod);
  const K2 = makeK();
  K2.modifiers.push({ name: 'Sheet item', type: 'item', value: 1, enabled: true, applyIf: [{ eq: ['@skill', 'trade'] }] });
  assert.equal(build(K2, withSettlements([S([tradePlus])])).skills.trade.mod, build(K2).skills.trade.mod);
});

test('buildKingdom: an activity bonus lands in activities[id].mods', () => {
  const b = build(makeK(), withSettlements([S([taxBonus])]), [activityWith('collect-taxes'), activityWith('other')]);
  const taxes = b.activities.find((a) => a.id === 'collect-taxes');
  assert.equal(taxes.mods.trade, 1);
  assert.equal(taxes.mods.politics, 1);
  assert.deepEqual(b.activities.find((a) => a.id === 'other').mods, {});
});

test('buildKingdom: the ruler bonus comes from any settlement and the active settlement is named', () => {
  const palace = { id: 'palace', name: 'Palace', leadershipActivityRules: [{ value: 3 }] };
  const a = S([], { sceneId: 'a', name: 'Alpha' });
  const c = S([palace], { sceneId: 'c', name: 'Cap', type: 'capital' });
  const b = build(makeK(), withSettlements([a, c], a, c));
  assert.deepEqual(b.leaderMods, { ruler: 3 });
  assert.deepEqual(b.settlement, { name: 'Alpha', type: 'settlement', sceneId: 'a' });
  const none = build(makeK());
  assert.deepEqual(none.leaderMods, { ruler: 0 });
  assert.equal(none.settlement, null);
});

test('buildKingdom: settlements add consumption, resource dice and storage', () => {
  const K = makeK();
  K.settings = { ...K.settings, settlementsGenerateRd: true };
  const base = build(K);
  const granary = { id: 'granary', name: 'Granary', storage: { food: 2 } };
  const b = build(K, withSettlements([S([granary], { level: 3, size: 'town', maximumCivicRdLimit: 1 })]));
  assert.equal(b.consumption.settlements, 2);
  assert.equal(b.consumption.total, base.consumption.total + 2);
  assert.equal(b.resourceDiceCount, base.resourceDiceCount + 1);
  assert.deepEqual(b.storage, { food: 14, lumber: 12, luxuries: 12, ore: 12, stone: 12 });
  assert.ok(!b.consumption.unknown.some((u) => /settlement/i.test(u)));
});

test('buildKingdom: no usable settlements gives base storage per commodity and no settlement notes', () => {
  const K = makeK();
  K.settlements = [{ sceneId: 'gone' }];
  K.settings = { ...K.settings, settlementsGenerateRd: true };
  const b = build(K);
  assert.deepEqual(b.storage, { food: 12, lumber: 12, luxuries: 12, ore: 12, stone: 12 });
  assert.equal(b.leaderMods.ruler, 0);
  assert.ok(!b.collectUnknown.some((u) => /settlement|resource dice|storage/i.test(u)));
  assert.ok(!b.consumption.unknown.some((u) => /settlement/i.test(u)));
});

// ---------------------------------------------------------------------------
// events (Kingmaker Tools' real events.json entries)

const settlementAt = (sceneId, ids = []) => ({
  sceneId, name: `S-${sceneId}`, type: 'settlement', level: 3, size: 'town', built: ids.map((id) => ({ id })),
});
const withSettlement = (cur) => ({ all: [cur], current: cur, capital: null });

test('kingdomEvents: the real cult-activity entry builds with stages and outcomes parsed', () => {
  const [e] = kingdomEvents({}, REAL_EVENTS.filter((x) => x.id === 'cult-activity'), localize);
  assert.equal(e.id, 'cult-activity');
  assert.equal(e.title, 'L:events.cult-activity.name');
  assert.equal(e.modifier, 1);
  assert.deepEqual(e.traits, ['continuous', 'dangerous', 'settlement']);
  assert.equal(e.continuous, true);
  assert.equal(e.settlementTrait, true);
  assert.deepEqual(e.resolvedOn, ['criticalSuccess']);
  assert.equal(e.stages.length, 2);
  assert.equal(e.stages[0].leader, 'magister');
  assert.deepEqual(e.stages[0].skills, ['intrigue']);
  assert.deepEqual(e.stages[1].skills, ['folklore']);
  const crit = e.stages[0].outcomes.criticalSuccess;
  assert.equal(crit.text, 'L:events.cult-activity.stage-0.criticalSuccess.msg');
  assert.deepEqual(crit.effects, []);
  assert.equal(crit.modifiers.length, 1);
  assert.equal(crit.modifiers[0].modifier.value, 5);
  assert.equal(e.stages[0].outcomes.failure.text, 'L:events.cult-activity.stage-0.failure.msg');
  assert.deepEqual(e.stages[0].outcomes.failure.modifiers, []);
});

test('kingdomEvents: homebrew events keep plain text and default their traits', () => {
  const K = { homebrewKingdomEvents: [{ id: 'h', name: 'Mine', description: '<p>Home</p>', stages: [{ leader: 'ruler', skills: ['trade'], success: { msg: 'You gain @gain1Fame.' } }] }] };
  const [e] = kingdomEvents(K, [], localize);
  assert.equal(e.title, 'Mine');
  assert.equal(e.text, 'Home');
  assert.deepEqual(e.traits, []);
  assert.equal(e.continuous, false);
  assert.equal(e.settlementTrait, false);
  assert.deepEqual(e.resolvedOn, []);
  assert.equal(e.stages[0].outcomes.success.effects[0].resource, 'Fame');
});

const eventSnapshot = (kingdomExtra, settlements) => {
  const K = { ...makeK(), unrest: 0, modifiers: [], ...kingdomExtra };
  return buildKingdom(K, [civicActivity], { localize, events: kingdomEvents(K, REAL_EVENTS, localize), settlements });
};
const civicActivity = activity('civic-thing', { phase: 'civic', skills: { trade: 1, industry: 1 } });

test('buildKingdom: event mods follow the structures of the current settlement', () => {
  const noDump = eventSnapshot({}, withSettlement(settlementAt('A', [])));
  const plague0 = noDump.events.find((e) => e.id === 'plague');
  assert.equal(plague0.mods.trade, -3); // no dump (-4 item) replaces the Crime ruin item penalty (-1) already counted
  const sewer = eventSnapshot({}, withSettlement(settlementAt('A', ['dump', 'sewer-system'])));
  assert.equal(sewer.events.find((e) => e.id === 'plague').mods.trade, 2);
  const cult = sewer.events.find((e) => e.id === 'cult-activity');
  assert.equal(cult.mods.intrigue, -2);
  assert.equal(cult.mods.trade, undefined);
  assert.equal(noDump.events.find((e) => e.id === 'cult-activity').mods.intrigue, undefined);
  // internal fields do not leak
  assert.equal('modifiers' in cult, false);
  assert.equal('globalModifiers' in cult, false);
});

test('buildKingdom: event modifiers with unsupported conditions are skipped and listed', () => {
  const b = eventSnapshot({}, withSettlement(settlementAt('A', [])));
  assert.ok(b.skipped.some((s) => /events\.the-rampage-of-the-owlbear\.modifiers\.onlyWaterBorders\.name/.test(s) && /@waterBorders/.test(s)));
  assert.equal(b.events.find((e) => e.id === 'the-rampage-of-the-owlbear').mods.trade, undefined);
});

test('buildKingdom: ongoingEvents lists only known events; eventBonuses carry the leader bonus', () => {
  const b = eventSnapshot(
    { level: 9, ongoingEvents: [{ id: 'plague', stage: 1, settlementSceneId: 'A', secretLocation: true }, { id: 'ghost', stage: 0 }] },
    withSettlement(settlementAt('A', [])),
  );
  assert.deepEqual(b.ongoingEvents, [{ id: 'plague', stage: 1, settlementSceneId: 'A' }]);
  assert.equal(b.eventBonuses.leader, 2);
  assert.equal(b.eventBonuses.structure, 0);
  assert.equal(eventSnapshot({}, null).ongoingEvents.length, 0);
});

test('buildKingdom: an ongoing plague globalModifiers affect the skill mods of civic activities', () => {
  const at = withSettlement(settlementAt('A', []));
  const base = eventSnapshot({}, at).activities[0].mods;
  const sick = eventSnapshot({ ongoingEvents: [{ id: 'plague', stage: 0, settlementSceneId: 'A' }] }, at).activities[0].mods;
  assert.equal((sick.trade ?? 0) - (base.trade ?? 0), -2);
  assert.equal((sick.industry ?? 0) - (base.industry ?? 0), -2);
  // a sewer system, another settlement, or no ongoing plague: no penalty
  const sewer = eventSnapshot({ ongoingEvents: [{ id: 'plague', stage: 0, settlementSceneId: 'A' }] }, withSettlement(settlementAt('A', ['sewer-system']))).activities[0].mods;
  assert.equal(sewer.trade ?? 0, base.trade ?? 0);
  const elsewhere = eventSnapshot({ ongoingEvents: [{ id: 'plague', stage: 0, settlementSceneId: 'B' }] }, at).activities[0].mods;
  assert.equal(elsewhere.trade ?? 0, base.trade ?? 0);
  // non-civic activities are untouched
  const K = { ...makeK(), unrest: 0, modifiers: [], ongoingEvents: [{ id: 'plague', stage: 0, settlementSceneId: 'A' }] };
  const other = buildKingdom(K, [activity('x', { phase: 'commerce' })], { localize, events: kingdomEvents(K, REAL_EVENTS, localize), settlements: at });
  assert.equal(other.activities[0].mods.trade ?? 0, base.trade ?? 0);
});

// ---------------------------------------------------------------- costs and choose-one options (v2)

// real Kingmaker Tools en.json strings
const CAPITAL_INVESTMENT_CRIT_FAIL = '<p>Your investment is embezzled, lost, or otherwise misappropriated. Choose one of the following: either @gain1RolledResourceDice and also increase your Crime by an equal amount, or gain 0 RP and @gain1Crime</p>';
const WORK_SITE_DESCRIPTION = '<p>Your hire a crew of workers to travel to a hex that contains Lumber, Ore, or Stone to be harvested. Spend RP as determined by the hex’s most inhospitable terrain:</p>\n<ul>\n <li><b>Mountains</b>: @lose12ResourcePoints</li>\n <li><b>Swamps</b>: @lose8ResourcePoints</li>\n <li><b>Forests</b>: @lose4ResourcePoints</li>\n <li><b>Hills</b>: @lose2ResourcePoints</li>\n <li><b>Plains</b>: @lose1ResourcePoints</li>\n</ul>\n<p>Then attempt a basic check. Lumber camps can be established in any hex that contains a significant amount of forest terrain. Mines and quarries can be established in any hex that contains a significant amount of hill or mountain terrain.</p>';
const CLAIM_HEX_DESCRIPTION = '<p>Your surveyors fully explore the hex and attempt to add it into your kingdom’s domain. @lose1ResourcePoints and then attempt a basic Exploration, Intrigue, Magic, or Wilderness check.</p>';
const QUELL_UNREST_CRIT_FAIL = '<p>You not only fail to reduce Unrest, but actually incite further anger among the citizenry. Choose one of the following: @gain1d4Unrest or increase two Ruins of your choice by 1</p>\n<ul>\n <li>@gain1Corruption</li>\n <li>@gain1Crime</li>\n <li>@gain1Decay</li>\n <li>@gain1Strife</li>\n</ul>';
const COLLECT_TAXES_CRIT_FAIL = "<p>Your tax collectors encounter resistance from the citizens and their attempts to gather taxes are rebuffed. While the tax collectors still manage to gather enough taxes to support essential government, they have angered the kingdom's citizens and encouraged rebellious acts. @gain2Unrest, and choose one Ruin to increase by 1</p>\n<ul>\n <li>@gain1Corruption</li>\n <li>@gain1Crime</li>\n <li>@gain1Decay</li>\n <li>@gain1Strife</li>\n</ul>";
// abridged: the real text has a longer first part
const DECADENT_FEASTS_DESCRIPTION = '<p>In order to distract the populace, you arrange for decadent feasts for the people. @lose1d8Food and @lose1Luxuries, then attempt a basic Agriculture or Trade check to determine how effective the feasts are.</p>';
const COLLECT_TAXES_DESCRIPTION = '<p>Tax collectors travel through the lands to collect funds for the betterment of the kingdom. Attempt a basic check. If you don’t attempt to Collect Taxes, you can instead attempt a @Check[dc:11|type:flat]; on a success, @lose1Unrest.</p>';

test('parseEffects: Capital Investment critical failure splits into two options', () => {
  const r = parseEffects(CAPITAL_INVESTMENT_CRIT_FAIL);
  assert.deepEqual(r.effects, [
    { resource: 'RolledResourceDice', amount: 1, sign: 1, nextTurn: false, also: 'Crime', label: 'gain 1 rolled RD and as much Crime', choice: { group: 1, option: 1 } },
    { resource: 'Crime', amount: 1, sign: 1, nextTurn: false, label: 'gain 1 Crime', choice: { group: 1, option: 2 } },
  ]);
  assert.equal(r.possibleChoice, undefined);
});

test('parseEffects: a "choose one" that does not split cleanly is a possible choice, effects stay independent', () => {
  const r = parseEffects(QUELL_UNREST_CRIT_FAIL);
  assert.equal(r.possibleChoice, true);
  assert.deepEqual(r.effects.map((e) => e.label), ['gain 1d4 Unrest', 'gain 1 Corruption', 'gain 1 Crime', 'gain 1 Decay', 'gain 1 Strife']);
  assert.ok(r.effects.every((e) => !e.choice));
  const taxes = parseEffects(COLLECT_TAXES_CRIT_FAIL);
  assert.equal(taxes.possibleChoice, true);
  assert.ok(taxes.effects.every((e) => !e.choice));
  // "choose one" with no effect after it: nothing to warn about
  assert.equal(parseEffects('@gain2Unrest, and choose one Ruin to increase by 1').possibleChoice, undefined);
});

// real Kingmaker Tools en.json strings (events)
const DIPLOMATIC_OVERTURE_SUCCESS = '<p>The diplomatic meeting is successful, and you can choose one of the following benefits: gain 5 Commodities of your choice</p>\n<ul>\n <li>@gain5Food</li>\n <li>@gain5Ore</li>\n <li>@gain5Lumber</li>\n <li>@gain5Stone</li>\n <li>@gain5Luxuries</li>\n</ul>\n<p>@gain2ResourceDiceNextTurn, or automatically establish a trade agreement with the group.</p>';
const THE_TRIAL_CRIT_SUCCESS = '<p>The trial concludes and finds the criminal to be guilty. @lose1d6Unrest, and the party must choose between the following options on how to sentence the criminal, with each option granting a different reward to the kingdom.</p>\n<p><b>Execution</b> The criminal is executed publicly. @gain1Decay but @lose2Crime; if the criminal becomes a recurring foil, he does so as an undead creature.</p>\n<p><b>Exile</b> The criminal is released and escorted out of the kingdom. @lose1Strife; the criminal can become a recurring foil.</p>\n<p><b>Imprisonment</b> The criminal is sentenced to a longer prison term. At the start of every Kingdom turn that follows, the PCs can choose one of the other three sentences (Execution, Exile, or Pardon) to end his imprisonment, or instead to keep him imprisoned. Remember that as long as the criminal is imprisoned, Public Scandals and Justice Prevails random Kingdom events have additional effects, but his imprisonment no longer automatically increases Unrest and Corruption.</p>\n<p><b>Pardon</b> The criminal is pardoned for his crimes and allowed to go free. @gain1Strife but @lose2Corruption unless the criminal has been imprisoned for at least 1 year, in which case the Strife increase is ignored. Whether or not he returns as a recurring foil once released is left to the GM to determine, based on how the PCs treated him up to that point.</p>';
const maybe = (r) => r.effects.map((e) => [e.label, !!e.maybeChoice]);

test('parseEffects: in a possible choice, the effects after "choose one" are maybeChoice; those before stay normal', () => {
  assert.deepEqual(maybe(parseEffects(COLLECT_TAXES_CRIT_FAIL)), [
    ['gain 2 Unrest', false], ['gain 1 Corruption', true], ['gain 1 Crime', true], ['gain 1 Decay', true], ['gain 1 Strife', true],
  ]);
  assert.deepEqual(maybe(parseEffects(QUELL_UNREST_CRIT_FAIL)).map(([, m]) => m), [true, true, true, true, true]);
  assert.deepEqual(maybe(parseEffects(DIPLOMATIC_OVERTURE_SUCCESS)), [
    ['gain 5 Food', true], ['gain 5 Ore', true], ['gain 5 Lumber', true], ['gain 5 Stone', true], ['gain 5 Luxuries', true], ['gain 2 RD next turn', true],
  ]);
  // a clean either/or split is a real choice, not a maybe
  assert.ok(parseEffects(CAPITAL_INVESTMENT_CRIT_FAIL).effects.every((e) => !e.maybeChoice));
  assert.ok(parseEffects('@gain1Unrest').effects.every((e) => !e.maybeChoice));
});

test('parseEffects: The Trial "choose between" sentences: only the 1d6 Unrest before it is unconditional', () => {
  const r = parseEffects(THE_TRIAL_CRIT_SUCCESS);
  assert.equal(r.possibleChoice, true);
  assert.deepEqual(maybe(r), [
    ['lose 1d6 Unrest', false], ['gain 1 Decay', true], ['lose 2 Crime', true], ['lose 1 Strife', true], ['gain 1 Strife', true], ['lose 2 Corruption', true],
  ]);
});

test('buildKingdom: Establish Work Site costs are one choice group, one option per terrain', () => {
  const loc = (k) => (k === 'activities.establish-work-site-mine.description' ? WORK_SITE_DESCRIPTION : `L:${k}`);
  const act = activity('establish-work-site-mine', { description: 'activities.establish-work-site-mine.description' });
  const costs = buildKingdom(makeK(), [act], { localize: loc, events: [] }).activities[0].costs;
  const terrains = ['Mountains', 'Swamps', 'Forests', 'Hills', 'Plains'];
  assert.deepEqual(costs, [12, 8, 4, 2, 1].map((amount, n) => ({
    resource: 'ResourcePoints', amount, sign: -1, nextTurn: false, label: `lose ${amount} RP`, situation: terrains[n], choice: { group: 0, option: n + 1 },
  })));
});

test('buildKingdom: Claim Hex has a single cost and no group; no description, no costs', () => {
  const loc = (k) => (k === 'activities.claim-hex.description' ? CLAIM_HEX_DESCRIPTION : `L:${k}`);
  const b = buildKingdom(makeK(), [activity('claim-hex', { description: 'activities.claim-hex.description' }), activity('plain')], { localize: loc, events: [] });
  assert.deepEqual(b.activities[0].costs, [{ resource: 'ResourcePoints', amount: 1, sign: -1, nextTurn: false, label: 'lose 1 RP' }]);
  assert.deepEqual(b.activities[1].costs, []);
});

test('buildKingdom: costs joined by "and" are paid together; "on a success" tokens are not costs; homebrew text is used as is', () => {
  const K = makeK();
  K.homebrewActivities = [activity('feasts', { title: 'Feasts', description: DECADENT_FEASTS_DESCRIPTION }), activity('taxes', { title: 'Taxes', description: COLLECT_TAXES_DESCRIPTION })];
  const b = buildKingdom(K, [], { localize, events: [] });
  const feasts = b.activities.find((a) => a.id === 'feasts').costs;
  assert.deepEqual(feasts.map((c) => [c.label, c.choice]), [['lose 1d8 Food', undefined], ['lose 1 Luxuries', undefined]]);
  assert.deepEqual(b.activities.find((a) => a.id === 'taxes').costs, []);
});

test('buildKingdom: outcomes carry possibleChoice; event stages get choice groups too', () => {
  const loc = (k) => (k === 'activities.q.criticalFailure.msg' ? QUELL_UNREST_CRIT_FAIL : `L:${k}`);
  const o = buildKingdom(makeK(), [activity('q', { criticalFailure: { msg: 'activities.q.criticalFailure.msg' } })], { localize: loc, events: [] }).activities[0].outcomes;
  assert.equal(o.criticalFailure.possibleChoice, true);
  assert.equal(o.success.possibleChoice, undefined);
  const K = { homebrewKingdomEvents: [{ id: 'h', name: 'H', description: 'd', stages: [{ skills: ['trade'], failure: { msg: CAPITAL_INVESTMENT_CRIT_FAIL } }] }] };
  const fx = kingdomEvents(K, [], localize)[0].stages[0].outcomes.failure.effects;
  assert.deepEqual(fx.map((e) => e.choice), [{ group: 1, option: 1 }, { group: 1, option: 2 }]);
});

test('buildKingdom: the settlement carries its scene id', () => {
  const a = S([], { sceneId: 'scene-a', name: 'Alpha' });
  assert.deepEqual(build(makeK(), withSettlements([a], a)).settlement, { name: 'Alpha', type: 'settlement', sceneId: 'scene-a' });
});
