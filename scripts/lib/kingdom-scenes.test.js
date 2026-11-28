import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSettlementScene } from './kingdom-scenes.js';

test('isSettlementScene matches only scenes listed in the kingdom flag', () => {
  const flag = { settlements: [{ sceneId: 'S1' }, { sceneId: 'S2', type: 'capital' }, null] };
  assert.equal(isSettlementScene(flag, 'S1'), true);
  assert.equal(isSettlementScene(flag, 'S2'), true);
  assert.equal(isSettlementScene(flag, 'S3'), false);
  assert.equal(isSettlementScene(flag, undefined), false);
  assert.equal(isSettlementScene({}, 'S1'), false);
  assert.equal(isSettlementScene(undefined, 'S1'), false);
});
