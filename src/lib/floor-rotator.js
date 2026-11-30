// Timere pentru slideshow-urile pe etaje (Spaces.astro): cel mult un interval per etaj.
// Modul pur: timerele sunt injectabile, ca să poată fi testat fără browser.

/**
 * @typedef {object} FloorRotatorOptions
 * @property {(id: string) => number} getCount Numărul de slide-uri ale etajului.
 * @property {(id: string, from: number, to: number) => void} onChange Apelat la fiecare tick (slide-ul vechi -> noul).
 * @property {number} [intervalMs] Durata unui slide (implicit 3800).
 * @property {typeof setInterval} [setIntervalFn]
 * @property {typeof clearInterval} [clearIntervalFn]
 */

/**
 * @param {FloorRotatorOptions} options
 */
export function createFloorRotator({
  getCount,
  onChange,
  intervalMs = 3800,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  /** Etajele pornite, cu timerul lor (null cât timp rotatorul e în pauză). */
  const running = new Map();
  /** Indexul slide-ului curent; se păstrează după stop/pause. */
  const indexes = new Map();
  let paused = false;

  function schedule(id) {
    return setIntervalFn(() => {
      const count = getCount(id);
      if (count <= 1) return;
      const from = indexes.get(id) ?? 0;
      const to = (from + 1) % count;
      indexes.set(id, to);
      onChange(id, from, to);
    }, intervalMs);
  }

  function clearTimer(id) {
    const timer = running.get(id);
    if (timer !== null && timer !== undefined) clearIntervalFn(timer);
  }

  return {
    /** Idempotent: dacă etajul are deja timer (sau e în pauză și pornit), nu face nimic. */
    start(id) {
      if (running.has(id) || getCount(id) <= 1) return;
      running.set(id, paused ? null : schedule(id));
    },
    stop(id) {
      if (!running.has(id)) return;
      clearTimer(id);
      running.delete(id);
    },
    stopAll() {
      for (const id of [...running.keys()]) this.stop(id);
    },
    isRunning(id) {
      return running.has(id);
    },
    /** Oprește tick-urile global, fără să piardă etajele pornite sau indexul. */
    pause() {
      if (paused) return;
      paused = true;
      for (const id of running.keys()) {
        clearTimer(id);
        running.set(id, null);
      }
    },
    resume() {
      if (!paused) return;
      paused = false;
      for (const id of running.keys()) running.set(id, schedule(id));
    },
    get paused() {
      return paused;
    },
    /** Indexul curent al etajului (0 dacă nu a rulat încă). */
    indexOf(id) {
      return indexes.get(id) ?? 0;
    },
  };
}
