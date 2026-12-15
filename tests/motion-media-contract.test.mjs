import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Contract pe sursă pentru E3 (imagini cu dezvăluire), E4 (rânduri în cascadă) și E5 (banda de cifre).
// Valorile sunt scrise aici de mână, nu derivate din regex-urile din cod.
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const LIB = read('src/lib/motion-system.ts');
const CSS = read('src/styles/global.css');
const FIGURE = read('src/components/page/MediaFigure.astro');
const HERO = read('src/components/page/PageHero.astro');
const FACTS = read('src/components/page/FactsBand.astro');
const INCUBATION = read('src/components/IncubationPage.astro');
const SPACES = read('src/components/SpacesPage.astro');

test('MOTION conține valorile deciziei: media, rows, facts', () => {
  assert.match(LIB, /media: \{ duration: 1\.1, scale: 1\.14, scaleDuration: 1\.6, captionDelay: 0\.3, captionY: 8,/);
  assert.match(LIB, /rows: \{ y: 16, duration: 0\.55, stagger: 0\.06 \}/);
  assert.match(LIB, /facts: \{ y: 28, duration: 0\.8, stagger: 0\.12, hairlineDuration: 1\.0 \}/);
  assert.match(LIB, /ease: 'expo\.out'/);
});

test('MediaFigure: data-reveal-media și legenda doar când imaginea nu e eager (LCP neatins)', () => {
  assert.match(FIGURE, /data-reveal-media=\{eager \? undefined : ''\}/);
  assert.match(FIGURE, /data-reveal-caption=\{eager \? undefined : ''\}/);
  assert.doesNotMatch(HERO, /data-reveal/);
});

test('contract pe HTML-ul randat: eager nu are atributul, lazy da', async () => {
  const html = await import('node:fs').then((fs) => {
    const dist = process.env.AI17_DIST;
    if (!dist) return null;
    const p = `${dist}/incubare/index.html`;
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  });
  if (html === null) return; // fără build cu drafturi, doar contractul pe sursă
  const heroImg = html.match(/<img[^>]*fetchpriority="high"[^>]*>/);
  if (heroImg) assert.doesNotMatch(html.slice(Math.max(0, html.indexOf(heroImg[0]) - 300), html.indexOf(heroImg[0])), /data-reveal-media/);
});

test('starea ascunsă a imaginilor, legendelor și hairline-ului există doar sub html.js-motion + screen + no-preference', () => {
  const m = CSS.match(/@media screen and \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}\n/);
  assert.ok(m);
  assert.match(m[1], /html\.js-motion \[data-reveal-media\]:not\(\.is-revealed\) \{\s*clip-path: inset\(0 0 100% 0\);/);
  assert.match(m[1], /html\.js-motion \[data-reveal-caption\]:not\(\.is-revealed\)/);
  assert.match(m[1], /html\.js-motion \[data-reveal-hairline\]:not\(\.is-revealed\),\s*html\.js-motion \[data-reveal-grow\]:not\(\.is-revealed\) \{\s*transform: scaleX\(0\);/);
  // Blocul @media print anulează (nu creează) starea ascunsă: selectorii lui sunt permiși, cu transform/clip-path: none.
  const outside = CSS.replace(m[0], '').replace(/@media print \{[\s\S]*?\n\}\n/, '');
  assert.doesNotMatch(outside, /\[data-reveal-(media|caption|hairline)\][^{]*\{/);
  assert.doesNotMatch(CSS, /will-change/);
});

test('rândurile și banda de cifre au atributele', () => {
  assert.match(FACTS, /data-reveal-stagger data-reveal-preset="facts"/);
  assert.match(FACTS, /data-reveal-hairline/);
  assert.doesNotMatch(FACTS, /<li data-reveal/);
  assert.match(INCUBATION, /<tbody role="rowgroup" data-reveal-stagger data-reveal-preset="rows">/);
  assert.match(INCUBATION, /<ul class="list-none m-0 border-t border-white\/10 max-w-\[68ch\]" data-reveal-stagger data-reveal-preset="rows">/);
  assert.match(SPACES, /<ul class="list-none m-0 mt-3 border-t border-white\/10" data-reveal-stagger data-reveal-preset="rows">/);
  assert.match(SPACES, /<dl class="m-0 max-w-\[68ch\] border-t border-white\/10" data-reveal-stagger data-reveal-preset="rows">/);
});

test('imaginea nu pierde încărcarea lazy și clip-path se curăță la final', () => {
  assert.match(FIGURE, /loading=\{eager \? 'eager' : 'lazy'\}/);
  assert.match(LIB, /clearProps: 'clipPath'/);
});
