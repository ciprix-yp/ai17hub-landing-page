import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Contract pe sursă pentru Motion v1 pe Acasă și Evenimente. Intrări fixe, scrise de mână (nu derivate din cod).
const read = (rel) => readFileSync(new URL(`../src/components/${rel}`, import.meta.url), 'utf8');

/** Componentele paginii principale (HomePage.astro) și ale paginii Evenimente. */
const FILES = [
  'AwardsSection.astro',
  'StatsBar.astro',
  'WhatIsAI17.astro',
  'FourVerticals.astro',
  'Spaces.astro',
  'Timeline1906.astro',
  'CaptureForm.astro',
  'JournalSection.astro',
  'MassStudio.astro',
  'EventsPage.astro',
  'ArchiveCard.astro',
];

/** Titluri H2 care NU primesc data-reveal-lines, cu motivul. Cheia = id-ul h2. */
const H2_EXCEPTIONS = {
  'what-is-title': 'secțiunea are o secvență locală (.reveal-item: eyebrow, titlu, paragrafe, linie, citat); un singur mecanism per element',
};

const h2Tags = (src) => [...src.matchAll(/<h2\b[^>]*>/g)].map((m) => m[0]);
const idOf = (tag) => /\bid="([^"]+)"/.exec(tag)?.[1];

test('fiecare h2 din Acasă și Evenimente are data-reveal-lines sau e în lista de excepții', () => {
  let total = 0;
  for (const f of FILES) {
    for (const tag of h2Tags(read(f))) {
      total += 1;
      const id = idOf(tag);
      if (id && id in H2_EXCEPTIONS) {
        assert.ok(!tag.includes('data-reveal-lines'), `${f} #${id}: excepție care are totuși lines`);
        continue;
      }
      assert.ok(tag.includes('data-reveal-lines'), `${f} ${id ?? tag}: h2 fără data-reveal-lines`);
      assert.ok(!/data-reveal(?![-\w])|data-reveal-item|class="[^"]*\breveal-(?:item|s|m|t|j)\b/.test(tag), `${f} ${id}: h2 cu două mecanisme`);
    }
  }
  assert.equal(total, 11, 'număr h2 în componentele verificate');
});

test('nicio H1 și niciun element din formular nu are data-reveal*', () => {
  for (const f of [...FILES, 'HeroSlideshow.astro']) {
    const src = read(f);
    for (const m of src.matchAll(/<h1\b[^>]*>/g)) assert.ok(!m[0].includes('data-reveal'), `${f}: h1 cu data-reveal`);
  }
  const form = read('CaptureForm.astro');
  const formBody = form.slice(form.indexOf('<form'));
  assert.ok(formBody.length > 100, 'formularul există în sursă');
  assert.ok(!formBody.includes('data-reveal'), 'CaptureForm: data-reveal* în formular');
  assert.ok(!formBody.includes('reveal-'), 'CaptureForm: clasă .reveal-* în formular');
  assert.ok(!read('HeroSlideshow.astro').includes('data-reveal'), 'HeroSlideshow fără data-reveal*');
});

test('titlurile cu data-reveal-lines au eyebrow marcat (dacă există) și InfiniteLine sync în același bloc', () => {
  for (const f of FILES) {
    const src = read(f);
    const lines = (src.match(/data-reveal-lines/g) ?? []).length;
    if (lines === 0) continue;
    const syncs = (src.match(/<InfiniteLine\b[^>]*\bsync\b/g) ?? []).length;
    assert.equal(syncs, lines, `${f}: ${lines} titluri cu lines, ${syncs} linii sync`);
    // Eyebrow-urile (p.eyebrow) din antetele cu titlu pe rânduri sunt marcate.
    for (const m of src.matchAll(/<p class="eyebrow[^"]*"[^>]*>/g)) {
      if (m[0].includes('hero-enter')) continue; // eyebrow-ul din hero intră prin page-enter (CSS)
      assert.ok(m[0].includes('data-reveal-eyebrow'), `${f}: eyebrow fără data-reveal-eyebrow: ${m[0]}`);
    }
  }
});

test('un titlu nu stă în același timp sub un wrapper animat local (.reveal-*) sau data-reveal', () => {
  // Fiecare h2 cu lines are ca părinte un bloc fără reveal; verificat pe sursă: blocul de antet nu poartă .reveal-*.
  const headers = [
    ['Spaces.astro', /<div class="mb-12 text-center">\s*<p class="eyebrow mb-4" data-reveal-eyebrow>/],
    ['JournalSection.astro', /<div class="mb-12 text-center">\s*<p class="eyebrow mb-4" data-reveal-eyebrow>/],
    ['Timeline1906.astro', /<div class="mb-14 text-center">\s*<p class="eyebrow mb-4" data-reveal-eyebrow>/],
    ['MassStudio.astro', /<div class="mb-6">\s*<p class="eyebrow mb-6" data-reveal-eyebrow>/],
  ];
  for (const [f, re] of headers) assert.match(read(f), re, `${f}: antetul are wrapper fără reveal`);
  assert.ok(!/<div class="section-container text-center" data-reveal>/.test(read('EventsPage.astro')), 'EventsPage: CTA nu mai animă tot containerul');
});

test('StatsBar: cascadă facts pe grila de cifre, contoarele rămân pe .stat-number', () => {
  const src = read('StatsBar.astro');
  assert.match(src, /role="list" data-reveal-stagger data-reveal-preset="facts"/);
  assert.match(src, /data-reveal-hairline/);
  assert.match(src, /querySelectorAll<HTMLElement>\('\.stat-number:not\(\[data-fixed\]\)'\)/);
  assert.ok(!/class="stat-item[^"]*"[^>]*data-reveal/.test(src), 'stat-item nu are propriul data-reveal');
});

test('ArchiveCard: fotografiile lazy au cadru data-reveal-media, imaginile rămân prin astro:assets', () => {
  const src = read('ArchiveCard.astro');
  assert.equal((src.match(/data-reveal-media/g) ?? []).length, 1);
  assert.match(src, /import \{ Image \} from 'astro:assets'/);
  assert.ok(!src.includes('<img'), 'fără <img> direct');
  assert.ok(!/loading="eager"/.test(src), 'nicio imagine eager în arhivă');
});
