import test from 'node:test';
import assert from 'node:assert/strict';
import { createFloorRotator } from '../src/lib/floor-rotator.js';

const MS = 3800;
const COUNTS = { parter: 4, supanta: 3, mansarda: 5 };

function setup() {
  const changes = [];
  const rotator = createFloorRotator({
    getCount: (id) => COUNTS[id] ?? 0,
    onChange: (id, from, to) => changes.push([id, from, to]),
  });
  return { rotator, changes };
}

test('start de doua ori pe acelasi etaj => un singur interval (1 slide per interval)', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { rotator, changes } = setup();
  rotator.start('parter');
  rotator.start('parter');
  rotator.start('parter');
  t.mock.timers.tick(MS * 3);
  assert.equal(changes.length, 3);
  assert.deepEqual(changes.map((c) => c[2]), [1, 2, 3]);
  assert.equal(rotator.indexOf('parter'), 3);
});

test('stop apoi start: reia de la indexul pastrat', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { rotator, changes } = setup();
  rotator.start('parter');
  t.mock.timers.tick(MS * 2);
  rotator.stop('parter');
  assert.equal(rotator.isRunning('parter'), false);
  t.mock.timers.tick(MS * 5);
  assert.equal(changes.length, 2, 'oprit: niciun tick');
  rotator.start('parter');
  t.mock.timers.tick(MS);
  assert.deepEqual(changes.at(-1), ['parter', 2, 3]);
});

test('schimbare de etaj (3 etaje): stopAll + start nu lasa timere vii', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { rotator, changes } = setup();
  rotator.start('parter');
  rotator.stopAll();
  rotator.start('supanta');
  rotator.stopAll();
  rotator.start('mansarda');
  assert.equal(rotator.isRunning('parter'), false);
  assert.equal(rotator.isRunning('supanta'), false);
  assert.equal(rotator.isRunning('mansarda'), true);
  t.mock.timers.tick(MS * 2);
  assert.deepEqual(new Set(changes.map((c) => c[0])), new Set(['mansarda']));
  assert.equal(changes.length, 2);
  rotator.stopAll();
  t.mock.timers.tick(MS * 10);
  assert.equal(changes.length, 2);
});

test('pause/resume: opreste tick-urile fara sa piarda indexul', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { rotator, changes } = setup();
  rotator.start('parter');
  t.mock.timers.tick(MS);
  rotator.pause();
  assert.equal(rotator.isRunning('parter'), true);
  t.mock.timers.tick(MS * 10);
  assert.equal(changes.length, 1);
  rotator.start('parter'); // idempotent si in pauza
  rotator.resume();
  rotator.resume();
  t.mock.timers.tick(MS);
  assert.equal(changes.length, 2);
  assert.deepEqual(changes.at(-1), ['parter', 1, 2]);
});

test('etaj cu un singur slide sau fara slide-uri: nu porneste', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { rotator, changes } = setup();
  rotator.start('inexistent');
  assert.equal(rotator.isRunning('inexistent'), false);
  t.mock.timers.tick(MS * 3);
  assert.equal(changes.length, 0);
});
