// Sistemul comun de mișcare al site-ului: apariții la scroll bazate pe atribute HTML.
// Încărcat dintr-un singur <script> în BaseLayout (pachet 'self', fără JS inline, compatibil cu CSP).
//
// Atribute:
//   data-reveal                 un element care apare când intră în viewport.
//   data-reveal-stagger[="s"]   un container; copiii cu [data-reveal-item] (sau, dacă nu există, copiii direcți) apar cu
//                               decalaj între ei (implicit REVEAL.stagger, sau "s" secunde). Elementele care intră în
//                               viewport împreună (un rând de carduri) apar împreună, decalat.
//   data-reveal-preset="rows|facts"  pe containerul stagger: y, durată și decalaj din MOTION.rows / MOTION.facts.
//   data-reveal-media           cadrul unei imagini non-eager (MediaFigure): dezvăluire prin clip-path + scale; legenda
//                               ([data-reveal-caption], frate al cadrului) apare după ea. data-reveal-hairline: linie
//                               fină care crește scaleX 0 -> 1 odată cu secțiunea părinte.
//   data-reveal-y="px"        distanța de urcare, pe element sau pe containerul stagger (implicit REVEAL.y).
//   data-reveal-lines           un titlu (h2/h3) care urcă pe rânduri dintr-o mască (GSAP SplitText, încărcat doar pe
//                               paginile care au atributul). În același bloc (părintele titlului): [data-reveal-eyebrow]
//                               (estompare + y) și o InfiniteLine `sync`, care se desenează ca parte din coregrafie.
//                               Un element are un singur mecanism: titlul cu data-reveal-lines nu are și data-reveal.
//                               Hero-ul (H1, imaginea) nu primește niciun data-reveal*: intră prin `page-enter` (CSS).
//
// Standardul pentru pagini noi este REVEAL (y 28, 0,65 s, power3.out, start „top 88%”, stagger 0,08 s). FourVerticals îl
// folosește cu y 36; celelalte secțiuni ale paginii principale (Spaces, Timeline1906, WhatIsAI17, JournalSection,
// MassStudio) își păstrează propriile valori, scrise local.
// Starea ascunsă (opacity: 0) se aplică în CSS DOAR sub html.js-motion, pusă de acest script după ce GSAP s-a încărcat,
// doar pe ecran și fără prefers-reduced-motion: fără JS, la tipărire, cu reduced-motion sau dacă scriptul nu rulează,
// tot conținutul e vizibil. Elementele deja în viewport la inițializare (sau deasupra lui) rămân vizibile, fără
// animație, ca să nu dispară și să reapară. Fiecare element primește `is-revealed` în același moment în care îi sunt
// curățate transform/opacity inline (clearProps), ca :hover din CSS (.card-lift) să poată muta elementul.
// Pauza globală (MotionToggle) finalizează aparițiile în curs și pe cele viitoare.

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { isPaused, onMotionPause } from './motion-pause.js';

/** Valorile standard ale aparițiilor pe paginile noi. */
export const REVEAL = {
  y: 28,
  duration: 0.65,
  ease: 'power3.out',
  start: 'top 88%',
  stagger: 0.08,
} as const;

/**
 * Mișcarea „de brand” (titluri pe rânduri + linia infinită). Easing-ul `expo.out` e echivalentul GSAP al curbei
 * cubic-bezier(0.16, 1, 0.3, 1) a site-ului. Linia din hero se desenează din CSS (InfiniteLine.astro: 1,1 s, delay 0,5 s):
 * valorile din `heroLine` trebuie să rămână identice cu cele din CSS (păzite de tests/motion-system.test.mjs).
 */
export const MOTION = {
  ease: 'expo.out',
  /** E1: titlul urcă pe rânduri, dintr-o mască (`data-reveal-lines`). */
  lines: { yPercent: 105, duration: 0.9, stagger: 0.1, start: 'top 85%' },
  /** Eyebrow-ul de deasupra titlului: pornește cu `lead` secunde înaintea primului rând. */
  eyebrow: { y: 12, duration: 0.6, lead: 0.1 },
  /** E2: linia de sub titlu pornește la `delay` secunde după primul rând. */
  line: { delay: 0.35, duration: 1.1 },
  /** E2: linia din hero (CSS pur, fără JS). Doar documentare: CSS-ul e sursa de adevăr, valoarea e păzită de test. */
  heroLine: { delay: 0.5, duration: 1.1 },
  /**
   * E3: imaginile din conținut (`data-reveal-media`, doar cele non-eager). Cadrul se dezvăluie de sus în jos
   * (clip-path inset(0 0 100% 0) -> inset(0)), sensul în care se citește pagina; imaginea din cadru se așază din
   * scale 1,14 la 1; legenda apare cu `captionDelay` secunde după pornire.
   */
  media: { duration: 1.1, scale: 1.14, scaleDuration: 1.6, captionDelay: 0.3, captionY: 8, captionDuration: 0.5, start: 'top 88%' },
  /** E4: rânduri de tabel și de liste (`data-reveal-preset="rows"`). */
  rows: { y: 16, duration: 0.55, stagger: 0.06 },
  /** E5: banda de cifre (`data-reveal-preset="facts"`) și hairline-ul ei (`data-reveal-hairline`). */
  facts: { y: 28, duration: 0.8, stagger: 0.12, hairlineDuration: 1.0 },
  /**
   * E6: parallax discret pe imaginea din hero (`data-parallax` pe cadru). Imaginea are scale static (și în CSS, aceeași
   * valoare) cu originea jos, deci deplasarea în jos cu `yPercent` până la 8 (10% e marja de sus) nu lasă goluri.
   * Sub `smallBelow` px amplitudinea e la jumătate: pe ecran îngust cadrul e lat cât ecranul, iar un deplasament
   * întreg ar părea agitat la derularea cu degetul.
   */
  parallax: { scale: 1.1, yPercent: 8, yPercentSmall: 4, smallBelow: 640, scrub: 0.6, start: 'top top', end: 'bottom top' },
  /** E7: bara de ancore (`data-anchor-bar`): indicatorul alunecă `duration` secunde; secțiunea e activă după ce urcă peste `line`. */
  anchors: { duration: 0.45, line: 'top 30%' },
} as const;

/** Presetările cu nume ale containerelor stagger (`data-reveal-preset`). */
const PRESETS: Record<string, { y: number; duration: number; stagger: number }> = {
  rows: MOTION.rows,
  facts: MOTION.facts,
};

function presetOf(el: HTMLElement): { y: number; duration: number; stagger: number } | undefined {
  const name = el.closest<HTMLElement>('[data-reveal-preset]')?.dataset.revealPreset;
  return name === undefined ? undefined : PRESETS[name];
}

export const MOTION_CLASS = 'js-motion';
export const REVEALED_CLASS = 'is-revealed';
/** Clasa pusă de InfiniteLine.astro pe SVG când linia e desenată. */
const LINE_DRAWN_CLASS = 'revealed';

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function offsetFor(el: HTMLElement): number {
  const raw = el.dataset.revealY ?? el.closest<HTMLElement>('[data-reveal-stagger]')?.dataset.revealY;
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) ? parsed : (presetOf(el)?.y ?? REVEAL.y);
}

/**
 * Elementul e vizibil acum (oriunde în viewport, inclusiv banda 88-100% de jos) sau deasupra lui (ancoră, scroll
 * restaurat): se vede deja la prima desenare, deci nu are voie să fie ascuns. Declanșarea la scroll folosește `REVEAL.start` (top 88%).
 */
function alreadyReached(el: HTMLElement): boolean {
  return el.getBoundingClientRect().top < window.innerHeight;
}

export function initMotion(): void {
  // Starea barei de ancore (secțiunea activă) e informație, nu decor: se actualizează și la reduced-motion și cu pauză.
  initAnchorBar();
  // La reduced-motion și când pagina e încărcată direct pentru tipărire nu se atinge nimic: nicio clasă, niciun split.
  if (prefersReducedMotion() || window.matchMedia('print').matches) return;

  const singles = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
  const groups = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal-stagger]')).map((group) => {
    const explicit = Array.from(group.querySelectorAll<HTMLElement>('[data-reveal-item]'));
    const items = explicit.length > 0 ? explicit : Array.from(group.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
    items.forEach((item) => {
      item.dataset.revealItem = '';
    });
    const parsed = Number(group.dataset.revealStagger);
    const stagger = group.dataset.revealStagger !== undefined && Number.isFinite(parsed) && parsed > 0 ? parsed : (presetOf(group)?.stagger ?? REVEAL.stagger);
    return { items, stagger };
  });
  // Liniile din hero (data-line-hero) se desenează din CSS; cele de sub titluri (data-line-sync) fac parte din
  // coregrafia titlului. Aici rămân doar liniile cu desenare proprie la IntersectionObserver (InfiniteLine.astro).
  const lines = Array.from(document.querySelectorAll<HTMLElement>('.infinite-line-wrapper:not([data-line-hero])'));
  const titles = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal-lines]'));
  const hasMediaOrHairline = document.querySelector('[data-reveal-media], [data-reveal-hairline]') !== null;
  const parallaxFrames = Array.from(document.querySelectorAll<HTMLElement>('[data-parallax]'));
  if (lines.length === 0 && titles.length === 0 && singles.length === 0 && !hasMediaOrHairline && parallaxFrames.length === 0 && groups.every((g) => g.items.length === 0)) return;

  // Ce e deja în viewport rămâne vizibil: se marchează ÎNAINTE de js-motion, deci nu trece niciodată prin opacity 0.
  const settled = (el: HTMLElement): boolean => {
    if (!alreadyReached(el)) return false;
    el.classList.add(REVEALED_CLASS);
    return true;
  };
  lines.forEach((wrapper) => {
    if (alreadyReached(wrapper)) wrapper.querySelector('.infinite-line-svg')?.classList.add(LINE_DRAWN_CLASS);
  });
  const pendingSingles = singles.filter((el) => !settled(el));
  const pendingGroups = groups.map(({ items, stagger }) => ({ items: items.filter((el) => !settled(el)), stagger }));
  const pendingMedia = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal-media]')).filter((el) => {
    const pending = !settled(el);
    // Imaginea deja în viewport rămâne întreagă, cu legenda vizibilă.
    if (!pending) el.parentElement?.querySelector('[data-reveal-caption]')?.classList.add(REVEALED_CLASS);
    return pending;
  });
  const pendingHairlines = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal-hairline]')).filter((el) => !settled(el));

  gsap.registerPlugin(ScrollTrigger);
  const running = new Set<gsap.core.Animation>();

  function reveal(els: HTMLElement[], stagger: number): void {
    els.forEach((el, i) => {
      if (isPaused()) {
        el.classList.add(REVEALED_CLASS);
        return;
      }
      // Un tween per element (nu un singur tween cu stagger): fiecare primește is-revealed exact când i se curăță
      // proprietățile inline, deci nu apare un gol în care regula CSS l-ar ascunde din nou.
      const tween = gsap.fromTo(
        el,
        { opacity: 0, y: offsetFor(el) },
        {
          opacity: 1,
          y: 0,
          duration: presetOf(el)?.duration ?? REVEAL.duration,
          ease: presetOf(el) === undefined ? REVEAL.ease : MOTION.ease,
          delay: i * stagger,
          // Fără transform inline după apariție: altfel :hover din CSS nu mai poate ridica cardul.
          clearProps: 'opacity,transform',
          onComplete: () => {
            running.delete(tween);
            el.classList.add(REVEALED_CLASS);
          },
        },
      );
      running.add(tween);
    });
  }

  pendingSingles.forEach((el) => {
    ScrollTrigger.create({ trigger: el, start: REVEAL.start, once: true, onEnter: () => reveal([el], 0) });
  });
  pendingGroups.forEach(({ items, stagger }) => {
    if (items.length === 0) return;
    ScrollTrigger.batch(items, {
      start: REVEAL.start,
      once: true,
      onEnter: (batch) => reveal(batch as HTMLElement[], stagger),
    });
  });

  pendingMedia.forEach((frame) => {
    const image = frame.querySelector<HTMLElement>('img');
    const caption = frame.parentElement?.querySelector<HTMLElement>('[data-reveal-caption]') ?? null;
    // Starea ascunsă a cadrului (clip-path) și a legendei (opacity) vine din CSS; imaginea pornește mărită din JS.
    if (image) gsap.set(image, { scale: MOTION.media.scale });
    ScrollTrigger.create({
      trigger: frame,
      start: MOTION.media.start,
      once: true,
      onEnter: () => revealMedia(frame, image, caption, running),
    });
  });
  pendingHairlines.forEach((line) => {
    ScrollTrigger.create({
      trigger: line.parentElement ?? line,
      start: REVEAL.start,
      once: true,
      onEnter: () => {
        if (isPaused()) {
          line.classList.add(REVEALED_CLASS);
          return;
        }
        const tween = gsap.fromTo(
          line,
          { scaleX: 0, transformOrigin: 'left center' },
          {
            scaleX: 1,
            duration: MOTION.facts.hairlineDuration,
            ease: MOTION.ease,
            clearProps: 'transform',
            onComplete: () => {
              running.delete(tween);
              line.classList.add(REVEALED_CLASS);
            },
          },
        );
        running.add(tween);
      },
    });
  });

  // Pauza globală (WCAG 2.2.2): aparițiile în curs se termină pe loc.
  onMotionPause((paused) => {
    if (paused) Array.from(running).forEach((tween) => tween.progress(1));
  });

  document.documentElement.classList.add(MOTION_CLASS);
  // După js-motion: scale-ul static din CSS e deja aplicat când GSAP citește transformarea imaginii.
  parallaxFrames.forEach((frame) => initParallax(frame));

  // SplitText se încarcă doar pe paginile cu titluri [data-reveal-lines]. Dacă încărcarea eșuează, titlurile rămân
  // text simplu (nu s-a atins nimic), iar liniile de sub ele se desenează direct.
  if (titles.length > 0) {
    void import('gsap/SplitText')
      .then(({ SplitText }) => {
        gsap.registerPlugin(SplitText);
        titles.forEach((title) => revealTitle(title, SplitText, running));
      })
      .catch(() => {
        titles.forEach((title) => settleHeading(headingParts(title)));
      });
  }
}

/**
 * E3: cadrul imaginii se dezvăluie prin clip-path, imaginea se așază din scale mare, legenda apare după `captionDelay`.
 * Fără will-change; la final se curăță clip-path și transform inline (is-revealed pune cadrul în starea normală).
 * Pauza: tween-urile din `running` se termină pe loc; dacă pauza e deja activă la declanșare, apare instant.
 */
function revealMedia(frame: HTMLElement, image: HTMLElement | null, caption: HTMLElement | null, running: Set<gsap.core.Animation>): void {
  const done = (): void => {
    gsap.set(frame, { clearProps: 'clipPath' });
    if (image) gsap.set(image, { clearProps: 'transform' });
    if (caption) {
      gsap.set(caption, { clearProps: 'opacity,transform' });
      caption.classList.add(REVEALED_CLASS);
    }
    frame.classList.add(REVEALED_CLASS);
  };
  if (isPaused()) {
    done();
    return;
  }
  const m = MOTION.media;
  const tl = gsap.timeline({
    defaults: { ease: MOTION.ease },
    onComplete: () => {
      running.delete(tl);
      done();
    },
  });
  tl.fromTo(frame, { clipPath: 'inset(0% 0% 100% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: m.duration }, 0);
  if (image) tl.to(image, { scale: 1, duration: m.scaleDuration }, 0);
  if (caption) tl.fromTo(caption, { opacity: 0, y: m.captionY }, { opacity: 1, y: 0, duration: m.captionDuration }, m.captionDelay);
  running.add(tl);
}

interface HeadingParts {
  eyebrow: HTMLElement | null;
  svg: SVGElement | null;
  path: SVGPathElement | null;
}

/** Eyebrow-ul și linia infinită din același bloc cu titlul (părintele lui direct). */
function headingParts(title: HTMLElement): HeadingParts {
  const scope = title.parentElement;
  const wrapper = scope?.querySelector<HTMLElement>('.infinite-line-wrapper[data-line-sync]') ?? null;
  return {
    eyebrow: scope?.querySelector<HTMLElement>('[data-reveal-eyebrow]') ?? null,
    svg: wrapper?.querySelector<SVGElement>('.infinite-line-svg') ?? null,
    path: wrapper?.querySelector<SVGPathElement>('.infinite-line-path') ?? null,
  };
}

/** Starea finală, fără animație: eyebrow vizibil, linia desenată (clasa înlocuiește valoarea inline a tween-ului). */
function settleHeading({ eyebrow, svg, path }: HeadingParts): void {
  if (eyebrow) {
    gsap.set(eyebrow, { clearProps: 'opacity,transform' });
    eyebrow.classList.add(REVEALED_CLASS);
  }
  svg?.classList.add(LINE_DRAWN_CLASS);
  path?.style.removeProperty('stroke-dashoffset');
}

type SplitTextClass = typeof import('gsap/SplitText').SplitText;

/** True dacă titlul conține un `<br>` fără caseta de afișare (display: none) la momentul inițializării. */
function hasHiddenBreak(title: HTMLElement): boolean {
  return Array.from(title.querySelectorAll('br')).some((br) => getComputedStyle(br).display === 'none');
}

/**
 * Varianta fără split pentru titlurile cu `<br>` ascuns: titlul (ca un tot) urcă cu fade + MOTION.eyebrow.y, odată,
 * la același prag ca titlurile splitate. Înălțimea nu se schimbă (nu există nicio înfășurare), deci fără CLS.
 * Pauza: apariția în curs se termină pe loc; una nedeclanșată încă apare instant.
 */
function revealPlainTitle(title: HTMLElement, parts: HeadingParts, running: Set<gsap.core.Animation>): void {
  gsap.set(title, { opacity: 0, y: MOTION.eyebrow.y });
  if (parts.eyebrow) gsap.set(parts.eyebrow, { opacity: 0, y: MOTION.eyebrow.y });
  const finish = (): void => {
    gsap.set(title, { clearProps: 'opacity,transform' });
    settleHeading(parts);
  };
  ScrollTrigger.create({
    trigger: title,
    start: MOTION.lines.start,
    once: true,
    onEnter: () => {
      if (isPaused()) {
        finish();
        return;
      }
      const tl = gsap.timeline({
        defaults: { ease: MOTION.ease },
        onComplete: () => {
          running.delete(tl);
          finish();
        },
      });
      if (parts.eyebrow) tl.to(parts.eyebrow, { opacity: 1, y: 0, duration: MOTION.eyebrow.duration }, 0);
      tl.to(title, { opacity: 1, y: 0, duration: MOTION.lines.duration }, parts.eyebrow ? MOTION.eyebrow.lead : 0);
      if (parts.path) {
        tl.fromTo(parts.path, { strokeDashoffset: 100 }, { strokeDashoffset: 0, duration: MOTION.line.duration }, MOTION.line.delay + (parts.eyebrow ? MOTION.eyebrow.lead : 0));
      }
      running.add(tl);
    },
  });
}

/**
 * E1 + E2: titlul urcă pe rânduri dintr-o mască, eyebrow-ul îl precede cu MOTION.eyebrow.lead, linia se desenează
 * la MOTION.line.delay după primul rând. O singură dată, la `top 85%`.
 * - Deja în viewport la inițializare: rămâne text simplu, nesplitat, fără animație.
 * - Starea ascunsă (yPercent, opacity) există doar din JS, după split; la final titlul revine la text simplu
 *   (revert), deci după apariție nu rămâne nicio mască sau transformare.
 * - Înainte de declanșare, autoSplit refăcut la resize și după încărcarea fonturilor; liniile noi se ascund din nou.
 * - Pauza: coregrafia în curs se termină pe loc (running + progress(1)), una nedeclanșată încă apare instant.
 * Masca și `display: block` pe rânduri nu schimbă înălțimea blocului (același line-height), deci fără CLS.
 */
function revealTitle(title: HTMLElement, SplitText: SplitTextClass, running: Set<gsap.core.Animation>): void {
  const parts = headingParts(title);
  if (alreadyReached(parts.eyebrow ?? title)) {
    settleHeading(parts);
    return;
  }

  // SplitText tratează un <br> ascuns prin CSS (display: none, ex. `hidden md:block`) ca rând forțat: titlul splitat
  // iese mai înalt decât textul simplu și conținutul de sub el sare la revert (CLS). Nu putem garanta aceeași înălțime,
  // așa că un astfel de titlu urcă simplu (fade + y, ca eyebrow-ul), fără split pe rânduri.
  if (hasHiddenBreak(title)) {
    revealPlainTitle(title, parts, running);
    return;
  }

  let state: 'idle' | 'playing' | 'done' = 'idle';
  const split = SplitText.create(title, {
    type: 'lines',
    mask: 'lines',
    linesClass: 'reveal-line',
    autoSplit: true,
    onSplit: (self) => {
      if (state === 'idle') gsap.set(self.lines, { yPercent: MOTION.lines.yPercent });
    },
  });
  if (parts.eyebrow) gsap.set(parts.eyebrow, { opacity: 0, y: MOTION.eyebrow.y });

  const finish = (): void => {
    state = 'done';
    split.kill();
    split.revert();
    settleHeading(parts);
  };

  const play = (): void => {
    if (state !== 'idle') return;
    if (isPaused()) {
      finish();
      return;
    }
    state = 'playing';
    const titleAt = parts.eyebrow ? MOTION.eyebrow.lead : 0;
    const tl = gsap.timeline({
      defaults: { ease: MOTION.ease },
      onComplete: () => {
        running.delete(tl);
        finish();
      },
    });
    if (parts.eyebrow) tl.to(parts.eyebrow, { opacity: 1, y: 0, duration: MOTION.eyebrow.duration }, 0);
    tl.to(split.lines, { yPercent: 0, duration: MOTION.lines.duration, stagger: MOTION.lines.stagger }, titleAt);
    if (parts.path) {
      tl.fromTo(parts.path, { strokeDashoffset: 100 }, { strokeDashoffset: 0, duration: MOTION.line.duration }, titleAt + MOTION.line.delay);
    }
    running.add(tl);
  };

  ScrollTrigger.create({ trigger: title, start: MOTION.lines.start, once: true, onEnter: play });
}

/**
 * E6: parallax discret pe imaginea din hero. `data-parallax` stă pe cadrul imaginii (overflow-hidden); `<img>` are scale
 * static din CSS. Cât timp hero-ul iese din ecran, imaginea coboară cu `yPercent` 0 -> MOTION.parallax.yPercent
 * (scrub, `ease: 'none'`, doar transform). Imaginea nu se ascunde și nu se întârzie (e elementul LCP).
 * Pauza oprește scrub-ul și readuce imaginea la yPercent 0; la reluare scrub-ul repornește.
 */
function initParallax(frame: HTMLElement): void {
  const image = frame.querySelector<HTMLElement>('img');
  if (!image) return;
  const p = MOTION.parallax;
  const mm = gsap.matchMedia();
  mm.add(
    // Ambele condiții sunt necesare: matchMedia rulează funcția doar dacă cel puțin una e adevărată.
    // Sintaxă clasică (nu de range), pentru Safari < 16.4.
    { small: `(max-width: ${p.smallBelow - 0.02}px)`, large: `(min-width: ${p.smallBelow}px)` },
    (context) => {
      const small = context.conditions?.small === true;
      gsap.set(image, { yPercent: 0, transformOrigin: '50% 100%' });
      const tween = gsap.to(image, {
        yPercent: small ? p.yPercentSmall : p.yPercent,
        ease: 'none',
        scrollTrigger: {
          trigger: frame.closest('header') ?? frame,
          start: p.start,
          end: p.end,
          scrub: p.scrub,
        },
      });
      const st = tween.scrollTrigger;
      const apply = (paused: boolean): void => {
        if (!st) return;
        if (paused) {
          st.disable(false);
          gsap.set(image, { yPercent: 0 });
        } else {
          st.enable();
          st.update();
        }
      };
      apply(isPaused());
      const stop = onMotionPause(apply);
      return () => stop?.();
    },
  );
}

/**
 * E7: bara de ancore (`data-anchor-bar`) urmărește secțiunea activă. Linkurile `href="#id"` duc la secțiuni; o secțiune
 * devine activă după ce urcă peste MOTION.anchors.line, iar linkul ei primește `aria-current="location"` (exact unul).
 * Un indicator de 2 px alunecă sub linkul activ, iar lista orizontală se derulează (doar `scrollTo` pe `ul`, nu
 * derulare de element: pagina nu se mișcă pe verticală) ca linkul activ să rămână vizibil. Starea se actualizează și la
 * reduced-motion și cu pauza, dar fără tranziție. Fără JS bara rămâne cum e: linkuri simple.
 */
function initAnchorBar(): void {
  const bar = document.querySelector<HTMLElement>('[data-anchor-bar]');
  const list = bar?.querySelector<HTMLElement>('ul');
  if (!bar || !list) return;
  const pairs = Array.from(bar.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))
    .map((link) => ({ link, section: document.getElementById(decodeURIComponent(link.hash.slice(1))) }))
    .filter((p): p is { link: HTMLAnchorElement; section: HTMLElement } => p.section !== null);
  if (pairs.length === 0) return;

  gsap.registerPlugin(ScrollTrigger);
  // <li> decorativ (poziționat absolut din CSS): singurul copil valid al unui <ul> în afară de <li>.
  const indicator = document.createElement('li');
  indicator.className = 'anchor-indicator';
  indicator.setAttribute('role', 'presentation');
  indicator.setAttribute('aria-hidden', 'true');
  list.append(indicator);
  gsap.set(indicator, { opacity: 0 });

  let active = -1;
  let placed = false;

  const place = (animate: boolean): void => {
    const current = pairs[active]?.link;
    if (!current) {
      gsap.set(indicator, { opacity: 0 });
      placed = false;
      return;
    }
    const target = { x: current.offsetLeft, scaleX: current.offsetWidth, opacity: 1 };
    const smooth = animate && placed && !prefersReducedMotion() && !isPaused();
    if (smooth) gsap.to(indicator, { ...target, duration: MOTION.anchors.duration, ease: MOTION.ease, overwrite: true });
    else gsap.set(indicator, target);
    placed = true;
    if (list.scrollWidth > list.clientWidth) {
      const left = Math.max(0, current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2);
      list.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
    }
  };

  // Declarat înaintea lui `recompute`: la reload cu pagina derulată, ScrollTrigger cheamă `onToggle` sincron din
  // `create` (înainte ca `triggers` să fie populat); lista goală face apelul inofensiv, iar `recompute(false)` final
  // stabilește starea.

  // Declarat înaintea lui `recompute`: la reload cu pagina derulată, ScrollTrigger cheamă `onToggle` sincron din
  // `create` (înainte ca `triggers` să fie populat); lista goală face apelul inofensiv, iar `recompute(false)` final
  // stabilește starea.
  let triggers: ScrollTrigger[] = [];

  const recompute = (animate: boolean): void => {
    let next = -1;
    triggers.forEach((st, i) => {
      if (window.scrollY >= st.start - 1) next = i;
    });
    if (next === active) return;
    active = next;
    pairs.forEach(({ link }, i) => {
      if (i === active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    place(animate);
  };

  triggers = pairs.map(({ section }) =>
    ScrollTrigger.create({ trigger: section, start: MOTION.anchors.line, onToggle: () => recompute(true) }),
  );
  // După refresh (resize, fonturi) geometria s-a schimbat: poziția se reface fără tranziție.
  ScrollTrigger.addEventListener('refresh', () => {
    recompute(false);
    place(false);
  });
  recompute(false);
}
