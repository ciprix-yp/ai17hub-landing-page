// Ștergerea fișierelor .css/.js nereferite din dist/_astro (src/lib/drop-orphan-assets.js), pe un director temporar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dropOrphanAssets } from '../src/lib/drop-orphan-assets.js';

/** Creează un dist cu fișierele date (`cale -> conținut`) și rulează `check(dir)`; curăță la final. */
function withDist(files, check) {
  const dir = mkdtempSync(join(tmpdir(), 'orphans-'));
  try {
    mkdirSync(join(dir, '_astro'), { recursive: true });
    for (const [path, content] of Object.entries(files)) writeFileSync(join(dir, path), content);
    check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('orfan simplu: fișierul nereferit se șterge, cel referit din HTML rămâne', () => {
  withDist({ 'index.html': '<link rel="stylesheet" href="/_astro/Home.AAAA1111.css">', '_astro/Home.AAAA1111.css': 'a{}', '_astro/Page.BBBB2222.css': 'b{}' }, (dir) => {
    assert.deepEqual(dropOrphanAssets(dir), ['Page.BBBB2222.css']);
    assert.ok(existsSync(join(dir, '_astro/Home.AAAA1111.css')));
    assert.ok(!existsSync(join(dir, '_astro/Page.BBBB2222.css')));
  });
});

test('lanț orfan: un chunk referit doar de un chunk orfan se șterge și el', () => {
  withDist(
    {
      'index.html': '<script src="/_astro/live.CCCC3333.js"></script>',
      '_astro/live.CCCC3333.js': 'console.log(1)',
      '_astro/orfan.DDDD4444.js': 'import "./dep.EEEE5555.js"',
      '_astro/dep.EEEE5555.js': 'import "./dep2.FFFF6666.js"',
      '_astro/dep2.FFFF6666.js': '',
    },
    (dir) => {
      assert.deepEqual(dropOrphanAssets(dir).sort(), ['dep.EEEE5555.js', 'dep2.FFFF6666.js', 'orfan.DDDD4444.js']);
      assert.ok(existsSync(join(dir, '_astro/live.CCCC3333.js')));
    },
  );
});

test('referit doar dintr-un CSS (sau dintr-un JS referit) rămâne; imaginile și fonturile nu se ating', () => {
  withDist(
    {
      'index.html': '<link rel="stylesheet" href="/_astro/main.1111AAAA.css"><script src="/_astro/entry.2222BBBB.js"></script>',
      '_astro/main.1111AAAA.css': '@import "./extra.3333CCCC.css"; @font-face{src:url(/_astro/f.woff2)}',
      '_astro/extra.3333CCCC.css': '',
      '_astro/entry.2222BBBB.js': 'import "./chunk.4444DDDD.js"',
      '_astro/chunk.4444DDDD.js': '',
      '_astro/f.woff2': 'x',
      '_astro/nereferita.5555EEEE.webp': 'x',
    },
    (dir) => {
      assert.deepEqual(dropOrphanAssets(dir), []);
      for (const name of ['extra.3333CCCC.css', 'chunk.4444DDDD.js', 'f.woff2', 'nereferita.5555EEEE.webp']) assert.ok(existsSync(join(dir, '_astro', name)), name);
    },
  );
});

test('un fișier nu se salvează singur (referința către propriul nume nu contează) și .prerender nu e scanat', () => {
  withDist({ '_astro/self.6666FFFF.js': '// self.6666FFFF.js' }, (dir) => {
    mkdirSync(join(dir, '.prerender'));
    writeFileSync(join(dir, '.prerender/entry.mjs'), 'self.6666FFFF.js');
    assert.deepEqual(dropOrphanAssets(dir), ['self.6666FFFF.js']);
  });
});
