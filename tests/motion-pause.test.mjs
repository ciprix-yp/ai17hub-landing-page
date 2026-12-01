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

// Pe telefon, butonul fix de pauză (bottom + înălțime) nu trebuie să acopere ultimul rând din footer la derulare maximă.
// Contractul pe sursă; măsurătoarea în browser (320-412 px, Chromium + WebKit) rulează în QA.
test('footer: spațiul de jos pe telefon depășește butonul de pauză, fără a ascunde butonul', async () => {
  const { readFileSync } = await import('node:fs');
  const footer = readFileSync(new URL('../src/components/Footer.astro', import.meta.url), 'utf8');
  const toggle = readFileSync(new URL('../src/components/MotionToggle.astro', import.meta.url), 'utf8');
  const bottom = Number(toggle.match(/\.motion-toggle \{\s*bottom: (\d+)px;/)[1]);
  const height = Number(toggle.match(/min-h-\[(\d+)px\]/)[1]);
  const tag = footer.match(/<footer class="([^"]*)"/)[1].split(/\s+/);
  const base = tag.find((c) => /^pb-\d+$/.test(c));
  const padPx = Number(base.slice(3)) * 4; // Tailwind: 1 unitate = 4 px
  assert.ok(padPx >= bottom + height, `pb ${padPx}px >= ${bottom + height}px (pauză)`);
  assert.ok(tag.includes('sm:pb-28'), 'de la 640 px pauza e jos-stânga: revine la 112 px, fără gol exagerat');
  // De la 640 px pauza e jos-stânga: bottom 1.5rem (24 px) + înălțime; spațiul md trebuie să o acopere.
  const mdPad = Number(tag.find((c) => /^md:pb-\d+$/.test(c)).slice(6)) * 4;
  const smBottom = Number(toggle.match(/\.motion-toggle \{ bottom: ([\d.]+)rem; \}/)[1]) * 16;
  assert.ok(mdPad >= smBottom + height, `md pb ${mdPad}px >= ${smBottom + height}px (pauză jos-stânga)`);
  const css = toggle.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/@media \(prefers-reduced-motion: reduce\)[\s\S]*$/, '');
  assert.ok(!/display:\s*none/.test(css), 'butonul rămâne vizibil (WCAG 2.2.2); se ascunde doar fără mișcare');
});
