import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, entryFromIndex, chunkEntries, defaultPackIds, INDEX_FIELDS } from './search-index.js';

test('HTML becomes Discord markdown', () => {
  const html = '<p>A <strong>roaring</strong> blast of <em>fire</em>.</p><hr /><ul><li>One</li><li>Two&nbsp;&amp; three</li></ul><h2>Heightened</h2><p>More<br>lines</p>';
  assert.equal(cleanText(html), 'A **roaring** blast of *fire*.\n\n—\n\n• One\n• Two & three\n\n**Heightened**\n\nMore\nlines');
});

test('PF2e enrichers become plain words', () => {
  assert.equal(cleanText('@UUID[Compendium.pf2e.conditionitems.Item.Frightened]{Frightened 1}'), 'Frightened 1');
  assert.equal(cleanText('@UUID[Compendium.pf2e.conditionitems.Item.Frightened]'), 'Frightened');
  assert.equal(cleanText('@UUID[Compendium.pf2e.spells-srd.Item.gIdUjmMb5kmUoPNs]'), '');
  assert.equal(cleanText('@Check[reflex|dc:20|basic]'), 'DC 20 basic Reflex save');
  assert.equal(cleanText('@Check[type:athletics|dc:15]'), 'DC 15 Athletics check');
  assert.equal(cleanText('@Check[will|against:class-spell]{Will save}'), 'Will save');
  assert.equal(cleanText('@Damage[(6d6)[fire]|options:area-damage]'), '6d6 fire');
  assert.equal(cleanText('@Damage[2d6[persistent,acid],1d4[bleed]]'), '2d6 persistent acid plus 1d4 bleed');
  assert.equal(cleanText('@Template[burst|distance:20]'), '20-foot burst');
  assert.equal(cleanText('@Template[type:cone|distance:15]{15-foot cone}'), '15-foot cone');
  assert.equal(cleanText('[[/r 1d20+5 #Flavor]]'), '1d20+5');
  assert.equal(cleanText('[[/r {2d6}[fire]]]{2d6 fire damage}'), '2d6 fire damage');
  assert.equal(cleanText('[[/act seek]]'), 'seek');
  assert.equal(cleanText('Text @Localize[PF2E.Something] end'), 'Text end');
});

test('GM-only text never reaches players', () => {
  const html = '<p>Seen.</p><section class="secret"><p>The GM sees this.</p></section><p>Also <span data-visibility="gm">hidden</span>seen.</p>';
  assert.equal(cleanText(html), 'Seen.\n\nAlso seen.');
});

const pf2eSpell = {
  _id: 'abc',
  uuid: 'Compendium.pf2e.spells-srd.Item.abc',
  name: 'Fireball',
  type: 'spell',
  img: 'systems/pf2e/icons/spells/fireball.webp',
  system: {
    level: { value: 3 },
    traits: { value: ['concentrate', 'fire', 'manipulate'], rarity: 'common', traditions: ['arcane', 'primal'] },
    time: { value: '2' },
    range: { value: '500 feet' },
    area: { type: 'burst', value: 20 },
    target: { value: '' },
    duration: { value: '' },
    defense: { save: { statistic: 'reflex', basic: true } },
    publication: { title: 'Pathfinder Player Core' },
    description: { value: '<p>A roaring blast of fire.</p>' },
  },
};

test('a PF2e spell: subtitle, traits, details, text, source, absolute image', () => {
  const e = entryFromIndex(pf2eSpell, { systemId: 'pf2e', packLabel: 'Spells', origin: 'https://foundry.example' });
  assert.deepEqual(e, {
    id: 'Compendium.pf2e.spells-srd.Item.abc',
    name: 'Fireball',
    type: 'spell',
    pack: 'Spells',
    subtitle: 'Spell 3',
    rarity: 'common',
    traits: ['concentrate', 'fire', 'manipulate'],
    meta: [['Traditions', 'arcane, primal'], ['Cast', '◆◆'], ['Range', '500 feet'], ['Area', '20-foot burst'], ['Defense', 'basic Reflex']],
    text: 'A roaring blast of fire.',
    source: 'Pathfinder Player Core',
    img: 'https://foundry.example/systems/pf2e/icons/spells/fireball.webp',
  });
});

test('PF2e cantrips, feats with actions, and priced items', () => {
  const cantrip = entryFromIndex({ ...pf2eSpell, system: { ...pf2eSpell.system, level: { value: 1 }, traits: { value: ['cantrip', 'fire'] } } }, { systemId: 'pf2e' });
  assert.equal(cantrip.subtitle, 'Cantrip 1');
  const feat = entryFromIndex(
    { uuid: 'u1', name: 'Power Attack', type: 'feat', system: { level: { value: 1 }, actionType: { value: 'action' }, actions: { value: 2 }, prerequisites: { value: [{ value: 'trained in martial weapons' }] }, traits: { value: ['fighter', 'flourish'] } } },
    { systemId: 'pf2e' },
  );
  assert.equal(feat.subtitle, 'Feat 1 ◆◆');
  assert.deepEqual(feat.meta, [['Prerequisites', 'trained in martial weapons']]);
  const reaction = entryFromIndex({ uuid: 'u2', name: 'Shield Block', type: 'feat', system: { level: { value: 1 }, actionType: { value: 'reaction' } } }, { systemId: 'pf2e' });
  assert.equal(reaction.subtitle, 'Feat 1 ⟲');
  const item = entryFromIndex({ uuid: 'u3', name: 'Healing Potion (Minor)', type: 'consumable', system: { level: { value: 1 }, price: { value: { gp: 4 } }, bulk: { value: 0.1 }, usage: { value: 'held-in-one-hand' } } }, { systemId: 'pf2e' });
  assert.equal(item.subtitle, 'Item 1');
  assert.deepEqual(item.meta, [['Price', '4 gp'], ['Bulk', 'L'], ['Usage', 'held in one hand']]);
  const condition = entryFromIndex({ uuid: 'u4', name: 'Frightened', type: 'condition', system: {} }, { systemId: 'pf2e' });
  assert.equal(condition.subtitle, 'Condition');
});

test('a D&D 5e spell and a generic item from another system', () => {
  const spell = entryFromIndex(
    {
      uuid: 'u5',
      name: 'Fireball',
      type: 'spell',
      system: { level: 3, school: 'evo', activation: { type: 'action', value: 1 }, range: { value: 150, units: 'ft' }, properties: ['vocal', 'somatic', 'material'], source: { book: "Player's Handbook", page: '241' }, description: { value: '<p>Boom.</p>' } },
    },
    { systemId: 'dnd5e' },
  );
  assert.equal(spell.subtitle, 'Level 3 Evocation');
  assert.deepEqual(spell.meta, [['Casting time', '1 action'], ['Range', '150 ft']]);
  assert.deepEqual(spell.traits, ['vocal', 'somatic', 'material']);
  assert.equal(spell.source, "Player's Handbook p. 241");
  const cantrip = entryFromIndex({ uuid: 'u6', name: 'Fire Bolt', type: 'spell', system: { level: 0, school: 'evo' } }, { systemId: 'dnd5e' });
  assert.equal(cantrip.subtitle, 'Evocation cantrip');
  const dh = entryFromIndex({ uuid: 'u7', name: 'Rune Ward', type: 'domainCard', system: { description: '<p>Ward.</p>' } }, { systemId: 'daggerheart' });
  assert.equal(dh.subtitle, 'Domain Card');
  assert.equal(dh.text, 'Ward.');
});

test('an image is only sent as an absolute URL', () => {
  assert.equal(entryFromIndex({ uuid: 'u', name: 'N', img: 'icons/a.webp' }, { systemId: 'x' }).img, undefined);
  assert.equal(entryFromIndex({ uuid: 'u', name: 'N', img: 'https://cdn.example/a.webp' }, { systemId: 'x' }).img, 'https://cdn.example/a.webp');
});

test('entries are split into parts that each fit the upload limit', () => {
  const entries = Array.from({ length: 10 }, (_, n) => ({ id: String(n), text: 'x'.repeat(100) }));
  const parts = chunkEntries(entries, 350);
  assert.ok(parts.length > 1);
  assert.deepEqual(parts.flat(), entries);
  for (const p of parts) assert.ok(JSON.stringify(p).length <= 350 || p.length === 1);
  assert.deepEqual(chunkEntries([], 100), [[]]);
});

test('default packs: the system Item packs, without effects, bestiaries or adventure content', () => {
  const packs = [
    { collection: 'pf2e.spells-srd', documentName: 'Item', packageType: 'system', name: 'spells-srd' },
    { collection: 'pf2e.feats-srd', documentName: 'Item', packageType: 'system', name: 'feats-srd' },
    { collection: 'pf2e.feat-effects', documentName: 'Item', packageType: 'system', name: 'feat-effects' },
    { collection: 'pf2e.kingmaker-features', documentName: 'Item', packageType: 'system', name: 'kingmaker-features' },
    { collection: 'pf2e.adventure-specific-actions', documentName: 'Item', packageType: 'system', name: 'adventure-specific-actions' },
    { collection: 'pf2e.pathfinder-bestiary', documentName: 'Actor', packageType: 'system', name: 'pathfinder-bestiary' },
    { collection: 'my-mod.homebrew', documentName: 'Item', packageType: 'module', name: 'homebrew' },
  ];
  assert.deepEqual(defaultPackIds(packs), ['pf2e.spells-srd', 'pf2e.feats-srd']);
});

test('the index asks Foundry for the description and the fields the details use', () => {
  for (const f of ['img', 'system.description', 'system.level', 'system.traits', 'system.price', 'system.publication']) assert.ok(INDEX_FIELDS.includes(f), f);
});
