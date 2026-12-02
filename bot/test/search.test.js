import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchEntries, entryEmbed, resultsPayload, searchModal, normalize } from '../src/search.js';

const e = (name, extra = {}) => ({ id: `Compendium.pf2e.x.Item.${name.replace(/\W/g, '')}`, name, pack: 'Spells', ...extra });
const entries = [
  e('Fireball', { subtitle: 'Spell 3', traits: ['fire', 'manipulate'], text: 'A roaring blast of fire.' }),
  e('Fire Shield', { subtitle: 'Spell 4', traits: ['fire'] }),
  e('Produce Flame', { subtitle: 'Cantrip 1', traits: ['fire'], text: 'A small ball of fire.' }),
  e('Shield', { subtitle: 'Cantrip 1' }),
  e('Bonfire Ring', { subtitle: 'Item 2', pack: 'Equipment' }),
  e('Frightened', { subtitle: 'Condition', pack: 'Conditions' }),
];

test('normalize lowercases, strips accents and punctuation', () => {
  assert.equal(normalize("Dragon's  Breath (Élan)"), 'dragon s breath elan');
});

test('exact name first, then names starting with it, then names containing it', () => {
  const names = searchEntries(entries, 'fire').map((x) => x.name);
  assert.deepEqual(names.slice(0, 2), ['Fire Shield', 'Fireball']);
  assert.ok(names.indexOf('Bonfire Ring') > names.indexOf('Fireball'));
  assert.equal(searchEntries(entries, 'Fireball')[0].name, 'Fireball');
});

test('matches every word in any order, and traits and text count less than the name', () => {
  assert.deepEqual(searchEntries(entries, 'shield fire').map((x) => x.name), ['Fire Shield']);
  const names = searchEntries(entries, 'ball').map((x) => x.name);
  assert.equal(names[0], 'Fireball');
  assert.ok(names.includes('Produce Flame'), 'text match found');
});

test('blank or unmatched query gives nothing; results are capped', () => {
  assert.deepEqual(searchEntries(entries, '  '), []);
  assert.deepEqual(searchEntries(entries, 'zzz'), []);
  const many = Array.from({ length: 40 }, (_, n) => e(`Fire ${n}`));
  assert.equal(searchEntries(many, 'fire').length, 25);
});

test('the entry embed shows subtitle, traits, details, text and the pack', () => {
  const embed = entryEmbed({
    ...entries[0],
    rarity: 'uncommon',
    meta: [['Cast', '2 actions'], ['Range', '500 feet']],
    source: 'Player Core',
    img: 'https://foundry.example/icons/fireball.webp',
  });
  assert.equal(embed.title, 'Fireball');
  assert.match(embed.description, /^\*\*Spell 3\*\*/);
  assert.match(embed.description, /`Uncommon` `Fire` `Manipulate`/);
  assert.match(embed.description, /\*\*Cast\*\* 2 actions/);
  assert.match(embed.description, /A roaring blast of fire\./);
  assert.equal(embed.footer.text, 'Spells · Player Core');
  assert.equal(embed.thumbnail.url, 'https://foundry.example/icons/fireball.webp');
});

test('long text is cut to fit an embed; non-http images are left out', () => {
  const embed = entryEmbed(e('Long', { text: 'x'.repeat(10_000), img: 'systems/pf2e/icons/a.webp' }));
  assert.ok(embed.description.length <= 4096);
  assert.match(embed.description, /…$/);
  assert.equal(embed.thumbnail, undefined);
});

test('the results message lists matches in a menu with subtitle and pack', () => {
  const p = resultsPayload('fire', searchEntries(entries, 'fire'));
  assert.match(p.content, /matches for \*\*fire\*\*/);
  const menu = p.components[0].components[0];
  assert.equal(menu.custom_id, 'dr:srch:fire');
  assert.equal(menu.options[0].label, 'Fire Shield');
  assert.equal(menu.options[0].description, 'Spell 4 · Spells');
  assert.ok(menu.options.every((o) => o.value.length <= 100));
});

test('picking a result shows it above the same menu, with a Show in channel button', () => {
  const matches = searchEntries(entries, 'fire');
  const p = resultsPayload('fire', matches, matches[1]);
  assert.equal(p.embeds[0].title, matches[1].name);
  const menu = p.components[0].components[0];
  assert.equal(menu.options.find((o) => o.default)?.value, matches[1].id);
  assert.equal(p.components[1].components[0].custom_id, `dr:srshow:${matches[1].id}`);
});

test('the search pop-up asks for the text', () => {
  const m = searchModal();
  assert.equal(m.custom_id, 'dr:fsearch');
  assert.equal(m.components[0].component.custom_id, 'query');
});
