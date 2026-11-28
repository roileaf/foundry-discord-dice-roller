import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dnd5eRollables, doubleDice } from './dnd5e-build.js';

const data = {
  abilities: { str: { label: 'Strength', check: 3, save: 5 }, dex: { label: 'Dexterity', check: 2, save: 2 } },
  skills: { ath: { label: 'Athletics', total: 5 } },
  tools: { thief: { label: "Thieves' Tools", total: 4 } },
  init: 2,
  attacks: [{ id: 'sword:atk', name: 'Longsword', toHit: 5, damage: [{ formula: '1d8 + 3', type: 'slashing' }, { formula: '1d6', type: 'fire' }] }],
  saveDamage: [{ id: 'fireball', name: 'Fireball', damage: [{ formula: '8d6', type: 'fire' }] }],
  hitDice: [{ id: 'fighter', name: 'Fighter', denomination: 10, conMod: 2 }],
  spellDC: 14,
};
const byKey = (list) => Object.fromEntries(list.map((r) => [r.key, r]));
const ADV = ['advantage', 'disadvantage'];

test('ability checks, saves, skills, tools, initiative are pass-fail with advantage', () => {
  const r = byKey(dnd5eRollables(data));
  assert.deepEqual(r['check:str'], { key: 'check:str', label: 'Strength Check', group: 'Ability Check', dice: 'd20', mod: 3, rule: 'pass-fail', modes: ADV });
  assert.equal(r['save:str'].mod, 5);
  assert.equal(r['save:str'].label, 'Strength Save');
  assert.equal(r['skill:ath'].mod, 5);
  assert.equal(r['tool:thief'].group, 'Tool');
  assert.equal(r.initiative.mod, 2);
  assert.equal(r['check:str'].critOnNat, undefined);
});

test('death save', () => {
  assert.deepEqual(byKey(dnd5eRollables(data)).death, { key: 'death', label: 'Death Saving Throw', group: 'Save', dice: 'd20', mod: 0, rule: 'dnd5e-death-save', modes: ADV, dc: 10 });
});

test('attacks crit on nat 20 with doubled-dice crit damage', () => {
  const a = byKey(dnd5eRollables(data))['attack:sword:atk'];
  assert.equal(a.group, 'Attack');
  assert.equal(a.mod, 5);
  assert.equal(a.critOnNat, true);
  assert.deepEqual(a.damage, { normal: '1d8 + 3 slashing + 1d6 fire', critical: '2d8 + 3 slashing + 2d6 fire' });
});

test('save-only spell damage, hit dice, spell DC', () => {
  const r = byKey(dnd5eRollables(data));
  assert.deepEqual(r['spelldmg:fireball'], { key: 'spelldmg:fireball', label: 'Fireball Damage (fire)', group: 'Spell', dice: '8d6', mod: 0, rule: 'damage', modes: [] });
  assert.deepEqual(r['hd:fighter'], { key: 'hd:fighter', label: 'Hit Die (Fighter)', group: 'Other', dice: '1d10', mod: 2, rule: 'total', modes: [] });
  assert.equal(r.spelldc.rule, 'info');
  assert.equal(r.spelldc.mod, 14);
});

test('doubleDice doubles every die count, not modifiers', () => {
  assert.equal(doubleDice('1d8 + 3'), '2d8 + 3');
  assert.equal(doubleDice('2d6+1d4+2'), '4d6+2d4+2');
  assert.equal(doubleDice('d10'), '2d10');
});

test('empty data still gives death save', () => {
  assert.deepEqual(dnd5eRollables({}).map((r) => r.key), ['death']);
});

test('save spells become spell-save rollables (Dex save, DC, half on a success)', () => {
  const r = byKey(
    dnd5eRollables({
      saveDamage: [
        { id: 'fb', name: 'Fireball', damage: [{ formula: '8d6', type: 'Fire' }], save: { stat: 'dex', dc: 15, onSave: 'half' } },
        { id: 'hp', name: 'Hold Person', damage: [], save: { stat: 'wis', dc: 15, onSave: 'none' } },
      ],
    }),
  );
  assert.deepEqual(r['spellsave:fb'], {
    key: 'spellsave:fb',
    label: 'Fireball (Dex save, DC 15)',
    group: 'Spell',
    dice: '',
    mod: 0,
    rule: 'spell-save',
    modes: [],
    save: { stat: 'dex', dc: 15, onSave: 'half' },
    damage: { normal: '8d6 Fire' },
  });
  assert.equal(r['spelldmg:fb'], undefined);
  assert.equal(r['spellsave:hp'].label, 'Hold Person (Wis save, DC 15)');
  assert.equal(r['spellsave:hp'].damage, undefined);
});

test('5e target: AC and its rolls', async () => {
  const { dnd5eTarget } = await import('./dnd5e-build.js');
  assert.deepEqual(dnd5eTarget({ tokenId: 't', sceneId: 's', name: 'Goblin', ac: 15 }), { tokenId: 't', sceneId: 's', name: 'Goblin', img: null, ac: 15, offGuard: false, weaknesses: [] });
  assert.equal(dnd5eTarget({ tokenId: 't', name: 'x', ac: undefined }), null);
});
