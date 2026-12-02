import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUICK_HINTS, quickQuery, statusKey } from './assistant-ui.js';

test('quickQuery searches for the NPC, actor, scene and template words, not the key', () => {
  const q = quickQuery({ quick: 'npc', target: 'Old Bokken', actorName: 'Bokken', sceneName: 'Oleg\'s Trading Post' });
  assert.match(q, /Old Bokken/);
  assert.match(q, /Bokken/);
  assert.match(q, /Oleg's Trading Post/);
  assert.match(q, /say/);
  assert.doesNotMatch(q, /\bnpc\b/);
});

test('quickQuery keeps a typed question and skips empty parts', () => {
  assert.equal(quickQuery({ question: 'where is the lair?' }), 'where is the lair?');
  const q = quickQuery({ quick: 'here', sceneName: 'Stag Lord Fort' });
  assert.equal(q, `${QUICK_HINTS.here} Stag Lord Fort`);
  assert.equal(quickQuery({ quick: 'bogus' }), '');
  assert.equal(quickQuery({}), '');
});

test('QUICK_HINTS covers every quick button', () => {
  assert.deepEqual(Object.keys(QUICK_HINTS).sort(), ['here', 'name', 'next', 'npc']);
});

test('statusKey changes only when what the status bar shows changes', () => {
  const status = { listening: false, channel: null, people: 0, stt: { ok: true }, lines: [], optedOut: 0 };
  const channels = [{ id: '333333333333333333', name: 'Table', members: 2 }];
  const k = statusKey({ status, error: null, channels });
  assert.equal(statusKey({ status: { ...status }, error: null, channels: [{ ...channels[0] }] }), k);
  assert.notEqual(statusKey({ status, error: null, channels: [{ ...channels[0], members: 3 }] }), k);
  assert.notEqual(statusKey({ status: { ...status, lines: ['[10:00:00] Ann: hi'] }, error: null, channels }), k);
  assert.notEqual(statusKey({ status: null, error: 'down', channels }), k);
  assert.notEqual(statusKey({ status, error: null, channels, channel: 'x' }), k);
});
