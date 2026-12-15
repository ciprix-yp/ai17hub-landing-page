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

/** Titluri H2 care NU primesc data-reveal-lines, cu motivul. Cheia = id-ul h2. Nicio excepție: toate titlurile din Acasă au E1. */
const H2_EXCEPTIONS = {};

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

// ── Motion v1.1: WhatIsAI17, MassStudio, Timeline1906 pe sistemul comun ────────────────────────────────────────────
const MIGRATED = ['WhatIsAI17.astro', 'MassStudio.astro', 'Timeline1906.astro'];
const readRoot = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('cele 3 componente migrate nu mai au GSAP local, clase .reveal-* sau <script> de apariții', () => {
  for (const f of MIGRATED) {
    const src = read(f);
    assert.ok(!/from 'gsap|gsap\.|ScrollTrigger/.test(src), `${f}: GSAP local`);
    assert.ok(!/class="[^"]*\breveal-(?:item|t|m)\b/.test(src), `${f}: clasă .reveal-* veche`);
    assert.ok(!/['"]#(?:proiect|echipa|poveste) \.reveal-/.test(src), `${f}: selector .reveal-* vechi`);
    // nosemgrep: javascript.lang.security.audit.unknown-value-with-script-tag.unknown-value-with-script-tag -- fals pozitiv: regex pe sursa unei componente din repo, nu HTML construit pentru un browser
    assert.ok(!/<script\b/.test(src.replace(/<script type="application\/json"[^>]*>/g, '')), `${f}: <script> rămas`);
    assert.ok(/data-reveal(?:-stagger)?\b/.test(src), `${f}: nu folosește atributele sistemului comun`);
  }
});

test('WhatIsAI17: antet E1 cu linie sincronizată în același bloc, paragrafe în cascadă, citat cu linie-decor', () => {
  const src = read('WhatIsAI17.astro');
  assert.match(src, /<div class="mb-10">\s*<p class="eyebrow mb-6" data-reveal-eyebrow>/);
  assert.match(src, /<h2\s+id="what-is-title"[^>]*data-reveal-lines/);
  assert.equal((src.match(/<InfiniteLine\b[^>]*\bsync\b/g) ?? []).length, 1, 'exact o linie sincronizată (sub titlu)');
  assert.match(src, /<div data-reveal-stagger>[\s\S]*data-reveal-item[\s\S]*data-reveal-item[\s\S]*<\/div>/);
  assert.match(src, /<div data-reveal class="flex flex-col items-center">\s*<InfiniteLine width="240px"/);
});

test('MassStudio: galeria are data-reveal (nu data-reveal-media), rotatorul își păstrează marcajele', () => {
  const src = read('MassStudio.astro');
  assert.match(src, /<div class="grid grid-cols-2 gap-2" data-reveal>/);
  assert.ok(!src.includes('data-reveal-media'), 'galeria rotită nu primește data-reveal-media');
  for (const marker of ['data-dynamic-img', 'data-render-id', 'id="render-manifest"']) assert.ok(src.includes(marker), `rotator: lipsește ${marker}`);
});

test('Timeline1906: linia de progres are data-reveal-grow și niciun transform inline', () => {
  const src = read('Timeline1906.astro');
  const tag = /<div\s+id="timeline-progress"[\s\S]*?><\/div>/.exec(src)?.[0] ?? '';
  assert.ok(tag.includes('data-reveal-grow'), 'lipsește data-reveal-grow');
  assert.ok(!/style=/.test(tag), 'stil inline pe #timeline-progress');
  assert.ok(!/scaleX\(0\)/.test(src), 'scaleX(0) inline în componentă');
  assert.equal((src.match(/data-reveal(?![-\w])/g) ?? []).length, 2, 'două blocuri data-reveal (timeline + citat)');
});

test('data-reveal-grow: starea ascunsă doar sub html.js-motion + screen + no-preference; once: true; pauza finalizează', () => {
  const css = readRoot('src/styles/global.css');
  const lib = readRoot('src/lib/motion-system.ts');
  const block = css.match(/@media screen and \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}\n/);
  assert.ok(block, 'blocul screen + no-preference există');
  assert.match(block[1], /html\.js-motion \[data-reveal-grow\]:not\(\.is-revealed\) \{\s*transform: scaleX\(0\);/);
  const outside = css.replace(block[0], '').replace(/@media print \{[\s\S]*?\n\}\n/, '');
  assert.doesNotMatch(outside, /\[data-reveal-grow\][^{]*\{/, 'stare ascunsă în afara blocului păzit');
  assert.match(lib, /grow: \{ duration: 1\.8, ease: 'power2\.inOut', start: 'top 75%' \}/);
  const at = lib.indexOf('trigger: line.parentElement ?? line,');
  assert.ok(at > 0 && lib.slice(at, at + 200).includes('once: true'), 'once: true pe trigger-ul liniei');
  assert.match(lib, /if \(isPaused\(\)\) \{\s*line\.classList\.add\(REVEALED_CLASS\);\s*return;/);
  assert.match(lib, /clearProps: 'transform'/);
});

// ── Motion v1.1 (T1b): Spaces și JournalSection pe sistemul comun ──────────────────────────────────────────────────
test('Spaces și JournalSection: fără GSAP local și fără .reveal-s/.reveal-j; câte 3 blocuri data-reveal cu y 24', () => {
  for (const f of ['Spaces.astro', 'JournalSection.astro']) {
    const src = read(f);
    assert.ok(!/from 'gsap|gsap\.|ScrollTrigger/.test(src), `${f}: GSAP local`);
    assert.ok(!/\breveal-(?:s|j)\b/.test(src), `${f}: clasă sau selector .reveal-s/.reveal-j`);
    const tags = [...src.matchAll(/<(?:p|div)\b[^>]*\bdata-reveal(?![-\w])[^>]*>/g)].map((m) => m[0]);
    assert.equal(tags.length, 3, `${f}: trei blocuri data-reveal (intro, conținut, CTA)`);
    for (const tag of tags) assert.ok(tag.includes('data-reveal-y="24"'), `${f}: lipsește data-reveal-y="24" pe ${tag}`);
  }
});

test('Spaces și JournalSection: elementele cu opacity/display setat de rotator, taburi sau slideshow nu au data-reveal*', () => {
  const spaces = read('Spaces.astro');
  const journal = read('JournalSection.astro');
  const tagsWith = (src, re) => [...src.matchAll(re)].map((m) => m[0]);
  const owned = [
    ...tagsWith(spaces, /<div\s+id=\{`panel-[^>]*>/g),
    ...tagsWith(spaces, /<button\b[^>]*spaces-tab[^>]*>/g),
    ...tagsWith(spaces, /<Image\b[^>]*floor-slide[^>]*>/g),
    ...tagsWith(journal, /<Image\b[^>]*journal-slide[^>]*>/g),
    ...tagsWith(journal, /<span\b[^>]*journal-dot[^>]*>/g),
  ];
  assert.ok(owned.length >= 5, 'am găsit elementele păzite');
  for (const tag of owned) assert.ok(!tag.includes('data-reveal'), `mecanism dublu: ${tag}`);
});
