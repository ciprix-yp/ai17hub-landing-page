import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotionPause, MOTION_PAUSE_EVENT, MOTION_PAUSED_CLASS } from '../src/lib/motion-pause.js';

function setup() {
  const target = new EventTarget();
  const classes = new Set();
  const root = {
    classList: {
      toggle(name, force) {
        if (force) classes.add(name);
        else classes.delete(name);
        return classes.has(name);
      },
    },
  };
  const events = [];
  target.addEventListener(MOTION_PAUSE_EVENT, (e) => events.push(e.detail.paused));
  return { motion: createMotionPause({ target, root }), classes, events };
}

test('pornește fără pauză și fără clasă', () => {
  const { motion, classes } = setup();
  assert.equal(motion.isPaused(), false);
  assert.equal(classes.has(MOTION_PAUSED_CLASS), false);
});

test('setPaused(true) emite evenimentul și pune clasa; setPaused(false) le anulează', () => {
  const { motion, classes, events } = setup();
  motion.setPaused(true);
  assert.equal(motion.isPaused(), true);
  assert.equal(classes.has(MOTION_PAUSED_CLASS), true);
  motion.setPaused(false);
  assert.equal(motion.isPaused(), false);
  assert.equal(classes.has(MOTION_PAUSED_CLASS), false);
  assert.deepEqual(events, [true, false]);
});

test('idempotent: aceeași valoare nu emite din nou', () => {
  const { motion, events } = setup();
  motion.setPaused(false);
  motion.setPaused(true);
  motion.setPaused(true);
  assert.deepEqual(events, [true]);
});

test('subscribe primește starea; dezabonarea oprește apelurile', () => {
  const { motion } = setup();
  const seen = [];
  const off = motion.subscribe((p) => seen.push(p));
  motion.setPaused(true);
  off();
  motion.setPaused(false);
  assert.deepEqual(seen, [true]);
});
