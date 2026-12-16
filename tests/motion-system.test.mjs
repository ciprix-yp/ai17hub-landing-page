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
  assert.match(LIB, /if \(prefersReducedMotion\(\) \|\| window\.matchMedia\('print'\)\.matches\) return;/);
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
  // Fără prefix cu cratimă: `(max-width: …)` din media query-uri nu e o proprietate animată.
  assert.doesNotMatch(LIB, /(?<![-\w])(top|left|width|height|margin)\s*:/);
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
  // Linia din hero (data-line-hero) e exclusă: se desenează din CSS pur, nu din starea ascunsă pusă de JS.
  assert.match(line, /@media screen and \(prefers-reduced-motion: no-preference\) \{\s*:global\(html\.js-motion\) \.infinite-line-wrapper:not\(\[data-line-hero\]\) \.infinite-line-svg:not\(\.revealed\) \.infinite-line-path \{\s*stroke-dashoffset: 100;/);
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

// ── Motion v1: E1 titluri pe rânduri + E2 linia infinită sincronizată ─────────────────────────────────────────────

/** Scoate din CSS blocurile `@media print { ... }` (acolade echilibrate), ca să se poată verifica restul. */
function withoutPrintBlocks(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const at = css.indexOf('@media print', i);
    if (at === -1) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, at);
    let depth = 0;
    let j = css.indexOf('{', at);
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) break;
    }
    i = j + 1;
  }
  return out;
}

test('MOTION: valorile din specificație (expo.out; titlu 120 %, 0,9 s, top 85 %; eyebrow 12 px, 0,6 s, cu 0,1 s înainte; linie +0,35 s, 1,1 s; hero 0,5 s, 1,1 s)', () => {
  const m = LIB.match(/export const MOTION = \{([\s\S]*?)\n\} as const;/);
  assert.ok(m, 'obiectul MOTION lipsește');
  const body = m[1].replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(body, /ease: 'expo\.out'/);
  assert.match(body, /lines: \{ yPercent: 120, duration: 0\.9, start: 'top 85%' \}/);
  assert.match(body, /eyebrow: \{ y: 12, duration: 0\.6, lead: 0\.1 \}/);
  assert.match(body, /line: \{ delay: 0\.35, duration: 1\.1 \}/);
  assert.match(body, /heroLine: \{ delay: 0\.5, duration: 1\.1 \}/);
});

test('SectionHeading: h2 cu data-reveal-lines, eyebrow animat separat, linia sincronizată; wrapperul nu mai are data-reveal', () => {
  const src = read('src/components/page/SectionHeading.astro');
  assert.match(src, /<h2 [^>]*\bdata-reveal-lines\b/);
  assert.match(src, /<p data-reveal-eyebrow /);
  assert.match(src, /<InfiniteLine [^>]*\bsync\b/);
  // un element, un singur mecanism: nimic din SectionHeading nu mai are data-reveal / data-reveal-item / data-reveal-y
  assert.doesNotMatch(src.replace(/data-reveal-(lines|eyebrow)/g, ''), /data-reveal/);
});

test('titlurile urcă dintr-o mască fără SplitText (semgrep pe dist): înveliș din două blocuri, un singur apel de declanșare', () => {
  assert.doesNotMatch(LIB, /SplitText/);
  assert.doesNotMatch(read('package.json'), /SplitText/);
  assert.match(LIB, /className = 'reveal-title-mask'/);
  assert.match(LIB, /className = 'reveal-title-inner'/);
  assert.match(LIB, /mask\.replaceWith\(/);
  assert.match(LIB, /ScrollTrigger\.create\(\{ trigger: title, start: MOTION\.lines\.start, once: true/);
});

test('titlurile: starea ascunsă vine doar din JS; masca din CSS nu ascunde nimic, iar eyebrow-ul nu e atins în afara @media print', () => {
  const css = withoutPrintBlocks(CSS);
  assert.doesNotMatch(css, /reveal-line/);
  const mask = css.match(/\.reveal-title-mask \{([^}]*)\}/);
  assert.ok(mask, 'regula măștii lipsește');
  assert.doesNotMatch(mask[1], /opacity|transform|visibility|display:\s*none/);
  assert.match(mask[1], /overflow: clip/);
  assert.doesNotMatch(css, /data-reveal-lines/);
  assert.doesNotMatch(css, /data-reveal-eyebrow/);
  // nici în stilul componentelor (InfiniteLine, SectionHeading)
  for (const f of ['src/components/InfiniteLine.astro', 'src/components/page/SectionHeading.astro']) {
    const style = read(f).match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
    assert.doesNotMatch(style, /reveal-line|data-reveal-lines/, f);
  }
  // singurul loc cu stil pe rânduri e @media print, care anulează stilul inline (mască, transformare, eyebrow, linie)
  const print = CSS.match(/@media print \{([\s\S]*?)\n\}\n?$/);
  assert.ok(print, 'blocul @media print lipsește');
  assert.match(print[1], /\.reveal-title-inner \{\s*transform: none !important;/);
  assert.match(print[1], /\.reveal-title-mask \{\s*overflow: visible !important;/);
  assert.match(print[1], /\.eyebrow \{\s*opacity: 1 !important;/);
  assert.match(print[1], /\.infinite-line-path \{\s*stroke-dashoffset: 0 !important;/);
});

test('initMotion iese la reduced-motion ÎNAINTE de orice atingere a DOM-ului (înveliș de titlu inclus)', () => {
  const body = LIB.slice(LIB.indexOf('export function initMotion'));
  const guard = body.indexOf("if (prefersReducedMotion() || window.matchMedia('print').matches) return;");
  assert.ok(guard > -1, 'garda lipsește');
  assert.ok(guard < body.indexOf('querySelectorAll'), 'garda vine după prima interogare DOM');
  assert.ok(guard < body.indexOf('titles.forEach'), 'garda vine după învelirea titlurilor');
  assert.ok(guard < body.indexOf('classList.add(MOTION_CLASS)'));
});

test('pauza: coregrafiile de titlu în curs intră în `running` (progress(1) la pauză); cele viitoare apar instant', () => {
  assert.match(LIB, /running\.add\(tl\)/);
  assert.match(LIB, /running\.delete\(tl\)/);
  assert.match(LIB, /if \(paused\) Array\.from\(running\)\.forEach\(\(tween\) => tween\.progress\(1\)\)/);
  // declanșare sub pauză: finish() direct, fără timeline
  assert.match(LIB, /if \(isPaused\(\)\) \{\s*finish\(\);\s*return;\s*\}/);
  // la final titlul revine la text simplu (fără mască rămasă)
  assert.match(LIB, /state = 'done';\s*keepFocus\(title, \(\) => mask\.replaceWith\(/);
});

test('hero-ul nu primește data-reveal*: H1, imaginea și linia intră prin page-enter / CSS', () => {
  const hero = read('src/components/page/PageHero.astro');
  assert.doesNotMatch(hero, /data-reveal/);
  assert.match(hero, /<h1 class="page-enter hero-enter /);
  assert.match(hero, /<InfiniteLine [^>]*class="page-enter hero-enter [^"]*" hero \/>/);
  assert.match(hero, /<div class="lg:col-span-6 page-enter hero-enter enter-body">\s*<MediaFigure/);
  // imaginea din hero e eager (LCP): nu se ascunde și nu se animă din JS
  assert.match(hero, /<MediaFigure [^>]*\beager\b/);
});

test('linii hero (CSS): toate liniile de sub H1 au `hero`, niciuna `sync`; animația e 1,1 s, delay 0,5 s, curba de brand', () => {
  const files = [
    'src/components/page/PageHero.astro',
    'src/components/EventsPage.astro',
    'src/components/NotFoundPage.astro',
    'src/components/LegalDoc.astro',
    'src/pages/legal/confidentialitate.astro',
    'src/pages/legal/cookies.astro',
    'src/pages/legal/termeni.astro',
  ];
  for (const f of files) {
    const m = read(f).match(/<InfiniteLine [^>]*page-enter[^>]*\/>/);
    assert.ok(m, `${f}: linia de sub H1`);
    assert.match(m[0], /\bhero\b \/>$/, f);
    assert.doesNotMatch(m[0], /\bsync\b/, f);
  }
  const line = read('src/components/InfiniteLine.astro');
  assert.match(line, /\.infinite-line-wrapper\[data-line-hero\] \.infinite-line-path \{\s*animation: lineDraw 1\.1s cubic-bezier\(0\.16, 1, 0\.3, 1\) 0\.5s backwards;/);
  assert.match(line, /@keyframes lineDraw \{\s*from \{\s*stroke-dashoffset: 100;\s*\}\s*to \{\s*stroke-dashoffset: 0;/);
  // fără JS / print / reduced-motion / pauză: linia e desenată (fără animație)
  assert.match(line, /:global\(html\.motion-paused\) \.infinite-line-wrapper\[data-line-hero\] \.infinite-line-path \{\s*animation: none;/);
  assert.match(line, /@media \(prefers-reduced-motion: reduce\) \{[^@]*animation: none;/);
  assert.match(line, /@media print \{\s*\.infinite-line-wrapper\[data-line-hero\] \.infinite-line-path \{\s*animation: none;/);
  // IntersectionObserver ignoră liniile hero și sync
  assert.match(line, /querySelectorAll\('\.infinite-line-wrapper:not\(\[data-line-hero\]\):not\(\[data-line-sync\]\)'\)/);
});
