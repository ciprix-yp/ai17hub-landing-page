import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/check-deploy.mjs', import.meta.url));
const TEST_KEY = '1x00000000000000000000AA';
const REAL_KEY = '0x4AAAAAAAfake-site-key-for-tests';

// Fiecare rulare primeste un sandbox: scripts/check-deploy.mjs (copie) + src/lib/firm.js (fixture) + dist/.
// Scriptul isi importa firm.js relativ la propria locatie, deci fixture-ul decide ce campuri sunt completate.
const FIRM_FILLED = `export const emptyFirmFields = () => [];\n`;
const FIRM_EMPTY = `export const emptyFirmFields = () => ['FIRMA_DENUMIRE', 'FIRMA_CUI'];\n`;
const SCRIPT_SRC = readFileSync(SCRIPT, 'utf8');

function sandbox(root, script, firmSource) {
  mkdirSync(join(root, 'scripts'), { recursive: true });
  mkdirSync(join(root, 'src', 'lib'), { recursive: true });
  writeFileSync(join(root, 'scripts', 'check-deploy.mjs'), script);
  writeFileSync(join(root, 'src', 'lib', 'firm.js'), firmSource);
  return join(root, 'scripts', 'check-deploy.mjs');
}

function run(files, env, extra = {}, { firmSource = FIRM_FILLED, script = SCRIPT_SRC } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'check-deploy-'));
  const dir = join(root, 'dist');
  try {
    const scriptPath = sandbox(root, script, firmSource);
    mkdirSync(dir);
    if (files) {
      mkdirSync(join(dir, '_astro'));
      for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, '_astro', name), content);
    }
    for (const [name, content] of Object.entries(extra)) {
      mkdirSync(join(dir, name, '..'), { recursive: true });
      writeFileSync(join(dir, name), content);
    }
    const result = spawnSync(process.execPath, [scriptPath], {
      env: { PATH: process.env.PATH, DIST_DIR: dir, ...env },
      encoding: 'utf8',
    });
    return { code: result.status, out: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('dist cu cheia reala din env: ok', () => {
  const r = run({ 'a.js': `const k="${REAL_KEY}";` }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY });
  assert.equal(r.code, 0);
  assert.match(r.out, /ok/);
});

test('lipsa cheii in env => esec', () => {
  assert.equal(run({ 'a.js': 'x' }, {}).code, 1);
});

test('cheia de test in env => esec', () => {
  assert.equal(run({ 'a.js': TEST_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: TEST_KEY }).code, 1);
});

test('env corect dar dist construit cu cheia de test => esec', () => {
  const r = run({ 'a.js': `x="${TEST_KEY}"`, 'b.js': `y="${REAL_KEY}"` }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY });
  assert.equal(r.code, 1);
  assert.match(r.out, /cheia de test/);
});

test('env corect dar cheia nu apare in dist => esec', () => {
  const r = run({ 'a.js': 'nimic' }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY });
  assert.equal(r.code, 1);
});

test('fara dist/_astro => esec', () => {
  assert.equal(run(null, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }).code, 1);
});

test('nu afiseaza valori de chei', () => {
  for (const [files, env] of [
    [{ 'a.js': TEST_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }],
    [{ 'a.js': 'x' }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }],
    [{ 'a.js': 'x' }, { PUBLIC_TURNSTILE_SITE_KEY: TEST_KEY }],
  ]) {
    const r = run(files, env);
    assert.ok(!r.out.includes(REAL_KEY) && !r.out.includes(TEST_KEY));
  }
});

test('pagina cu {{FIRMA_CUI}} => esec, numeste fisierul si campul', () => {
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, { 'legal/termeni/index.html': '<p>CUI {{FIRMA_CUI}}</p>' });
  assert.equal(r.code, 1);
  assert.match(r.out, /termeni/);
  assert.match(r.out, /\{\{FIRMA_CUI\}\}/);
});

test('{{...}} intr-un .js din dist => esec', () => {
  const r = run({ 'a.js': `${REAL_KEY} "{{FIRMA_SEDIU}}"` }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY });
  assert.equal(r.code, 1);
  assert.match(r.out, /FIRMA_SEDIU/);
});

test('dist curat (html + js fara {{...}}) => ok', () => {
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, { 'index.html': '<p>CUI RO123</p>', 'legal/cookies/index.html': '{ nu e camp }' });
  assert.equal(r.code, 0);
});

test('AI17_FIRM_TEST sau FIRM_* in mediu => esec', () => {
  for (const env of [{ AI17_FIRM_TEST: '1' }, { FIRM_FIRMA_DENUMIRE: 'x' }]) {
    const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, ...env });
    assert.equal(r.code, 1, JSON.stringify(Object.keys(env)));
    assert.match(r.out, /override-uri de test/);
    assert.ok(!r.out.includes('x\n'));
  }
});

test('mutatie: fara scanarea {{...}} testele de mai sus pica', () => {
  const mutant = SCRIPT_SRC.replace('unfilled.length > 0', 'false');
  assert.notEqual(mutant, SCRIPT_SRC);
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, { 'index.html': '{{FIRMA_CUI}}' }, { script: mutant });
  assert.equal(r.code, 0, 'mutantul (fara scanare) trece => testele reale detecteaza lipsa scanarii');
});

test('firm.js cu campuri goale => esec, numeste campurile goale', () => {
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, { 'index.html': '<p>ok</p>' }, { firmSource: FIRM_EMPTY });
  assert.equal(r.code, 1);
  assert.match(r.out, /firm\.js/);
  assert.match(r.out, /FIRMA_DENUMIRE, FIRMA_CUI/);
});

test('firm.js completat => ok', () => {
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, { 'index.html': '<p>ok</p>' }, { firmSource: FIRM_FILLED });
  assert.equal(r.code, 0);
});

test('mutatie: fara verificarea firm.js, fixture-ul gol trece (testul real o detecteaza)', () => {
  const mutant = SCRIPT_SRC.replace('emptyFields.length > 0', 'false');
  assert.notEqual(mutant, SCRIPT_SRC);
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, {}, { firmSource: FIRM_EMPTY, script: mutant });
  assert.equal(r.code, 0);
});

test('firm.js real: emptyFirmFields numeste exact campurile goale din fisier, ignora mediul', async () => {
  const { emptyFirmFields, FIRM_FIELDS } = await import('../src/lib/firm.js');
  const empty = emptyFirmFields();
  assert.ok(empty.every((f) => FIRM_FIELDS.includes(f)));
  assert.ok(!empty.includes('FIRMA_SCURT'));
  process.env.AI17_FIRM_TEST = '1';
  process.env.FIRM_FIRMA_CUI = 'RO1';
  try {
    assert.deepEqual(emptyFirmFields(), empty);
  } finally {
    delete process.env.AI17_FIRM_TEST;
    delete process.env.FIRM_FIRMA_CUI;
  }
});
