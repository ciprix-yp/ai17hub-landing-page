// Anti-regresie: vechea origine a editorului nu mai apare in fisierele urmarite de git (in afara docs/, unde poate
// ramane ca istoric). `ai17hub-landing-page.pages.dev` fara prefixul vechi ramane legitim (preview-uri de dezvoltare).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Construit din bucati, ca fisierul de test sa nu contina textul cautat.
const OLD_HOST = ['cms-sandbox', 'ai17hub-landing-page', 'pages', 'dev'].join('.');

test('nicio referinta la vechea origine in fisierele urmarite, in afara docs/', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((f) => f !== '' && !f.startsWith('docs/') && !/\.(png|jpe?g|webp|avif|woff2?|ico|pdf|gif)$/i.test(f));
  assert.ok(files.length > 50, 'lista de fisiere pare goala');
  const hits = [];
  for (const file of files) {
    let text;
    try {
      text = readFileSync(`${ROOT}${file}`, 'utf8');
    } catch {
      continue; // fisier sters in working tree, dar inca in index
    }
    if (text.toLowerCase().includes(OLD_HOST)) hits.push(file);
  }
  assert.deepEqual(hits, []);
});

test('docs/: vechea origine apare exact o data, doar in docs/cms.md, ca istoric', () => {
  const files = execFileSync('git', ['ls-files', '-z', 'docs'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter((f) => f.endsWith('.md'));
  const hits = [];
  for (const file of files) {
    const text = readFileSync(`${ROOT}${file}`, 'utf8').toLowerCase();
    for (let i = text.indexOf(OLD_HOST); i !== -1; i = text.indexOf(OLD_HOST, i + 1)) hits.push(file);
  }
  assert.deepEqual(hits, ['docs/cms.md']); // exact o data, ca istoric
});
