import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pf2eRollables } from './pf2e-build.js';

// Shape of what pf2e.js extracts from a live actor (values from Flint Glade, Kingmaker).
const flint = {
  perception: { label: 'Perception', mod: 12 },
  saves: { fortitude: { label: 'Fortitude', mod: 11 }, reflex: { label: 'Reflex', mod: 13 }, will: { label: 'Will', mod: 10 } },
  skills: { stealth: { label: 'Stealth', mod: 13 }, 'warfare-lore': { label: 'Warfare Lore', mod: 8 } },
  strikes: [{ slug: 'composite-longbow', label: '+1 Composite Longbow', attack: [14, 9, 4], damage: '1d8 + 1 + 1d4 piercing', critDamage: '2 * (1d8 + 1 + 1d4) + 1d10 piercing' }],
  spellcasting: [{ id: 'e1', name: 'Primal Focus Spells', attack: 10, dc: 20 }],
  classDC: 21,
  damageSpells: [{ id: 's1', name: 'Tempest Surge', damage: '1d12 electricity' }],
};

const byKey = (list) => Object.fromEntries(list.map((r) => [r.key, r]));

test('checks use pf2e-degrees with exact modifiers', () => {
  const r = byKey(pf2eRollables(flint));
  assert.deepEqual(r.perception, { key: 'perception', label: 'Perception', group: 'Perception', dice: 'd20', mod: 12, rule: 'pf2e-degrees', modes: [] });
  assert.equal(r['save:reflex'].mod, 13);
  assert.equal(r['save:reflex'].group, 'Save');
  assert.equal(r['skill:stealth'].mod, 13);
  assert.equal(r['skill:warfare-lore'].label, 'Warfare Lore');
  assert.equal(r['skill:warfare-lore'].group, 'Skill');
});

test('strikes have MAP variants and damage', () => {
  const s = byKey(pf2eRollables(flint))['strike:composite-longbow'];
  assert.equal(s.group, 'Attack');
  assert.equal(s.mod, 14);
  assert.deepEqual(s.variants, [{ label: 'MAP 2', mod: 9 }, { label: 'MAP 3', mod: 4 }]);
  assert.deepEqual(s.damage, { normal: '1d8 + 1 + 1d4 piercing', critical: '2 * (1d8 + 1 + 1d4) + 1d10 piercing' });
});

test('spell attack, spell DC, class DC, spell damage', () => {
  const r = byKey(pf2eRollables(flint));
  assert.equal(r['spell:e1'].mod, 10);
  assert.equal(r['spell:e1'].label, 'Primal Focus Spells Spell Attack');
  assert.equal(r['spelldc:e1'].rule, 'info');
  assert.equal(r['spelldc:e1'].mod, 20);
  assert.equal(r.classdc.rule, 'info');
  assert.equal(r.classdc.mod, 21);
  assert.deepEqual(r['spelldmg:s1'], { key: 'spelldmg:s1', label: 'Tempest Surge Damage (electricity)', group: 'Spell', dice: '1d12', mod: 0, rule: 'damage', modes: [] });
});

test('save spells: basic-save damage spell and a save-only spell become spell-save rollables', () => {
  const r = byKey(
    pf2eRollables({
      damageSpells: [
        { id: 'fb', name: 'Fireball', damage: '6d6 fire', save: { stat: 'reflex', basic: true, dc: 23 } },
        { id: 'fear', name: 'Fear', damage: '', save: { stat: 'will', basic: false, dc: 23 } },
      ],
    }),
  );
  assert.deepEqual(r['spellsave:fb'], {
    key: 'spellsave:fb',
    label: 'Fireball (basic Reflex, DC 23)',
    group: 'Spell',
    dice: '',
    mod: 0,
    rule: 'spell-save',
    modes: [],
    save: { stat: 'reflex', basic: true, dc: 23 },
    damage: { normal: '6d6 fire' },
  });
  assert.equal(r['spelldmg:fb'], undefined);
  assert.equal(r['spellsave:fear'].label, 'Fear (Will, DC 23)');
  assert.equal(r['spellsave:fear'].damage, undefined);
});

test('initiative and flat checks', () => {
  const r = byKey(pf2eRollables(flint));
  assert.equal(r.initiative.mod, 12);
  assert.equal(r.initiative.rule, 'pf2e-degrees');
  assert.deepEqual([r['flat:5'].dc, r['flat:11'].dc], [5, 11]);
  assert.equal(r['flat:11'].rule, 'flat');
});

test('missing pieces are skipped, not crashed', () => {
  const r = pf2eRollables({ perception: { label: 'Perception', mod: 3 } });
  assert.deepEqual(r.map((x) => x.key), ['perception', 'initiative', 'flat:5', 'flat:11']);
});

test('strike without damage has no damage buttons; single-variant strike has no variants', () => {
  const r = byKey(pf2eRollables({ strikes: [{ slug: 'x', label: 'X', attack: [5], damage: '', critDamage: '' }] }));
  assert.equal(r['strike:x'].damage, undefined);
  assert.equal(r['strike:x'].variants, undefined);
});

test('Flurry rangers get extra MAP variants against hunted prey', () => {
  const r = byKey(pf2eRollables({
    hunterEdge: 'flurry',
    strikes: [
      { slug: 'longbow', label: 'Longbow', attack: [14, 9, 4], agile: false },
      { slug: 'kris', label: 'Kris', attack: [14, 10, 6], agile: true },
    ],
  }));
  assert.deepEqual(r['strike:longbow'].variants, [
    { label: 'MAP 2', mod: 9 }, { label: 'MAP 3', mod: 4 },
    { label: 'MAP 2 vs prey', mod: 11 }, { label: 'MAP 3 vs prey', mod: 8 },
  ]);
  assert.deepEqual(r['strike:kris'].variants.slice(2), [{ label: 'MAP 2 vs prey', mod: 12 }, { label: 'MAP 3 vs prey', mod: 10 }]);
});

test('Masterful Hunter flurry uses -2/-4 (agile -1/-2)', () => {
  const r = byKey(pf2eRollables({ hunterEdge: 'flurry-masterful', strikes: [{ slug: 'k', label: 'K', attack: [20, 16, 12], agile: true }, { slug: 'b', label: 'B', attack: [20, 15, 10], agile: false }] }));
  assert.deepEqual(r['strike:k'].variants.slice(2), [{ label: 'MAP 2 vs prey', mod: 19 }, { label: 'MAP 3 vs prey', mod: 18 }]);
  assert.deepEqual(r['strike:b'].variants.slice(2), [{ label: 'MAP 2 vs prey', mod: 18 }, { label: 'MAP 3 vs prey', mod: 16 }]);
});

test('no hunter edge → no prey variants', () => {
  const r = byKey(pf2eRollables({ strikes: [{ slug: 'x', label: 'X', attack: [10, 5, 0] }] }));
  assert.equal(r['strike:x'].variants.length, 2);
});

test('strike damage situations (e.g. vs off-guard) pass through', () => {
  const v = [{ label: 'vs off-guard', normal: '2d4 + 3 + 1d4 piercing', critical: '2 * (2d4 + 3 + 1d4) piercing' }];
  const r = byKey(pf2eRollables({ strikes: [{ slug: 'kris', label: 'Kris', attack: [14, 10, 6], damage: '2d4 + 3 piercing', critDamage: '2 * (2d4 + 3) piercing', damageVariants: v }] }));
  assert.deepEqual(r['strike:kris'].damageVariants, v);
  const none = byKey(pf2eRollables({ strikes: [{ slug: 'x', label: 'X', attack: [5], damage: '1d4', critDamage: '', damageVariants: [] }] }));
  assert.equal(none['strike:x'].damageVariants, undefined);
});

test('Thaumaturge: Personal Antithesis adds a flat weakness bonus as a damage situation', () => {
  const r = byKey(pf2eRollables({
    level: 5,
    exploitVulnerability: true,
    strikes: [{ slug: 'mace', label: 'Mace', attack: [12, 7, 2], damage: '1d6 + 4 bludgeoning', critDamage: '2 * (1d6 + 4) bludgeoning', damageVariants: [] }],
  }));
  assert.deepEqual(r['strike:mace'].damageVariants, [
    { kind: 'antithesis', label: 'Personal Antithesis (+4)', normal: '1d6 + 4 bludgeoning + 4', critical: '2 * (1d6 + 4) bludgeoning + 4' },
  ]);
});

test('Personal Antithesis scales with level and keeps other situations', () => {
  const r = byKey(pf2eRollables({
    level: 10,
    exploitVulnerability: true,
    strikes: [{ slug: 'x', label: 'X', attack: [20], damage: '2d6 slashing', critDamage: '', damageVariants: [{ label: 'vs off-guard', normal: '2d6 + 1d6 slashing', critical: '' }] }],
  }));
  assert.deepEqual(r['strike:x'].damageVariants.map((v) => [v.label, v.normal, v.critical]), [
    ['vs off-guard', '2d6 + 1d6 slashing', ''],
    ['Personal Antithesis (+7)', '2d6 slashing + 7', ''],
  ]);
});

import { extraDamage, situationLabel } from './pf2e-build.js';

test('extraDamage finds the terms a situation adds', () => {
  assert.equal(extraDamage('2d4 + 3 piercing', '2d4 + 3 + 1d4 piercing'), '1d4');
  assert.equal(extraDamage('2d6 + 4 piercing', '2d6 + 4 + 2d6 piercing'), '2d6');
  assert.equal(extraDamage('1d8 + 6 piercing', '1d8 + 6 + 1d6 + 2 piercing'), '1d6 + 2');
  assert.equal(extraDamage('1d4 + 3', '1d4 + 3'), '');
});

test('situationLabel names the condition, the source and the extra', () => {
  assert.equal(situationLabel('off-guard', ['Sneak Attack'], '1d4'), 'Target off-guard: +1d4 Sneak Attack');
  assert.equal(situationLabel('hunted-prey', ['Precision'], '1d8'), 'Hunted prey: +1d8 Precision');
  assert.equal(situationLabel('both', ['Sneak Attack', 'Precision'], '1d4 + 1d8'), 'Off-guard hunted prey: +1d4 + 1d8 Sneak Attack, Precision');
  assert.equal(situationLabel('off-guard', [], '1d6'), 'Target off-guard: +1d6');
});

import { pf2eTarget } from './pf2e-build.js';

test('pf2eTarget keeps what the bot needs from a scene creature', () => {
  assert.deepEqual(
    pf2eTarget({ tokenId: 't1', sceneId: 's1', name: 'Goblin', img: 'x.webp', ac: 16, offGuard: true, weaknesses: [{ type: 'cold-iron', value: 5 }], extra: 1 }),
    { tokenId: 't1', sceneId: 's1', name: 'Goblin', img: 'x.webp', ac: 16, offGuard: true, weaknesses: [{ type: 'cold-iron', value: 5 }] },
  );
  assert.equal(pf2eTarget({ tokenId: 't2', name: 'Trap', ac: null }), null);
});

test('critical specialization notes pass through on strikes', () => {
  const cs = [{ when: 'hunted-prey', text: 'The target takes 1d6 persistent bleed damage.' }];
  const r = byKey(pf2eRollables({ strikes: [{ slug: 'kris', label: 'Kris', attack: [14], damage: '2d4 + 3 piercing', critDamage: '', critSpec: cs }] }));
  assert.deepEqual(r['strike:kris'].critSpec, cs);
  const none = byKey(pf2eRollables({ strikes: [{ slug: 'x', label: 'X', attack: [5], damage: '1d4', critDamage: '', critSpec: [] }] }));
  assert.equal(none['strike:x'].critSpec, undefined);
});

import { critSpecText } from './pf2e-build.js';

test('critSpecText turns PF2e enriched text into plain text', () => {
  assert.equal(critSpecText('<p>The target takes [[/r 1d6[bleed]]] persistent bleed damage.</p>'), 'The target takes 1d6 persistent bleed damage.');
  assert.equal(critSpecText('<p>Knock the target @UUID[Compendium.pf2e.conditionitems.Item.j91X7x0XSomq8d60]{Prone}.</p>'), 'Knock the target Prone.');
  assert.equal(critSpecText('Push it @Template[type:emanation|distance:5] away.'), 'Push it away.');
});

test('spell outcomes: each degree with its conditions, from linked and plain mentions', async () => {
  const { spellOutcomes } = await import('./pf2e-build.js');
  const html =
    '<p>You fill the target with terror.</p><hr /><p><strong>Critical Success</strong> The target is unaffected.</p>' +
    '<p><strong>Success</strong> The target is @UUID[Compendium.pf2e.conditionitems.Item.TBSHQspnbcqxsmjL]{Frightened 1}.</p>' +
    '<p><strong>Failure</strong> The target is frightened 2.</p>' +
    '<p><strong>Critical Failure</strong> The target is frightened 3 and @UUID[Compendium.pf2e.conditionitems.Item.x]{Fleeing} for 1 round.</p>';
  const out = spellOutcomes(html);
  assert.deepEqual(out[3], { text: 'The target is unaffected.', conditions: [] });
  assert.deepEqual(out[2].conditions, [{ slug: 'frightened', value: 1 }]);
  assert.deepEqual(out[1].conditions, [{ slug: 'frightened', value: 2 }]);
  assert.deepEqual(out[0].conditions, [{ slug: 'frightened', value: 3 }, { slug: 'fleeing' }]);
  assert.equal(out[0].text, 'The target is frightened 3 and Fleeing for 1 round.');
});

test('spell outcomes: valued condition without a number is 1; flat-footed is off-guard; no sections → null', async () => {
  const { spellOutcomes } = await import('./pf2e-build.js');
  const out = spellOutcomes('<p><strong>Success</strong> Unaffected.</p><p><strong>Failure</strong> The target is slowed and flat-footed.</p>');
  assert.deepEqual(out[1].conditions, [{ slug: 'slowed', value: 1 }, { slug: 'off-guard' }]);
  assert.equal(out[0], null);
  assert.equal(spellOutcomes('<p>Deals 6d6 fire damage.</p>'), null);
});

test('save spell rollable carries outcomes', () => {
  const html = '<p><strong>Success</strong> Unaffected.</p><p><strong>Failure</strong> The target is frightened 1.</p>';
  const [r] = pf2eRollables({ damageSpells: [{ id: 'f', name: 'Fear', damage: '', save: { stat: 'will', basic: false, dc: 20 }, description: html }] }).filter((x) => x.key === 'spellsave:f');
  assert.deepEqual(r.outcomes[1].conditions, [{ slug: 'frightened', value: 1 }]);
});

test('spell outcomes: "As failure, but …" inherits that degree\'s conditions', async () => {
  const { spellOutcomes } = await import('./pf2e-build.js');
  const out = spellOutcomes('<p><strong>Failure</strong> The target is sickened 1.</p><p><strong>Critical Failure</strong> As failure, but the duration is 1 minute.</p>');
  assert.deepEqual(out[0].conditions, [{ slug: 'sickened', value: 1 }]);
});

test('actionFeats: the feats that unlock a skill action in Discord', async () => {
  const { actionFeats } = await import('./pf2e-build.js');
  assert.deepEqual(actionFeats(['bon-mot', 'power-attack', undefined]), ['bon-mot']);
  assert.deepEqual(actionFeats([]), []);
});
