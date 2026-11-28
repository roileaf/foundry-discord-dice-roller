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
  assert.deepEqual(k.events, [{ id: 'h1', title: 'Home', text: 'Mine' }]);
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
  assert.equal(ctx.storage, 4);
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
  assert.equal(ctx.storage, 8); // size 12
  assert.deepEqual(ctx.ruinThresholds, { corruption: 10, crime: 12, decay: 13, strife: 11 });
});
