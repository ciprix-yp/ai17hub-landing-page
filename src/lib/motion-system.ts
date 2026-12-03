// Sistemul comun de mișcare al site-ului: apariții la scroll bazate pe atribute HTML.
// Încărcat dintr-un singur <script> în BaseLayout (pachet 'self', fără JS inline, compatibil cu CSP).
//
// Atribute:
//   data-reveal                 un element care apare când intră în viewport.
//   data-reveal-stagger[="s"]   un container; copiii cu [data-reveal-item] (sau, dacă nu există, copiii direcți) apar cu
//                               decalaj între ei (implicit REVEAL.stagger, sau "s" secunde). Elementele care intră în
//                               viewport împreună (un rând de carduri) apar împreună, decalat.
//   data-reveal-y="px"          distanța de urcare, pe element sau pe containerul stagger (implicit REVEAL.y).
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
  /** Fracțiunea din înălțimea viewportului la care „start” se declanșează (88%); nu se folosește la „deja vizibil”. */
  startRatio: 0.88,
  stagger: 0.08,
} as const;

export const MOTION_CLASS = 'js-motion';
export const REVEALED_CLASS = 'is-revealed';
/** Clasa pusă de InfiniteLine.astro pe SVG când linia e desenată. */
const LINE_DRAWN_CLASS = 'revealed';

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function offsetFor(el: HTMLElement): number {
  const raw = el.dataset.revealY ?? el.closest<HTMLElement>('[data-reveal-stagger]')?.dataset.revealY;
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) ? parsed : REVEAL.y;
}

/**
 * Elementul e vizibil acum (oriunde în viewport, inclusiv banda 88-100% de jos) sau deasupra lui (ancoră, scroll
 * restaurat): se vede deja la prima desenare, deci nu are voie să fie ascuns. `startRatio` (88%) rămâne doar pentru
 * momentul declanșării aparițiilor la scroll.
 */
function alreadyReached(el: HTMLElement): boolean {
  return el.getBoundingClientRect().top < window.innerHeight;
}

export function initMotion(): void {
  if (prefersReducedMotion()) return;

  const singles = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
  const groups = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal-stagger]')).map((group) => {
    const explicit = Array.from(group.querySelectorAll<HTMLElement>('[data-reveal-item]'));
    const items = explicit.length > 0 ? explicit : Array.from(group.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
    items.forEach((item) => {
      item.dataset.revealItem = '';
    });
    const parsed = Number(group.dataset.revealStagger);
    const stagger = group.dataset.revealStagger !== undefined && Number.isFinite(parsed) && parsed > 0 ? parsed : REVEAL.stagger;
    return { items, stagger };
  });
  const lines = Array.from(document.querySelectorAll<HTMLElement>('.infinite-line-wrapper'));
  if (lines.length === 0 && singles.length === 0 && groups.every((g) => g.items.length === 0)) return;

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

  gsap.registerPlugin(ScrollTrigger);
  const running = new Set<gsap.core.Tween>();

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
          duration: REVEAL.duration,
          ease: REVEAL.ease,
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

  // Pauza globală (WCAG 2.2.2): aparițiile în curs se termină pe loc.
  onMotionPause((paused) => {
    if (paused) Array.from(running).forEach((tween) => tween.progress(1));
  });

  document.documentElement.classList.add(MOTION_CLASS);
}
