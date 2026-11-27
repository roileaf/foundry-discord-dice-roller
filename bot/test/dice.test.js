import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollFormula, rollD20, DiceError } from '../src/dice.js';
import { seq } from './helpers.js';

test('2d6+3 sums dice and constant', () => {
  const r = rollFormula('2d6+3', seq(0, 0.99));
  assert.deepEqual(r.terms[0].results, [1, 6]);
  assert.equal(r.total, 10);
});

test('4d6kh3 keeps highest three', () => {
  const r = rollFormula('4d6kh3', seq(0, 0.2, 0.5, 0.99));
  assert.deepEqual(r.terms[0].results, [1, 2, 4, 6]);
  assert.deepEqual(r.terms[0].kept, [false, true, true, true]);
  assert.equal(r.total, 12);
});

test('2d20kl1 keeps lowest', () => {
  const r = rollFormula('2d20kl1', seq(0.5, 0.1));
  assert.equal(r.total, 3);
});

test('1d20-1 subtracts constant', () => {
  const r = rollFormula('1d20-1', () => 0.5);
  assert.equal(r.total, 10);
});

test('d8 implies one die', () => {
  const r = rollFormula('d8', () => 0);
  assert.equal(r.terms[0].count, 1);
  assert.equal(r.total, 1);
});

test('whitespace and case tolerated', () => {
  const r = rollFormula(' 2D6 + 1 ', () => 0);
  assert.equal(r.total, 3);
});

for (const bad of ['1000d1000', '2d0', '2d6+', 'abc', '101d6', '60d6+60d6', '1d1001', '', '2d6kh3']) {
  test(`rejects bad formula "${bad}"`, () => {
    assert.throws(() => rollFormula(bad, () => 0), DiceError);
  });
}

test('rollD20 reports natural and total', () => {
  const r = rollD20(5, () => 0.95);
  assert.equal(r.natural, 20);
  assert.equal(r.total, 25);
  assert.equal(r.formula, '1d20+5');
});

test('rollD20 negative modifier formula', () => {
  const r = rollD20(-2, () => 0);
  assert.equal(r.formula, '1d20-2');
  assert.equal(r.total, -1);
});

import { evaluateExpression } from '../src/dice.js';

test('evaluateExpression handles PF2e crit doubling', () => {
  const r = evaluateExpression('2 * (1d8 + 1 + 1d4) + 1d10', () => 0);
  assert.equal(r.total, 7);
  assert.equal(r.text, '2 * (1d8 [1] + 1 + 1d4 [1]) + 1d10 [1]');
  assert.equal(r.terms.filter((t) => t.type === 'dice').length, 3);
});

test('evaluateExpression respects precedence and subtraction', () => {
  assert.equal(evaluateExpression('1 + 2 * 3 - 1', () => 0).total, 6);
});

for (const bad of ['2 * (', '1d6 / 2', '()', '2 *', '200d6']) {
  test(`evaluateExpression rejects "${bad}"`, () => {
    assert.throws(() => evaluateExpression(bad, () => 0), DiceError);
  });
}
