// Starea globală „animații în pauză” (WCAG 2.2.2 Pause, Stop, Hide).
// Fără persistență: la reîncărcare animațiile pornesc din nou.
// Consumatorii ascultă evenimentul de pe `document` și își opresc singuri timerele/tween-urile.

export const MOTION_PAUSE_EVENT = 'ai17:motion-pause';
export const MOTION_PAUSED_CLASS = 'motion-paused';

/**
 * @typedef {object} MotionPauseOptions
 * @property {EventTarget} [target] Unde se emite evenimentul (implicit `document`).
 * @property {{ classList: { toggle(name: string, force?: boolean): boolean } }} [root] Elementul care primește clasa
 *   `motion-paused` (implicit `document.documentElement`).
 */

/**
 * @param {MotionPauseOptions} [options]
 */
export function createMotionPause({ target, root } = {}) {
  const eventTarget = target ?? globalThis.document;
  const rootEl = root ?? globalThis.document?.documentElement;
  let paused = false;

  return {
    isPaused() {
      return paused;
    },
    /**
     * Idempotent: aceeași valoare nu emite din nou evenimentul.
     * @param {boolean} value
     */
    setPaused(value) {
      const next = Boolean(value);
      if (next === paused) return;
      paused = next;
      rootEl?.classList.toggle(MOTION_PAUSED_CLASS, paused);
      eventTarget?.dispatchEvent(new CustomEvent(MOTION_PAUSE_EVENT, { detail: { paused } }));
    },
    /**
     * Apelează `callback(paused)` la fiecare schimbare. Întoarce funcția de dezabonare.
     * @param {(paused: boolean) => void} callback
     */
    subscribe(callback) {
      /** @param {Event} event */
      const listener = (event) => callback(/** @type {CustomEvent} */ (event).detail.paused);
      eventTarget?.addEventListener(MOTION_PAUSE_EVENT, listener);
      return () => eventTarget?.removeEventListener(MOTION_PAUSE_EVENT, listener);
    },
  };
}

// Instanța folosită de site (în browser); în Node se importă `createMotionPause` cu target injectat.
const shared = globalThis.document ? createMotionPause() : null;

export const isPaused = () => shared?.isPaused() ?? false;
/** @param {boolean} value */
export const setPaused = (value) => shared?.setPaused(value);
/** @param {(paused: boolean) => void} callback */
export const onMotionPause = (callback) => shared?.subscribe(callback) ?? (() => {});
