// Așteptarea imaginilor în slideshow-ul din hero: modul fără DOM și fără GSAP, ca să poată fi testat cu `node --test`.
// Timeline-ul și lista de slide-uri intră prin parametri (interfețe minime, vezi typedef-urile).
//
// Regula: slideshow-ul nu rămâne niciodată blocat pe pauză din cauza unei imagini. Dacă slide-ul următor nu e gata
// la crossfade, timeline-ul așteaptă `load`; dacă imaginea eșuează (înainte sau în timpul așteptării), slide-ul
// primește imaginea curentă (crossfade fără efect vizual) sau, dacă nici asta nu merge, se renunță la așteptare.

/**
 * @typedef {object} SlideImage Subsetul de HTMLImageElement folosit aici.
 * @property {boolean} complete
 * @property {number} naturalWidth
 * @property {string} currentSrc
 * @property {string} src
 * @property {(name: string) => string | null} getAttribute
 * @property {(name: string) => void} removeAttribute
 * @property {(type: 'load' | 'error', listener: () => void) => void} addEventListener
 */

/**
 * @typedef {object} PausableTimeline Subsetul din timeline-ul GSAP.
 * @property {() => unknown} play
 * @property {() => unknown} pause
 */

/** Încărcată cu succes. @param {SlideImage} img */
export const isReady = (img) => img.complete && img.naturalWidth > 0;

/**
 * @param {object} options
 * @param {SlideImage[]} options.slides
 * @param {PausableTimeline} options.timeline
 * @param {() => boolean} options.isPaused Pauza globală de mișcare (butonul din header).
 * @param {(index: number) => void} options.load Pornește descărcarea slide-ului `index` (modulo n), dacă nu a pornit.
 */
export function createSlideGate({ slides, timeline, isPaused, load }) {
  const failed = new WeakSet();
  // Slide-uri care au primit deja imaginea slide-ului curent ca înlocuitor: nu se mai încearcă a doua oară.
  const substituted = new WeakSet();
  /** Slide-ul pe care timeline-ul îl așteaptă (crossfade oprit), cu cel curent pentru fallback. */
  let waiting = /** @type {{ next: SlideImage, prev: SlideImage } | null} */ (null);
  let started = false;

  /** Eșuat: eveniment `error` primit, sau cerere deja terminată fără imagine (eroarea a avut loc înainte de listener). */
  const isBroken = (/** @type {SlideImage} */ img) =>
    failed.has(img) || (Boolean(img.getAttribute('src')) && img.complete && img.naturalWidth === 0);

  /** Folosește imaginea curentă pentru slide-ul eșuat. Fals dacă nu se poate (a mai fost încercat, sau curentul nu e gata). */
  function substitute(/** @type {SlideImage} */ prev, /** @type {SlideImage} */ next) {
    const source = prev.currentSrc || prev.src;
    if (substituted.has(next) || !isReady(prev) || !source) return false;
    substituted.add(next);
    failed.delete(next);
    next.removeAttribute('srcset');
    next.src = source;
    return true;
  }

  function giveUp() {
    waiting = null;
    if (started && !isPaused()) timeline.play();
  }

  /** Reia dacă slide-ul așteptat s-a rezolvat (încărcat sau eșuat); altfel rămâne pe pauză până la `load`/`error`. */
  function resumeIfReady() {
    if (!waiting) return;
    const { next, prev } = waiting;
    if (isReady(next)) {
      waiting = null;
      if (started && !isPaused()) timeline.play();
    } else if (isBroken(next) && !substitute(prev, next)) {
      giveUp();
    }
  }

  slides.forEach((img) => {
    img.addEventListener('load', resumeIfReady);
    img.addEventListener('error', () => {
      failed.add(img);
      resumeIfReady();
    });
  });

  return {
    /**
     * Apelat de timeline înainte de crossfade-ul de la slide-ul `i` la următorul.
     * @param {number} i
     */
    checkpoint(i) {
      const prev = slides[i % slides.length];
      const next = slides[(i + 1) % slides.length];
      if (isReady(next)) return;
      if (isBroken(next)) {
        if (!substitute(prev, next)) return; // nu se poate: crossfade fără efect, ciclul continuă
      } else if (!next.getAttribute('src')) {
        load(i + 1);
      }
      waiting = { next, prev };
      timeline.pause();
      resumeIfReady();
    },
    /** Pornirea inițială (după intrarea textului), dacă nu e pauză. */
    start() {
      started = true;
      if (!isPaused()) timeline.play();
    },
    /** Pauza globală. La reluare, dacă se aștepta o imagine care între timp s-a rezolvat, ciclul pornește. */
    setPaused(/** @type {boolean} */ paused) {
      if (paused) timeline.pause();
      else if (waiting) resumeIfReady();
      else if (started) timeline.play();
    },
  };
}
