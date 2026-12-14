import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Contract pe sursă pentru E6 (parallax pe hero) și E7 (bara de ancore cu secțiunea activă). Intrări fixe, scrise de mână.
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const LIB = read('src/lib/motion-system.ts');
const CSS = read('src/styles/global.css');
const HERO = read('src/components/page/PageHero.astro');
const FIGURE = read('src/components/page/MediaFigure.astro');
const SPACES = read('src/components/SpacesPage.astro');

test('PageHero marchează doar cadrul imaginii cu parallax; H1 nu primește nimic', () => {
  assert.match(HERO, /<MediaFigure[^>]* eager parallax /);
  const h1 = HERO.split('\n').find((l) => l.includes('<h1'));
  assert.ok(h1 && !h1.includes('data-parallax') && !h1.includes('parallax'));
  assert.match(FIGURE, /data-parallax=\{parallax \? '' : undefined\}/);
  assert.equal(FIGURE.match(/data-parallax=/g).length, 1);
  assert.match(FIGURE, /parallax = false/);
});

test('scale-ul static al imaginii există doar sub screen + no-preference + html.js-motion și egal cu MOTION.parallax.scale', () => {
  const block = CSS.slice(CSS.indexOf('@media screen and (prefers-reduced-motion: no-preference)'));
  const rule = block.indexOf('html.js-motion [data-parallax] img');
  assert.ok(rule > 0, 'regula lipsește sau nu e în blocul screen + no-preference');
  assert.ok(block.indexOf('transform: scale(1.1)', rule) > rule);
  // Regula de scale e unică; în afară de ea, doar anularea la tipărire (@media print, `transform: none`).
  assert.equal(CSS.replace(/@media print \{[\s\S]*?\n\}\n/, '').split('[data-parallax]').length - 1, 1, 'o singură regulă cu [data-parallax]');
  assert.match(LIB, /parallax: \{ scale: 1\.1, yPercent: 8, yPercentSmall: 4, smallBelow: 640, scrub: 0\.6, start: 'top top', end: 'bottom top' \}/);
});

test('initMotion iese la reduced-motion/print înainte de parallax; bara de ancore rulează înainte de ieșire', () => {
  const body = LIB.slice(LIB.indexOf('export function initMotion'));
  const exit = body.indexOf("if (prefersReducedMotion() || window.matchMedia('print').matches) return;");
  assert.ok(exit > 0);
  assert.ok(body.indexOf('initAnchorBar();') < exit);
  assert.ok(body.indexOf('parallaxFrames.forEach') > exit);
  assert.ok(body.indexOf('parallaxFrames.forEach') > body.indexOf('classList.add(MOTION_CLASS)'));
});

test('parallax: scrub fără ease, pauza oprește și readuce la 0', () => {
  const fn = LIB.slice(LIB.indexOf('function initParallax'), LIB.indexOf('function initAnchorBar'));
  assert.match(fn, /ease: 'none'/);
  assert.match(fn, /scrub: p\.scrub/);
  assert.match(fn, /onMotionPause\(apply\)/);
  assert.match(fn, /st\.disable\(false\)/);
  assert.match(fn, /gsap\.set\(image, \{ yPercent: 0 \}\)/);
  assert.doesNotMatch(fn, /opacity|display|visibility/);
});

test('bara SpacesPage are data-anchor-bar și linkuri href="#id" către id-uri existente', () => {
  assert.match(SPACES, /<nav id="spatii-ancore" class="anchor-bar" data-anchor-bar /);
  assert.match(SPACES, /<a href=\{`#\$\{a\.id\}`\}/);
  assert.match(SPACES, /<section id=\{level\.id\}/);
  assert.match(SPACES, /<section id="facilitati"/);
  assert.match(SPACES, /\{ id: 'facilitati', label:/);
  assert.match(LIB, /MOTION\.anchors|anchors: \{ duration: 0\.45, line: 'top 30%' \}/);
});

test('ancore: aria-current="location", indicator 2 px, scrollTo pe listă, fără scrollIntoView, stare fără tranziție la reduced/pauză', () => {
  assert.match(LIB, /setAttribute\('aria-current', 'location'\)/);
  assert.match(LIB, /list\.scrollTo\(\{ left, behavior:/);
  assert.doesNotMatch(LIB, /scrollIntoView/);
  assert.match(LIB, /animate && placed && !prefersReducedMotion\(\) && !isPaused\(\)/);
  assert.match(CSS, /\.anchor-indicator \{[^}]*height: 2px;[^}]*background: var\(--color-accent/);
  assert.match(LIB, /duration: MOTION\.anchors\.duration, ease: MOTION\.ease/);
  assert.match(LIB, /anchors: \{ duration: 0\.45,/);
});
