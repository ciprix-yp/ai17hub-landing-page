import test from 'node:test';
import assert from 'node:assert/strict';
import { createFloorRotator } from '../src/lib/floor-rotator.js';

// Cazuri limita pentru un singur timer per etaj (click repetat pe tab-ul activ, pauza globala, stop in pauza).
// Timerele sunt injectate, deci numaram exact cate intervale se creeaza si cate raman vii.
const MS = 3800;

function setup(counts = { parter: 4, supanta: 3, mansarda: 5 }) {
  const live = new Set();
  let created = 0;
  let nextId = 1;
  const callbacks = new Map();
  const changes = [];
  const rotator = createFloorRotator({
    getCount: (id) => counts[id] ?? 0,
    onChange: (id, from, to) => changes.push([id, from, to]),
    setIntervalFn: (fn, ms) => {
      assert.equal(ms, MS);
      const id = nextId++;
      created += 1;
      live.add(id);
      callbacks.set(id, fn);
      return id;
    },
    clearIntervalFn: (id) => {
      live.delete(id);
      callbacks.delete(id);
    },
  });
  /** Simuleaza o scurgere de MS: apeleaza o data fiecare interval viu. */
  const tick = () => [...callbacks.values()].forEach((fn) => fn());
  return { rotator, changes, counts, tick, live: () => live.size, created: () => created };
}

test('10 click-uri pe tab-ul activ (start repetat): un singur interval creat, un slide per tick', () => {
  const s = setup();
  for (let i = 0; i < 10; i += 1) s.rotator.start('parter');
  assert.equal(s.created(), 1);
  assert.equal(s.live(), 1);
  s.tick();
  s.tick();
  assert.equal(s.changes.length, 2);
});

test('pauza inainte de start: start nu creeaza interval; resume il creeaza o singura data', () => {
  const s = setup();
  s.rotator.pause();
  s.rotator.start('parter');
  assert.equal(s.created(), 0);
  assert.equal(s.rotator.isRunning('parter'), true);
  s.rotator.resume();
  s.rotator.resume();
  assert.equal(s.created(), 1);
  assert.equal(s.live(), 1);
  s.tick();
  assert.deepEqual(s.changes, [['parter', 0, 1]]);
});

test('stop in timpul pauzei: resume nu readuce etajul oprit la viata', () => {
  const s = setup();
  s.rotator.start('parter');
  s.rotator.pause();
  s.rotator.stop('parter');
  s.rotator.resume();
  assert.equal(s.live(), 0);
  assert.equal(s.rotator.isRunning('parter'), false);
  s.tick();
  assert.equal(s.changes.length, 0);
});

test('schimbare de tab in pauza: stopAll + start nou ramane in pauza pana la resume', () => {
  const s = setup();
  s.rotator.start('parter');
  s.rotator.pause();
  s.rotator.stopAll();
  s.rotator.start('supanta');
  assert.equal(s.live(), 0);
  s.rotator.resume();
  assert.equal(s.live(), 1);
  s.tick();
  assert.deepEqual(s.changes, [['supanta', 0, 1]]);
});

test('pause repetat nu pierde timerul de resume; fiecare pauza elibereaza intervalele (fara scurgeri)', () => {
  const s = setup();
  s.rotator.start('parter');
  s.rotator.start('mansarda');
  for (let i = 0; i < 5; i += 1) {
    s.rotator.pause();
    s.rotator.pause();
    assert.equal(s.live(), 0);
    s.rotator.resume();
    assert.equal(s.live(), 2);
  }
  // 2 initiale + 2 per resume
  assert.equal(s.created(), 2 + 5 * 2);
});

test('numarul de slide-uri scade sub index: tick-ul ramane in interval (modulo), fara slide inexistent', () => {
  const s = setup({ parter: 4 });
  s.rotator.start('parter');
  s.tick();
  s.tick();
  s.tick(); // index 3
  s.counts.parter = 2;
  s.tick();
  const [, from, to] = s.changes.at(-1);
  assert.equal(from, 3);
  assert.ok(to >= 0 && to < 2, `to=${to}`);
});

test('numarul de slide-uri devine 1 dupa pornire: tick-ul nu schimba nimic', () => {
  const s = setup({ parter: 3 });
  s.rotator.start('parter');
  s.counts.parter = 1;
  s.tick();
  assert.equal(s.changes.length, 0);
});

test('stop / stopAll / pause / resume pe stare goala sau etaj necunoscut: fara exceptii, fara timere', () => {
  const s = setup();
  s.rotator.stop('nu-exista');
  s.rotator.stopAll();
  s.rotator.pause();
  s.rotator.resume();
  s.rotator.start('nu-exista');
  assert.equal(s.created(), 0);
  assert.equal(s.rotator.indexOf('nu-exista'), 0);
  assert.equal(s.rotator.paused, false);
});

test('doua etaje pornite in paralel isi pastreaza indexul independent; ritmul e cel din interval', () => {
  const s = setup();
  s.rotator.start('parter');
  s.tick();
  s.rotator.start('supanta');
  s.tick();
  assert.equal(s.rotator.indexOf('parter'), 2);
  assert.equal(s.rotator.indexOf('supanta'), 1);
  assert.equal(s.live(), 2);
});
