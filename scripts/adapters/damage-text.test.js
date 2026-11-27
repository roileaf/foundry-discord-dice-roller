import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitDamageText } from './damage-text.js';

test('single type', () => {
  assert.deepEqual(splitDamageText('1d12 electricity'), { formula: '1d12', types: ['electricity'] });
});

test('multiple types and persistent', () => {
  assert.deepEqual(splitDamageText('2d6 fire + 1d6 persistent fire'), { formula: '2d6+1d6', types: ['fire', 'persistent fire'] });
});

test('no type, modifiers kept', () => {
  assert.deepEqual(splitDamageText('1d10 + 2'), { formula: '1d10+2', types: [] });
});

test('empty', () => {
  assert.deepEqual(splitDamageText(''), { formula: '', types: [] });
});
