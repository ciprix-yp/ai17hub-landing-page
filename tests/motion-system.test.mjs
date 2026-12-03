import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Contract pe sursă pentru sistemul comun de mișcare (src/lib/motion-system.ts, global.css, BaseLayout).
// Măsurătoarea reală (hover, capturi) se face în browser; aici se păzesc atributele, clasele și garanțiile de accesibilitate.
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const LIB = read('src/lib/motion-system.ts');
const CSS = read('src/styles/global.css');
const LAYOUT = read('src/layouts/BaseLayout.astro');
const VERTICALS = read('src/components/FourVerticals.astro');

test('mecanismul: atributele data-reveal, data-reveal-stagger, data-reveal-item și data-reveal-y', () => {
  for (const attr of ['[data-reveal]', '[data-reveal-stagger]', '[data-reveal-item]']) {
    assert.ok(LIB.includes(attr), attr);
  }
  assert.match(LIB, /dataset\.revealY/);
  assert.match(LIB, /dataset\.revealStagger/);
});

test('valorile standard sunt cele din secțiunile paginii principale', () => {
  assert.match(LIB, /y: 28,/);
  assert.match(LIB, /duration: 0\.65,/);
  assert.match(LIB, /ease: 'power3\.out'/);
  assert.match(LIB, /start: 'top 88%'/);
  assert.match(LIB, /stagger: 0\.08/);
  assert.match(LIB, /once: true/);
});

test('după apariție nu rămâne transform inline (hover CSS poate ridica cardul)', () => {
  assert.match(LIB, /clearProps: 'opacity,transform'/);
  assert.match(LIB, /REVEALED_CLASS = 'is-revealed'/);
});

test('clasa js-motion se pune din script și doar fără prefers-reduced-motion', () => {
  assert.match(LIB, /MOTION_CLASS = 'js-motion'/);
  assert.match(LIB, /classList\.add\(MOTION_CLASS\)/);
  assert.match(LIB, /if \(prefersReducedMotion\(\)\) return;/);
  assert.match(LIB, /prefers-reduced-motion: reduce/);
});

test('starea ascunsă există doar sub html.js-motion și în no-preference (fără JS totul e vizibil)', () => {
  const m = CSS.match(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}\n/);
  assert.ok(m, 'blocul no-preference lipsește');
  assert.match(m[1], /html\.js-motion \[data-reveal\]:not\(\.is-revealed\)/);
  assert.match(m[1], /html\.js-motion \[data-reveal-item\]:not\(\.is-revealed\)/);
  assert.match(m[1], /opacity: 0;/);
  // Nicio regulă care ascunde [data-reveal*] în afara lui html.js-motion
  const hidden = CSS.split('\n').filter((l) => /\[data-reveal/.test(l) && !/html\.js-motion/.test(l));
  assert.deepEqual(hidden, []);
});

test('doar transform și opacity: fără transition: all, fără proprietăți de layout în animații', () => {
  assert.doesNotMatch(LIB, /transition: *all/);
  const card = CSS.match(/\.card-surface \{([\s\S]*?)\n  \}/)[1];
  assert.doesNotMatch(card, /transition:\s*all/);
  assert.match(card, /transform 0\.3s[\s\S]*box-shadow 0\.3s[\s\S]*border-color 0\.25s/);
  assert.doesNotMatch(LIB, /\b(top|left|width|height|margin)\s*:/);
});

test('.card-lift: ridicare la hover doar pe dispozitive cu hover; fără ridicare la reduced-motion', () => {
  const hover = CSS.match(/@media \(hover: hover\) \{\s*\.card-lift:hover \{([\s\S]*?)\n    \}/);
  assert.ok(hover, '.card-lift:hover în @media (hover: hover)');
  assert.match(hover[1], /transform: translateY\(-7px\) scale\(1\.007\)/);
  assert.match(CSS, /prefers-reduced-motion: reduce\) \{\s*\.card-surface \{\s*transition: none;\s*\}\s*\.card-lift:hover \{\s*transform: none;/);
});

test('BaseLayout: un singur script de mișcare, fără JS inline nou, MotionToggle implicit activ', () => {
  assert.match(LAYOUT, /import \{ initMotion \} from '\.\.\/lib\/motion-system'/);
  assert.match(LAYOUT, /motion = true,/);
  assert.match(LAYOUT, /\{motion && <MotionToggle lang=\{lang\} \/>\}/);
  assert.equal(LAYOUT.match(/^ *<script>$/gm).length, 3, 'Lenis, mișcare, rotator: toate pachetate, fără is:inline');
  assert.doesNotMatch(LAYOUT, /is:inline/);
});

test('pauza globală: aparițiile în curs se finalizează, cele viitoare apar instant', () => {
  assert.match(LIB, /onMotionPause/);
  assert.match(LIB, /isPaused\(\)/);
  assert.match(LIB, /progress\(1\)/);
});

test('HomePage nu mai depinde de prop-ul motion; paginile fără mișcare o scot explicit', () => {
  assert.doesNotMatch(read('src/components/HomePage.astro'), /<BaseLayout motion/);
  for (const f of ['src/components/EventsPage.astro', 'src/components/NotFoundPage.astro', 'src/components/LegalDoc.astro']) {
    assert.match(read(f), /motion=\{false\}/, f);
  }
  for (const f of readdirSync(new URL('../src/pages/legal', import.meta.url))) {
    assert.match(read(`src/pages/legal/${f}`), /motion=\{false\}/, f);
  }
});

test('FourVerticals folosește mecanismul și clasele comune, fără style inline nou', () => {
  assert.match(VERTICALS, /data-reveal-stagger/);
  assert.match(VERTICALS, /card-surface/);
  assert.match(VERTICALS, /card-lift/);
  assert.doesNotMatch(VERTICALS, /reveal-v|vertical-card/);
  assert.doesNotMatch(VERTICALS, /gsap/);
  // Bordura a trecut în .card-surface: inline-ul nu o mai duce (altfel ar bate border-color de la hover)
  assert.doesNotMatch(VERTICALS, /style="[^"]*border:/);
});
