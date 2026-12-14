// Șterge din `dist/_astro` fișierele .css/.js pe care nu le referă nimic din dist. Folosit la build-urile fără „drafts”:
// rutele paginilor `preview` nu generează nimic, dar Astro tot emite CSS-ul și scriptul componentelor lor.
// Reguli: un fișier e referit dacă numele lui apare în conținutul oricărui ALT fișier text din dist (HTML, CSS, JS, JSON,
// SVG, `_headers`; fără `.prerender`, care e artefact de build, nu se publică). Se repetă până la punct fix, deci un chunk
// referit doar de un chunk orfan devine și el orfan. Imaginile, fonturile și orice alt tip de fișier nu se ating.
// Limită: un ciclu de fișiere orfane care se referă între ele nu e detectat (nu apare în build-urile Astro).
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, extname } from 'node:path';

const SCANNED = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.xml', '.txt', '']);
const DROPPABLE = new Set(['.css', '.js']);

/** Toate fișierele text de sub `dir` (căi absolute), fără `.prerender`. */
function textFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.prerender') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...textFiles(path));
    else if (SCANNED.has(extname(entry.name))) out.push(path);
  }
  return out;
}

/**
 * Șterge fișierele .css/.js din `<dist>/_astro` care nu sunt referite și întoarce numele celor șterse.
 * @param {string} dist calea directorului dist
 * @returns {string[]}
 */
export function dropOrphanAssets(dist) {
  const assetsDir = join(dist, '_astro');
  const removed = [];
  for (;;) {
    const files = textFiles(dist);
    const contents = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
    const orphans = readdirSync(assetsDir).filter((name) => {
      if (!DROPPABLE.has(extname(name))) return false;
      const self = join(assetsDir, name);
      return ![...contents].some(([file, text]) => file !== self && text.includes(name));
    });
    if (orphans.length === 0) return removed;
    for (const name of orphans) rmSync(join(assetsDir, name));
    removed.push(...orphans);
  }
}
