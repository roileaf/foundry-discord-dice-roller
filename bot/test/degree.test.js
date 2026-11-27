import { test } from 'node:test';
import assert from 'node:assert/strict';
import { degreeOf, DEGREE_LABELS } from '../src/degree.js';

test('thresholds by 10', () => {
  assert.equal(degreeOf(30, 20), 3);
  assert.equal(degreeOf(20, 20), 2);
  assert.equal(degreeOf(19, 20), 1);
  assert.equal(degreeOf(10, 20), 0);
  assert.equal(degreeOf(11, 20), 1);
});

test('natural 20 bumps one step', () => {
  assert.equal(degreeOf(15, 20, 20), 2);
});

test('natural 1 drops one step', () => {
  assert.equal(degreeOf(25, 20, 1), 1);
});

test('nat shifts clamp', () => {
  assert.equal(degreeOf(35, 20, 20), 3);
  assert.equal(degreeOf(5, 20, 1), 0);
});

test('labels', () => {
  assert.deepEqual(DEGREE_LABELS, ['Critical Failure', 'Failure', 'Success', 'Critical Success']);
});
