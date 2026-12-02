import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movementText } from '../src/map-turn.js';

const ft = { distance: 5, units: 'ft' };

test('PF2e: Strides, actions and what is left of the current Stride', () => {
  assert.equal(movementText('pf2e', { feet: 10, speed: 25, grid: ft }), 'This turn: 10 ft = 1 Stride (1 action), 15 ft left in it.');
  assert.equal(movementText('pf2e', { feet: 30, speed: 25, grid: ft }), 'This turn: 30 ft = 2 Strides (2 actions), 20 ft left in this Stride.');
  assert.equal(movementText('sf2e', { feet: 50, speed: 25, grid: ft }), 'This turn: 50 ft = 2 Strides (2 actions). Moving on takes a 3rd action.');
  assert.equal(movementText('pf2e', { feet: 80, speed: 25, grid: ft }), 'This turn: 80 ft = 4 Strides: more than the 3 actions of one turn.');
});

test('D&D 5e: Speed, then the Dash action', () => {
  assert.equal(movementText('dnd5e', { feet: 20, speed: 30, grid: ft }), 'This turn: 20 ft of 30 ft Speed, 10 ft left.');
  assert.equal(movementText('dnd5e', { feet: 30, speed: 30, grid: ft }), 'This turn: 30 ft of 30 ft Speed, 0 ft left. Moving on takes the Dash action.');
  assert.equal(movementText('dnd5e', { feet: 45, speed: 30, grid: ft }), 'This turn: 45 ft: needs the Dash action, 15 ft left.');
  assert.equal(movementText('dnd5e', { feet: 65, speed: 30, grid: ft }), 'This turn: 65 ft: more than Speed + Dash (60 ft).');
});

test('Draw Steel: squares against the move action, then the main action used to move', () => {
  const sq = { distance: 1, units: 'sq' };
  assert.equal(movementText('draw-steel', { feet: 3, speed: 5, grid: sq }), 'This turn: 3 of 5 squares (move action), 2 left.');
  assert.equal(movementText('draw-steel', { feet: 35, speed: 5, grid: ft }), 'This turn: 7 squares: move action + main action, 3 left.');
  assert.equal(movementText('draw-steel', { feet: 11, speed: 5, grid: sq }), 'This turn: 11 squares: more than two moves (10 squares).');
});

test('Daggerheart: range bands instead of Speed', () => {
  assert.equal(movementText('daggerheart', { feet: 20, speed: null, grid: ft }), 'This turn: 4 squares, within Close range (part of an action), 2 left.');
  assert.equal(movementText('daggerheart', { feet: 50, speed: null, grid: ft }), 'This turn: 10 squares, beyond Close range: may need an Agility Roll.');
  assert.equal(movementText('daggerheart', { feet: 70, speed: null, grid: ft }), 'This turn: 14 squares, beyond Far range.');
});

test('other systems: against Speed when there is one, else just the distance', () => {
  assert.equal(movementText('swade', { feet: 20, speed: 30, grid: ft }), 'This turn: 20 ft of 30 ft Speed, 10 ft left.');
  assert.equal(movementText('swade', { feet: 40, speed: 30, grid: ft }), 'This turn: 40 ft of 30 ft Speed (over Speed).');
  assert.equal(movementText('swade', { feet: 15, speed: null, grid: { distance: 1.5, units: 'm' } }), 'This turn: 15 m.');
  assert.equal(movementText('pf2e', { feet: 15, speed: null, grid: ft }), 'This turn: 15 ft.');
});
