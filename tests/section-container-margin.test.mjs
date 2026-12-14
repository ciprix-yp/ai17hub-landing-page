import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// `.section-container` se centrează prin `margin: 0 auto`. Un utilitar de margine orizontală pe același element
// (stratul utilities câștigă în Tailwind 4) anulează centrarea: conținutul se lipește de marginea stângă.
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const H_MARGIN = /^(?:[a-z0-9-]+:)*-?(?:m|mx|ml|mr|ms|me)-/;

function astroFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? astroFiles(p) : p.endsWith('.astro') ? [p] : [];
  });
}

test('section-container nu se combină cu utilitare de margine orizontală (m-*, mx-*, ml-*, mr-*, ms-*, me-*)', () => {
  const offenders = [];
  for (const file of astroFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g)) {
      const value = m[1] ?? m[2] ?? m[3];
      const tokens = value.split(/\s+/).filter(Boolean);
      if (!tokens.includes('section-container')) continue;
      const bad = tokens.filter((tk) => H_MARGIN.test(tk));
      if (bad.length) offenders.push(`${file.slice(SRC.length)}: ${bad.join(' ')}`);
    }
  }
  assert.deepEqual(offenders, []);
});
