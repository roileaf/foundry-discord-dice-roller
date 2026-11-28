import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KMT, automatedKingdom } from '../lib/fixtures/kingdom-kmt.js';

// Minimal Foundry stand-ins: one party actor with the flag, fetch serving the dist JSON.
let served;
let flag;
let n = 0;
function setup({ files = {}, kingmaker = null, scenes = {} } = {}) {
  served = { 'kingdom-activities': [], events: [{ id: 'e1', name: 'events.e1.name', description: 'events.e1.desc' }], ...KMT, ...files };
  flag = {
    ...automatedKingdom(),
    name: 'Testland',
    size: 12,
    leaders: {},
    workSites: { farmlands: { quantity: 1, resources: 0 }, mines: { quantity: 2, resources: 0 } },
    homebrewKingdomEvents: [{ id: 'h1', name: 'Home', description: 'Mine' }],
    kingdomEventBlacklist: ['e1'],
  };
  globalThis.game = {
    system: { id: 'pf2e' },
    modules: new Map([
      ['pf2e-kingmaker-tools', { active: true }],
      ...(kingmaker ? [['pf2e-kingmaker', { active: true }]] : []),
    ]),
    settings: { get: () => true },
    i18n: { localize: (k) => `L:${k}` },
    actors: [{ type: 'party', getFlag: () => flag }],
    scenes: { get: (id) => scenes[id] },
  };
  globalThis.kingmaker = kingmaker;
  globalThis.fetch = async (url) => {
    const name = /dist\/(.+)\.json$/.exec(url)[1];
    const body = served[name];
    return body === undefined ? { ok: false, status: 404 } : { ok: true, json: async () => body };
  };
}

// a fresh module instance per test (its JSON cache is module-level)
const load = () => import(`./pf2e-kingdom.js?t=${n++}`);

beforeEach(() => setup());

test('snapshot uses Kingmaker Tools data for automated stats', async () => {
  const { kingdomSnapshot } = await load();
  const k = await kingdomSnapshot();
  assert.equal(k.skills.trade.rank, 3);
  assert.equal(k.ruin.crime.threshold, 12);
});

test('event blacklist and homebrew events are honoured', async () => {
  const { kingdomSnapshot } = await load();
  const k = await kingdomSnapshot();
  assert.deepEqual(k.events.map((e) => [e.id, e.title, e.text]), [['h1', 'Home', 'Mine']]);
});

test('events.json failing still gives a kingdom, with no built-in events', async () => {
  setup({ files: { events: undefined } });
  const { kingdomSnapshot } = await load();
  const k = await kingdomSnapshot();
  assert.ok(k);
  assert.deepEqual(k.events.map((e) => e.id), ['h1']);
});

test('stats data failing keeps stored stats and says so', async () => {
  setup({ files: { feats: undefined } });
  const { kingdomSnapshot } = await load();
  const k = await kingdomSnapshot();
  assert.equal(k.skills.trade.rank, 0);
  assert.ok(k.skipped.some((s) => /taken as stored/.test(s)));
});

test('Kingmaker module realm replaces sheet worksites and size', async () => {
  setup({ kingmaker: { state: { hexes: { a: { claimed: true, camp: 'lumber', commodity: 'lumber', features: [] } } } } });
  flag.settings.automateResources = 'kingmaker';
  const { kingdomSnapshot, kingdomApplyContext } = await load();
  const k = await kingdomSnapshot();
  assert.equal(k.size, 1);
  assert.deepEqual(k.worksites, { lumber: 2, luxuries: 0, ore: 0, stone: 0 });
  const ctx = await kingdomApplyContext(flag);
  assert.deepEqual(ctx.storage, { food: 4, lumber: 4, luxuries: 4, ore: 4, stone: 4 });
  assert.equal(ctx.ruinThresholds.crime, 12);
});

test('tile-based realm is named on the collect card; sheet numbers used', async () => {
  setup({ scenes: { S: {} } });
  flag.settings.automateResources = 'tileBased';
  flag.settings.realmSceneId = 'S';
  const { kingdomSnapshot } = await load();
  const k = await kingdomSnapshot();
  assert.equal(k.worksites.ore, 2);
  assert.ok(k.collectUnknown.some((u) => /realm/i.test(u)));
});

test('apply context from the sheet: stored size storage and computed thresholds', async () => {
  const { kingdomApplyContext } = await load();
  const ctx = await kingdomApplyContext(flag);
  assert.deepEqual(ctx.storage, { food: 8, lumber: 8, luxuries: 8, ore: 8, stone: 8 }); // size 12
  assert.deepEqual(ctx.ruinThresholds, { corruption: 10, crime: 12, decay: 13, strife: 11 });
});

// ---------------------------------------------------------------- settlements

const STRUCTURES = [
  { id: 'market', name: 'structures.market.name', skillBonusRules: [{ value: 1, skill: 'trade' }], lots: 1, storage: { food: 2 } },
  { id: 'road', name: 'structures.road.name', traits: ['infrastructure'], lots: 1 },
  { id: 'mill', name: 'structures.mill.name', consumptionReduction: 1, lots: 1 },
];
const npc = (data, { slowed = false, hp = { value: 10, max: 10 } } = {}) => ({
  type: 'npc',
  getFlag: (mod, key) => (mod === 'pf2e-kingmaker-tools' && key === 'structureData' ? data : undefined),
  hasCondition: (c) => slowed && c === 'slowed',
  system: { attributes: { hp } },
});
// a token on a 100px grid, 1x1 by default
const tok = (actor, x, y, extra = {}) => ({ x, y, width: 1, height: 1, hidden: false, actor, ...extra });
const block = (x, y, extra = {}) => ({ x, y, width: 200, height: 200, hidden: false, getFlag: (mod, key) => (key === 'settlementBlockDrawing' ? { isSettlementBlock: true } : undefined), ...extra });
const plainTile = (x, y) => ({ x, y, width: 100, height: 100, hidden: false, getFlag: () => undefined });
const scene = (name, tokens, tiles) => ({ name, grid: { size: 100 }, tokens: { contents: tokens }, tiles: { contents: tiles } });

function settle({ scenes, active = 'S1', raw = [{ sceneId: 'S1', type: 'capital', lots: 1 }], ...rest } = {}) {
  const structures = 'structures' in rest ? rest.structures : STRUCTURES;
  setup({ scenes, files: { structures } });
  flag.settlements = raw;
  flag.activeSettlement = active;
  flag.settings = { ...flag.settings, autoCalculateSettlementLevel: true };
}

test('settlement scene feeds structure bonuses, consumption, storage and the active settlement into the snapshot', async () => {
  const market = npc({ ref: 'market' });
  settle({ scenes: { S1: scene('Oakvale', [tok(market, 0, 0)], [block(0, 0)]) } });
  const { kingdomSnapshot, kingdomApplyContext } = await load();
  const k = await kingdomSnapshot();
  setup();
  const plain = await (await load()).kingdomSnapshot();
  assert.equal(k.skills.trade.mod, plain.skills.trade.mod + 1);
  assert.deepEqual(k.settlement, { name: 'Oakvale', type: 'capital', sceneId: 'S1' });
  assert.equal(k.consumption.settlements, 1);
  assert.equal(k.storage.food, plain.storage.food + 2);
  settle({ scenes: { S1: scene('Oakvale', [tok(market, 0, 0)], [block(0, 0)]) } });
  const ctx = await (await load()).kingdomApplyContext(flag);
  assert.equal(ctx.storage.food, 8 + 2);
  assert.equal(ctx.storage.ore, 8);
});

test('settlement level counts occupied blocks: empty, slowed, unpaid, hidden and infrastructure do not occupy one', async () => {
  const slow = npc({ ref: 'market' }, { slowed: true });
  const unpaid = npc({ ref: 'market' }, { hp: { value: 2, max: 10 } });
  const mill = npc({ ref: 'mill' });
  settle({
    scenes: {
      S1: scene('Town', [
        tok(mill, 0, 0), // block 1: occupied (within the 50px tolerance too)
        tok(slow, 300, 0), // block 2: slowed
        tok(unpaid, 600, 0), // block 3: not paid
        tok(npc({ ref: 'mill' }), 900, 0, { hidden: true }), // block 4: hidden token
        tok(npc({ ref: 'road' }), 1200, 0), // block 5: infrastructure
        tok(npc({ ref: 'mill' }), 1500, 0), // block 6: outside every block tile
        tok(npc({ ref: 'mill' }), 1800, 40), // block 7: occupied (tolerance)
      ], [block(0, 0), block(300, 0), block(600, 0), block(900, 0), block(1200, 0), block(1800, 0), plainTile(1500, 0), block(2100, 0, { hidden: true })]),
    },
    raw: [{ sceneId: 'S1', type: 'settlement', lots: 9 }],
  });
  const { kingdomSnapshot } = await load();
  const k = await kingdomSnapshot();
  // two occupied blocks: level 2 = a town, 2 consumption, minus the two Mills (non-stacking: one counts)
  assert.equal(k.consumption.settlements, 1);
  assert.deepEqual(k.settlement, { name: 'Town', type: 'settlement', sceneId: 'S1' });
});

test('manual settlement level (or autoCalculate off) uses the stored lots', async () => {
  settle({ scenes: { S1: scene('Town', [], [block(0, 0)]) }, raw: [{ sceneId: 'S1', type: 'settlement', lots: 5 }] });
  flag.settings.autoCalculateSettlementLevel = false;
  const k = await (await load()).kingdomSnapshot();
  assert.equal(k.consumption.settlements, 4); // level 5 = a city
});

test('no settlements, a missing scene, a deleted actor and a missing structures.json never break the snapshot', async () => {
  const cases = [
    { name: 'none', cfg: { scenes: {}, raw: [] } },
    { name: 'missing scene', cfg: { scenes: {}, raw: [{ sceneId: 'GONE', type: 'capital', lots: 1 }], active: 'GONE' } },
    { name: 'deleted actor', cfg: { scenes: { S1: scene('Oakvale', [tok(null, 0, 0), tok({ type: 'npc', getFlag: () => undefined }, 0, 0), tok(npc({ ref: 'nope' }), 0, 0)], [block(0, 0)]) } } },
    { name: 'no structures.json', cfg: { scenes: { S1: scene('Oakvale', [tok(npc({ ref: 'market' }), 0, 0)], [block(0, 0)]) }, structures: undefined } },
    { name: 'scene without tokens/tiles', cfg: { scenes: { S1: {} } } },
    { name: 'throwing actor', cfg: { scenes: { S1: scene('Oakvale', [tok({ type: 'npc', getFlag() { throw new Error('boom'); } }, 0, 0)], [block(0, 0)]) } } },
  ];
  const plain = await (async () => { setup(); return (await load()).kingdomSnapshot(); })();
  for (const { name, cfg } of cases) {
    settle(cfg);
    const k = await (await load()).kingdomSnapshot();
    assert.ok(k, name);
    assert.equal(k.skills.trade.mod, plain.skills.trade.mod, name);
    assert.deepEqual(k.leaderMods, { ruler: 0 }, name);
    const ctx = await (await load()).kingdomApplyContext(flag);
    assert.equal(ctx.storage.food, 8, name);
  }
});
