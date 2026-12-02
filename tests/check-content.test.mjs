import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const SCRIPT = fileURLToPath(new URL('../scripts/check-content.mjs', import.meta.url));
const run = (dir) => spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });

function withContent(files, fn) {
  const root = mkdtempSync(join(tmpdir(), 'check-content-'));
  try {
    for (const [path, slug] of Object.entries(files)) {
      mkdirSync(join(root, path.split('/')[0]), { recursive: true });
      writeFileSync(join(root, path), `---\nslug: "${slug}"\ntitle: x\n---\n`);
    }
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('check-content: perechea RO/EN completă trece, inclusiv conținutul real din repo', () => {
  withContent({ 'archive/fomo-2026.ro.md': 'fomo-2026', 'archive/fomo-2026.en.md': 'fomo-2026' }, (root) => {
    assert.equal(run(root).status, 0);
  });
  const real = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(real.status, 0, real.stderr);
});

test('check-content: lipsa perechii de limbă din archive oprește build-ul (cod 1, fișierul lipsă numit)', () => {
  withContent({ 'archive/fomo-2026.ro.md': 'fomo-2026' }, (root) => {
    const r = run(root);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /archive\/fomo-2026\.en\.md/);
    assert.match(r.stderr, /lipsește/);
  });
});

test('check-content: slug duplicat și slug lipsă sunt erori', () => {
  withContent(
    { 'archive/a.ro.md': 'la-fel', 'archive/a.en.md': 'a-en', 'archive/b.ro.md': 'la-fel', 'archive/b.en.md': 'b-en' },
    (root) => assert.match(run(root).stderr, /duplicat/),
  );
  withContent({ 'archive/a.ro.md': '', 'archive/a.en.md': 'a-en' }, (root) => {
    const r = run(root);
    assert.equal(r.status, 1);
  });
});
