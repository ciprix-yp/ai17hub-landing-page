import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import gsap from 'gsap';

const HERO = readFileSync(new URL('../src/components/HeroSlideshow.astro', import.meta.url), 'utf8');
const GATE = readFileSync(new URL('../src/lib/hero-slideshow.js', import.meta.url), 'utf8');
const LAYOUT =readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');

test('hero: Ken Burns dureaza exact un pas (STEP), cu resetul scale la sfarsitul pasului', () => {
  assert.match(HERO, /fromTo\(prev, \{ scale: 1 \}, \{ scale: 1\.08, duration: STEP, ease: 'none', immediateRender: false \}, t0\)/);
  assert.match(HERO, /slideshow\.set\(prev, \{ scale: 1 \}, t0 \+ STEP\)/);
});

test('hero: aceeasi structura de timeline, cu GSAP real, nu face salt de scale la reluarea ciclului si pastreaza opacitatile', () => {
  const n = 13;
  const STEP = 4.9;
  const slides = Array.from({ length: n }, (_, i) => ({ o: i ? 0 : 1, scale: 1 }));
  gsap.ticker.lagSmoothing(0);
  const tl = gsap.timeline({ repeat: -1, paused: true });
  slides.forEach((prev, i) => {
    const next = slides[(i + 1) % n];
    const t0 = i * STEP;
    tl.fromTo(prev, { scale: 1 }, { scale: 1.08, duration: STEP, ease: 'none', immediateRender: false }, t0);
    tl.to(next, { o: 1, duration: 1.4, ease: 'power2.inOut' }, t0 + 3.5);
    tl.to(prev, { o: 0, duration: 1.4, ease: 'power2.inOut' }, t0 + 3.5);
    tl.set(prev, { scale: 1 }, t0 + STEP);
  });
  let worst = 0;
  let before = null;
  for (let t = 0; t < n * STEP * 3; t += 1 / 60) {
    tl.totalTime(t);
    const snap = slides.map((s) => ({ ...s }));
    if (before) {
      snap.forEach((s, k) => {
        if (Math.max(s.o, before[k].o) > 0.02) worst = Math.max(worst, Math.abs(s.scale - before[k].scale));
      });
    }
    before = snap;
  }
  assert.ok(worst < 0.005, `salt de scale ${worst}`);
  tl.totalTime(n * STEP * 2 + 0.01);
  assert.deepEqual(slides.map((s) => Math.round(s.o * 100) / 100), [1, ...Array(n - 1).fill(0)], 'opacitatile dupa 2 cicluri');
  tl.kill();
});

test('hero: crossfade-ul asteapta imaginea urmatoare neincarcata (prin modulul testat); sizes tine cont de ecranele portret', () => {
  assert.match(HERO, /const SIZES = 'max\(100vw, 140svh\)'/);
  // Primul slide (patrat, LCP) are sizes separat, limitat pe mobil; ceilalti folosesc SIZES, transmis prin JSON.
  assert.match(HERO, /const FIRST_SIZES = '\(max-width: 640px\) 100vw, max\(100vw, 100svh\)'/);
  assert.match(HERO, /sizes=\{FIRST_SIZES\}/);
  assert.match(HERO, /sizes: SIZES, width/);
  assert.match(HERO, /img\.sizes = d\.sizes/);
  // Asteptarea, eroarea si reluarea sunt in modul (testele de comportament: hero-slideshow.test.mjs).
  assert.match(HERO, /createSlideGate\(\{ slides, timeline: slideshow, isPaused, load \}\)/);
  assert.match(HERO, /slideshow\.call\(\(\) => gate\.checkpoint\(i\), \[\], t0 \+ 3\.4\)/);
  assert.match(HERO, /gate\.start\(\)/);
  assert.match(HERO, /gate\.setPaused\(paused\)/);
  assert.match(GATE, /isReady\(next\)/);
  assert.match(GATE, /timeline\.pause\(\)/);
  assert.match(GATE, /img\.addEventListener\('error'/);
});

test('rotator global: flag busy la reluare si id-ul rezervat imediat', () => {
  assert.match(LAYOUT, /if \(!busy\) schedule\(800\)/);
  const idx = LAYOUT.indexOf('const next = getNextRender();');
  assert.ok(idx > 0);
  assert.match(LAYOUT.slice(idx, idx + 260), /slotCurrentRender\.set\(img, next\.id\)/);
});

// ── Intrarea textului hero: animație CSS, vizibilă fără JS (LCP) ─────────────────────────────────────────────
const CSS = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');
const HERO_HTML = HERO.slice(0, HERO.indexOf('<style>'));
const HERO_STYLE = HERO.slice(HERO.indexOf('<style>'), HERO.indexOf('</style>'));
const HERO_SCRIPT = HERO.slice(HERO.indexOf('</style>')); // după <style> urmează doar scriptul

test('hero: textul nu e ascuns inline (opacity/transform) si nu asteapta JS', () => {
  for (const cls of ['hero-eyebrow', 'hero-line', 'hero-sub', 'hero-ctas', 'hero-scroll-hint']) {
    const tags = HERO_HTML.match(new RegExp(`<[a-z0-9]+[^>]*class="[^"]*\\b${cls}\\b[^>]*>`, 'g')) ?? [];
    assert.ok(tags.length > 0, `lipseste ${cls}`);
    for (const tag of tags) {
      assert.match(tag, /\bhero-enter\b/, `${cls} fara hero-enter`);
      assert.doesNotMatch(tag, /opacity\s*:\s*0\b/, `${cls} cu opacity:0 inline`);
      assert.doesNotMatch(tag, /transform\s*:\s*translate/, `${cls} cu transform inline`);
    }
  }
  // Timeline-ul GSAP de intrare a dispărut din script; slideshow-ul rămâne.
  assert.doesNotMatch(HERO_SCRIPT, /'\.hero-(eyebrow|line|sub|ctas|scroll-hint)'/);
  assert.match(HERO_SCRIPT, /createSlideGate/);
});

test('hero: animatia CSS de intrare exista, ramane vizibila la final si trateaza prefers-reduced-motion', () => {
  assert.match(HERO_STYLE, /@keyframes heroEnter/);
  assert.match(HERO_STYLE, /\.hero-enter \{[^}]*animation: heroEnter[^}]*\bboth\b/s);
  assert.match(HERO_STYLE, /to \{ opacity: 1; transform: translateY\(0\); \}/);
  const rm = HERO_STYLE.slice(HERO_STYLE.indexOf('@media (prefers-reduced-motion: reduce)'));
  for (const cls of ['.hero-line', '.hero-eyebrow', '.hero-sub', '.hero-ctas', '.hero-scroll-hint']) assert.ok(rm.includes(cls), cls);
  assert.match(rm, /animation: none !important;\s*opacity: 1 !important;\s*transform: none !important;/);
});

test('pauza globala nu ingheata animatia de intrare, dar scrollPulse ramane pe pauza', () => {
  const rule = CSS.match(/html\.motion-paused[^{]*\{[^}]*animation-play-state: paused !important;[^}]*\}/s)?.[0] ?? '';
  const selectors = rule.slice(0, rule.indexOf('{')).split(',').map((x) => x.trim());
  assert.equal(selectors.length, 3);
  for (const sel of selectors) assert.match(sel, /\*:not\(\.hero-enter\)/, sel);
  // Evaluare reala a selectorilor: .hero-enter exclus, restul (inclusiv copilul cu scrollPulse) nu.
  const excluded = (cls) => cls.split(' ').includes('hero-enter');
  assert.equal(excluded('hero-sub hero-enter'), true);
  assert.equal(excluded('w-px h-10 bg-accent origin-top'), false);
  // scrollPulse e pe un copil al hint-ului, fara .hero-enter
  assert.match(HERO_HTML, /<div class="w-px h-10 bg-accent origin-top" style="animation: scrollPulse/);
});

// ── Randări cu „COMPANY NAME” în imagine: fișierele rămân în repo, dar nu se afișează nicăieri ─────────────────
test('randările cu „COMPANY NAME” (render-09, render-15, supanta-05, supanta-10) nu apar în hero, Spații, MassStudio', () => {
  const read = (f) => readFileSync(new URL(`../src/components/${f}`, import.meta.url), 'utf8');
  const order = HERO.match(/const order = \[([^\]]*)\]/s)[1];
  assert.equal((order.match(/'render-\d\d'/g) ?? []).length, 13);
  assert.match(order, /'render-03'[^']*'render-02'/s, 'fațada (render-02) e al doilea slide, după render-03');
  for (const id of ['render-09', 'render-15']) assert.ok(!order.includes(id), `${id} în hero`);
  const gallery = read('MassStudio.astro');
  assert.doesNotMatch(gallery, /id: 'render-(09|15)'/);
  assert.match(gallery, /HIDDEN_RENDERS = new Set\(\['render-09', 'render-15'\]\)/);
  const spaces = read('Spaces.astro');
  assert.match(spaces, /\['01', '02', '03', '04', '06', '07', '08', '09'\]\.map\(\(n\) => `supanta-\$\{n\}`\)/);
});

test('renders.ts exclude din build cele 4 imagini cu „COMPANY NAME” (nici originalul brut nu mai ajunge în dist)', () => {
  const src = readFileSync(new URL('../src/lib/renders.ts', import.meta.url), 'utf8');
  for (const f of ['render-09', 'render-15', 'supanta-05', 'supanta-10']) assert.ok(src.includes(`'!../assets/renders/${f}.jpg'`), f);
});

// ── Hero pe telefon: fără suprapuneri (eyebrow în flux, hint doar de la lg, pauza deasupra WhatsApp) ────────────
test('hero pe telefon: eyebrow în flux deasupra H1, hint de scroll doar de la lg, spatiu pentru pauza/WhatsApp', () => {
  assert.doesNotMatch(HERO_HTML, /top: 88px/, 'eyebrow-ul nu mai e absolut');
  assert.doesNotMatch(HERO_HTML, /height: 2\.5rem/, 'fara spacer pentru eyebrow');
  assert.ok(HERO_HTML.indexOf('hero-eyebrow') < HERO_HTML.indexOf('<h1'), 'eyebrow inainte de H1');
  assert.match(HERO_HTML, /<p class="eyebrow hero-eyebrow hero-enter mb-3 md:mb-5" aria-hidden="true">/);
  assert.match(HERO_HTML, /hero-scroll-hint hero-enter absolute[^"]*\bhidden lg:flex\b/);
  assert.match(HERO_HTML, /hero-line hero-enter font-editorial text-sand mb-4 md:mb-8/);
  assert.match(HERO_HTML, /hero-sub hero-enter font-sans text-sand mb-6 md:mb-10/);
  assert.match(HERO_HTML, /hero-ctas hero-enter flex flex-wrap gap-3 md:gap-4/);
  assert.match(HERO_STYLE, /#hero \{ min-height: max\(100svh, 680px\); \}/);
  assert.match(HERO_STYLE, /\.hero-content \{[^}]*padding-top: 90px; padding-bottom: 88px;/);
  // Antetul are două rânduri sub 640 px (linkul „Evenimente” pe rând propriu): conținutul hero-ului coboară sub el.
  assert.match(HERO_STYLE, /@media \(max-width: 639\.98px\) \{\s*\.hero-content \{ padding-top: calc\(var\(--nav-h\) \+ 20px\); \}/);
  assert.match(HERO_STYLE, /@media \(min-width: 768px\) \{[^}]*#hero \{ height: 100svh; min-height: 600px; \}/s);
  const toggle = readFileSync(new URL('../src/components/MotionToggle.astro', import.meta.url), 'utf8');
  assert.match(toggle, /fixed right-\[30px\] sm:right-auto sm:left-6/);
  assert.match(toggle, /bottom: 92px;/);
  assert.match(toggle, /@media \(min-width: 640px\) \{\s*\.motion-toggle \{ bottom: 1\.5rem; \}/);
  assert.doesNotMatch(toggle, /style="bottom/);
});

test('voalul hero e clasa .hero-overlay din global.css (fara background inline); sub 768 px e aproape uniform', () => {
  assert.match(HERO_HTML, /class="hero-overlay absolute inset-0 pointer-events-none"\s+style="z-index: 1;"/);
  assert.match(CSS, /\.hero-overlay \{\s*background: linear-gradient\(to right, rgba\(28, 28, 28, 0\.85\), rgba\(28, 28, 28, 0\.78\) 55%, rgba\(28, 28, 28, 0\.68\)\);/);
  assert.match(CSS, /@media \(min-width: 768px\) \{\s*\.hero-overlay \{\s*background: linear-gradient\(to right, rgba\(28, 28, 28, 0\.88\) 0%, rgba\(28, 28, 28, 0\.66\) 50%, rgba\(28, 28, 28, 0\.1\) 100%\);/);
});

test('înălțimea antetului: o singură variabilă (--nav-h), folosită de hero și de scroll-margin al erorii din formular', () => {
  // Valorile sunt cele măsurate în browser: 114 px sub 640 px (două rânduri), 86 px de la 640 px (un rând), cu linia și bordura de 1 px (tests/nav-height-browser.mjs).
  assert.match(CSS, /:root \{\s*--nav-h: 114px;\s*\}\s*@media \(min-width: 640px\) \{\s*:root \{\s*--nav-h: 86px;/);
  const form = readFileSync(new URL('../src/components/CaptureForm.astro', import.meta.url), 'utf8');
  assert.match(form, /id="form-error"[^>]*scroll-margin-top: calc\(var\(--nav-h\) \+ 12px\);/);
  assert.doesNotMatch(form, /scroll-margin-top: \d+px/, 'fără valori fixe calibrate pe un antet vechi');
  for (const file of ['HeroSlideshow', 'CaptureForm', 'EventsPage', 'AwardsSection', 'Spaces', 'Timeline1906']) {
    const src = readFileSync(new URL(`../src/components/${file}.astro`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /scroll-mt-\d|scroll-margin-top: \d+px/, `${file}: scroll-margin fix`);
  }
});
