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

test('fiecare element primește is-revealed la terminarea tween-ului lui (fără gol de lot); ce e deja în viewport rămâne vizibil', () => {
  // un tween per element, nu un tween cu stagger al cărui onComplete vine după clearProps-ul copiilor
  assert.match(LIB, /delay: i \* stagger/);
  assert.match(LIB, /onComplete: \(\) => \{\s*running\.delete\(tween\);\s*el\.classList\.add\(REVEALED_CLASS\);/);
  assert.doesNotMatch(LIB, /\n\s*stagger,\n/);
  // marcarea celor din viewport se face ÎNAINTE de js-motion
  assert.ok(LIB.indexOf('pendingSingles = singles.filter') < LIB.indexOf('classList.add(MOTION_CLASS)'));
  assert.match(LIB, /alreadyReached/);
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
  // „screen and”: la tipărire (Salvează ca PDF) nimic nu rămâne ascuns
  const m = CSS.match(/@media screen and \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}\n/);
  assert.ok(m, 'blocul screen + no-preference lipsește');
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
  assert.match(CSS, /prefers-reduced-motion: reduce\) \{\s*\.card-surface \{\s*transition: none;\s*\}\s*\.card-lift:hover,\s*\.card-hover:hover \{\s*transform: none;/);
});

test('.card-hover: variantă neutră (fără verde, fără scale) pentru carduri neclicabile', () => {
  const m = CSS.match(/\.card-hover:hover \{([\s\S]*?)\n    \}/);
  assert.ok(m, '.card-hover:hover lipsește');
  assert.match(m[1], /transform: translateY\(-4px\);/);
  assert.doesNotMatch(m[1], /scale|0, 230, 118/);
  assert.match(m[1], /border-color: rgba\(255, 255, 255, 0\.16\)/);
  // hit-area sub card, ca ridicarea să nu producă săltare la marginea de jos
  assert.match(CSS, /\.card-lift::after,\s*\.card-hover::after \{[^}]*top: 100%;/);
});

test('BaseLayout: un singur script de mișcare, fără JS inline nou, MotionToggle implicit activ', () => {
  assert.match(LAYOUT, /import \{ initMotion \} from '\.\.\/lib\/motion-system'/);
  // MotionToggle e pe toate paginile (fără prop-ul `motion`); `whatsapp` doar îl ridică deasupra butonului WhatsApp pe telefon
  assert.doesNotMatch(LAYOUT, /\bmotion\??: boolean|motion = (true|false),/);
  assert.match(LAYOUT, /<MotionToggle lang=\{lang\} aboveWhatsapp=\{whatsapp\} \/>/);
  assert.match(read('src/components/MotionToggle.astro'), /\.motion-toggle\[data-lowered\] \{\s*bottom: 1\.5rem;/);
  assert.match(read('src/components/HomePage.astro'), /<BaseLayout whatsapp /);
  assert.equal(LAYOUT.match(/^ *<script>$/gm).length, 3, 'Lenis, mișcare, rotator: toate pachetate, fără is:inline');
  assert.doesNotMatch(LAYOUT, /is:inline/);
});

test('pauza globală: aparițiile în curs se finalizează, cele viitoare apar instant', () => {
  assert.match(LIB, /onMotionPause/);
  assert.match(LIB, /isPaused\(\)/);
  assert.match(LIB, /progress\(1\)/);
});

// Toate tipurile de pagină: au mișcare (data-reveal*, intrare de text sau carduri), butonul de pauză (motion implicit),
// fără style= inline nou și fără transition-all.
const PAGES = {
  home: ['src/components/HomePage.astro', 'src/components/FourVerticals.astro', 'src/components/AwardsSection.astro'],
  evenimente: ['src/components/EventsPage.astro', 'src/components/ArchiveCard.astro'],
  'legal RO': readdirSync(new URL('../src/pages/legal', import.meta.url)).map((f) => `src/pages/legal/${f}`),
  'legal EN': ['src/components/LegalDoc.astro'],
  404: ['src/components/NotFoundPage.astro'],
};

test('paginile nu opresc butonul de pauză: niciun motion={false} și HomePage fără prop-ul motion', () => {
  for (const files of Object.values(PAGES)) for (const f of files) assert.doesNotMatch(read(f), /motion=\{false\}/, f);
  assert.doesNotMatch(read('src/components/HomePage.astro'), /<BaseLayout motion/);
});

test('pe fiecare tip de pagină există mișcare comună (data-reveal*, page-enter sau card-lift) și fără transition-all', () => {
  for (const [name, files] of Object.entries(PAGES)) {
    const src = files.map(read).join('\n');
    assert.match(src, /data-reveal|page-enter|card-lift/, name);
    assert.doesNotMatch(src, /transition-all|transition: *all/, name);
  }
  for (const name of ['evenimente', 'legal RO', 'legal EN']) {
    assert.match(PAGES[name].map(read).join('\n'), /data-reveal/, name);
    assert.match(PAGES[name].map(read).join('\n'), /<InfiniteLine/, name);
  }
});

test('textul de intrare (page-enter) are mereu și hero-enter, exclus din regula de pauză', () => {
  for (const files of Object.values(PAGES)) {
    for (const f of files) {
      for (const m of read(f).matchAll(/class="[^"]*\bpage-enter\b[^"]*"/g)) assert.match(m[0], /\bhero-enter\b/, `${f}: ${m[0]}`);
    }
  }
  assert.match(CSS, /\.page-enter \{\s*animation: pageEnter [^;]*cubic-bezier\(0\.215, 0\.61, 0\.355, 1\)[^;]*backwards;/);
  assert.match(CSS, /prefers-reduced-motion: reduce\), print \{\s*\.page-enter \{\s*animation: none;\s*opacity: 1;/);
});

test('hover pe carduri: .card-lift la cardul cu link intern (articol Jurnal, galerie), .card-hover neutru la cel fără; listele cu data-reveal-stagger', () => {
  assert.match(read('src/components/ArchiveCard.astro'), /class:list=\{\['card-surface bg-charcoal[^\]]*data\.article \? 'card-lift' : 'card-hover'/);
  assert.match(read('src/components/AwardsSection.astro'), /item\.article \? 'card-lift' : 'card-hover'/);
  assert.match(read('src/components/JournalCard.astro'), /<article class=\{`card-surface card-lift /);
  assert.match(read('src/components/JournalArticlePage.astro'), /<figure\s+class="card-surface card-lift /);
  assert.doesNotMatch(read('src/components/JournalCard.astro') + read('src/components/JournalArticlePage.astro'), /card-hover/);
  assert.match(read('src/components/AwardsSection.astro'), /data-reveal-stagger/);
  assert.equal(read('src/components/EventsPage.astro').match(/data-reveal-stagger/g).length, 2);
});

test('paragrafele legale nu se animă individual: data-reveal doar pe secțiuni și pe blocul final', () => {
  for (const f of [...PAGES['legal RO'], ...PAGES['legal EN']]) {
    for (const m of read(f).matchAll(/<[a-z0-9]+ [^>]*data-reveal[^>]*>/g)) assert.match(m[0], /^<(section|div) /, `${f}: ${m[0]}`);
  }
});

test('alreadyReached: tot ce e în viewport (inclusiv banda 88-100%) rămâne vizibil; 88% doar pentru start', () => {
  assert.match(LIB, /function alreadyReached\(el: HTMLElement\): boolean \{\s*return el\.getBoundingClientRect\(\)\.top < window\.innerHeight;/);
  assert.doesNotMatch(LIB, /innerHeight \* REVEAL\.startRatio/);
});

test('page-enter: estompare + alunecare, fără întârziere, aceeași mișcare pentru toate elementele; linia de sub H1 intră odată cu titlul', () => {
  const kf = CSS.match(/@keyframes pageEnter \{([\s\S]*?)\n  \}/)[1];
  assert.match(kf, /from \{ opacity: 0; transform: translateY\(var\(--enter-y, 16px\)\); \}/);
  assert.doesNotMatch(kf, /\bto\b/);
  const rules = CSS.match(/\.page-enter \{[^}]*\}|\.enter-[a-z]+ \{[^}]*\}/g).join('\n');
  assert.doesNotMatch(rules, /delay/);
  assert.match(rules, /animation: pageEnter var\(--enter-dur, 0\.6s\) cubic-bezier\(0\.215, 0\.61, 0\.355, 1\) backwards/);
  // Fără override pe variante: eyebrow-ul și CTA-ul folosesc 16 px / 0,6 s; enter-* sunt etichete fără stil.
  assert.doesNotMatch(CSS, /\.enter-[a-z]+ \{/);
  assert.doesNotMatch(CSS, /--enter-y: 12px/);
  assert.match(CSS, /prefers-reduced-motion: reduce\), print \{\s*\.page-enter \{\s*animation: none;\s*opacity: 1;/);
  for (const f of ['src/components/EventsPage.astro', 'src/components/NotFoundPage.astro', 'src/components/LegalDoc.astro', ...PAGES['legal RO']]) {
    assert.match(read(f), /<InfiniteLine width="200px" class="page-enter hero-enter enter-title /, `${f}: linia de sub H1`);
  }
});

test('InfiniteLine: linia dintr-un [data-reveal] încă ascuns așteaptă apariția containerului', () => {
  const line = read('src/components/InfiniteLine.astro');
  assert.match(line, /closest\('\[data-reveal\]:not\(\.is-revealed\)'\)/);
  assert.match(line, /classList\.contains\('js-motion'\)/);
  assert.match(line, /new MutationObserver/);
});

test('InfiniteLine: starea ascunsă doar sub html.js-motion; fără atribut stroke-dashoffset pe path', () => {
  const line = read('src/components/InfiniteLine.astro');
  assert.doesNotMatch(line, /stroke-dashoffset="/);
  assert.match(line, /@media screen and \(prefers-reduced-motion: no-preference\) \{\s*:global\(html\.js-motion\) \.infinite-line-svg:not\(\.revealed\) \.infinite-line-path \{\s*stroke-dashoffset: 100;/);
  assert.match(line, /:global\(html\.motion-paused\) \.infinite-line-path \{\s*transition: none;/);
  assert.match(LIB, /\.infinite-line-wrapper/);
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
