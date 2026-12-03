// Sistemul comun de mișcare al site-ului: apariții la scroll bazate pe atribute HTML.
// Încărcat dintr-un singur <script> în BaseLayout (pachet 'self', fără JS inline, compatibil cu CSP).
//
// Atribute:
//   data-reveal                 un element care apare când intră în viewport.
//   data-reveal-stagger[="s"]   un container; copiii cu [data-reveal-item] (sau, dacă nu există, copiii direcți)
//                               apar cu decalaj între ei (implicit REVEAL.stagger, sau "s" secunde). Elementele care
//                               intră în viewport împreună (un rând de carduri) apar împreună, decalat.
//   data-reveal-y="px"          distanța de urcare, pe element sau pe containerul stagger (implicit REVEAL.y).
//
// Valorile standard sunt cele din secțiunile paginii principale (FourVerticals, Spaces, JournalSection, Timeline1906).
// Starea ascunsă (opacity: 0) se aplică în CSS DOAR sub html.js-motion, pusă de acest script după ce GSAP s-a încărcat:
// fără JS, cu prefers-reduced-motion sau dacă scriptul nu rulează, tot conținutul e vizibil.
// La final se curăță transform/opacity inline (clearProps) și se pune clasa is-revealed, ca :hover CSS (.card-lift)
// să poată muta elementul. Pauza globală (MotionToggle) finalizează instant aparițiile în curs și pe cele viitoare.

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { isPaused, onMotionPause } from './motion-pause.js';

/** Valorile standard ale aparițiilor (cele din secțiunile paginii principale). */
export const REVEAL = {
  y: 28,
  duration: 0.65,
  ease: 'power3.out',
  start: 'top 88%',
  stagger: 0.08,
} as const;

export const MOTION_CLASS = 'js-motion';
export const REVEALED_CLASS = 'is-revealed';

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function offsetFor(el: HTMLElement): number {
  const raw = el.dataset.revealY ?? el.closest<HTMLElement>('[data-reveal-stagger]')?.dataset.revealY;
  const parsed = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(parsed) ? parsed : REVEAL.y;
}

function markRevealed(els: readonly HTMLElement[]): void {
  els.forEach((el) => el.classList.add(REVEALED_CLASS));
}

export function initMotion(): void {
  if (prefersReducedMotion()) return;

  const singles = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
  const groups = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal-stagger]')).map((group) => {
    const explicit = Array.from(group.querySelectorAll<HTMLElement>('[data-reveal-item]'));
    const items = explicit.length > 0 ? explicit : Array.from(group.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
    items.forEach((item) => item.setAttribute('data-reveal-item', ''));
    const parsed = Number(group.dataset.revealStagger);
    const stagger = group.dataset.revealStagger !== undefined && Number.isFinite(parsed) && parsed > 0 ? parsed : REVEAL.stagger;
    return { items, stagger };
  });
  const hasLines = document.querySelector('.infinite-line-wrapper') !== null;
  if (!hasLines && singles.length === 0 && groups.every((g) => g.items.length === 0)) return;

  gsap.registerPlugin(ScrollTrigger);
  const running = new Set<gsap.core.Tween>();

  function reveal(els: HTMLElement[], stagger: number): void {
    if (isPaused()) {
      markRevealed(els);
      return;
    }
    const tween = gsap.fromTo(
      els,
      { opacity: 0, y: (_i: number, el: HTMLElement) => offsetFor(el) },
      {
        opacity: 1,
        y: 0,
        duration: REVEAL.duration,
        ease: REVEAL.ease,
        stagger,
        // Fără transform inline după apariție: altfel :hover din CSS nu mai poate ridica cardul.
        clearProps: 'opacity,transform',
        onComplete: () => {
          running.delete(tween);
          markRevealed(els);
        },
      },
    );
    running.add(tween);
  }

  singles.forEach((el) => {
    ScrollTrigger.create({ trigger: el, start: REVEAL.start, once: true, onEnter: () => reveal([el], 0) });
  });
  groups.forEach(({ items, stagger }) => {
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
