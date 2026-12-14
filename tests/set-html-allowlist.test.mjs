// `set:html` scrie HTML netranscris în pagină: într-o componentă .astro e permis doar pentru JSON (JSON-LD sau
// `application/json`), pe scripturile de mai jos. Pentru markdown se folosește `render()` din colecții (sanitizat), nu `set:html`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

/** Lista albă (fișier => numărul de folosiri `set:html=`), toate pe `<script type="application/(ld+)json">`. */
const ALLOWED = {
  'components/CaptureFormScript.astro': 1,
  'components/HeroSlideshow.astro': 1,
  'components/MassStudio.astro': 1,
  'layouts/BaseLayout.astro': 2,
};

function astroFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) astroFiles(path, out);
    else if (entry.name.endsWith('.astro')) out.push(path);
  }
  return out;
}

test('`set:html` apare în src/**/*.astro doar în lista albă (JSON-LD / application/json)', () => {
  const found = {};
  const wrongTag = [];
  for (const file of astroFiles(SRC)) {
    const source = readFileSync(file, 'utf8');
    // Folosire reală = atribut `set:html=` (comentariile care pomenesc „set:html” nu au `=`).
    for (const use of source.matchAll(/<(\w+)([^>]*?)\sset:html\s*=/g)) {
      const name = relative(SRC, file);
      found[name] = (found[name] ?? 0) + 1;
      if (use[1] !== 'script' || !/type="application\/(ld\+)?json"/.test(use[2])) wrongTag.push(`${name}: <${use[1]}${use[2].slice(0, 60)}`);
    }
  }
  assert.deepEqual(found, ALLOWED, 'set:html în afara listei albe (sau lista albă nu mai corespunde)');
  assert.deepEqual(wrongTag, [], 'set:html permis doar pe <script type="application/json" | "application/ld+json">');
});
