import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Rulează `astro build` direct (nu `pnpm build`, ca să nu intre garda). Valoarea din mediul procesului
// (chiar și goală) are prioritate față de orice .env local, deci testul e determinist.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ASTRO = join(ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
const TEST_KEY = '1x00000000000000000000AA';

function buildHome(key) {
  const out = mkdtempSync(join(tmpdir(), 'ai17-build-'));
  try {
    const env = { ...process.env, PUBLIC_TURNSTILE_SITE_KEY: key };
    delete env.CF_PAGES;
    delete env.CF_PAGES_BRANCH;
    const r = spawnSync(process.execPath, [ASTRO, 'build', '--outDir', out], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    return readFileSync(join(out, 'index.html'), 'utf8');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

test('fara cheie Turnstile: bloc de contact direct, fara formular', { timeout: 300_000 }, () => {
  const html = buildHome('');
  assert.ok(!html.includes('id="capture-form"'), 'formularul nu trebuie randat');
  assert.ok(html.includes('id="aplica"'), 'sectiunea #aplica ramane');
  assert.ok(html.includes('id="direct-contact"'));
  assert.ok(html.includes('mailto:office@ai17hub.ro'));
  assert.ok(html.includes('href="tel:+40746123553"'));
  assert.ok(html.includes('https://wa.me/40746123553'));
});

test('cu cheie Turnstile: formular, fara bloc de contact direct', { timeout: 300_000 }, () => {
  const html = buildHome(TEST_KEY);
  assert.ok(html.includes('id="capture-form"'));
  assert.ok(!html.includes('id="direct-contact"'));
});
