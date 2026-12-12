// Teste de build pentru etapa PUBLIC_SITE_STAGE. NU are sufixul .test.mjs: e importat din capture-form.test.mjs,
// ca toate build-urile `astro build` sa ruleze in serie, in acelasi proces (doua build-uri paralele in acelasi cache
// dau esecuri aleatorii). Se poate rula si singur: `node --test tests/cms-stage-build.mjs`.
//
// Build-ul `preview` copiaza cms/admin/ si bundle-ul Decap in dist/admin/; copierea in sine e acoperita si cu
// directoare injectate in tests/cms-admin-integration.test.mjs. Aici: productie curata (si check:deploy trece),
// valoare invalida => build pica, preview trece cu editorul complet, iar check:deploy pica pe dist-ul de preview.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, textFiles } from './legal-build.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Build (campuri firmei completate cu valori de test) cu etapa data; apelantul sterge r.dir. */
const stageBuild = (stage) => build({ filled: true, extraEnv: { PUBLIC_SITE_STAGE: stage } });

test('build production (etapa implicita sau explicita): fara dist/admin si fara marcaje CMS', { timeout: 300_000 }, () => {
  for (const stage of ['', 'production']) {
    const r = stageBuild(stage);
    try {
      assert.equal(r.status, 0, r.output);
      assert.ok(!existsSync(join(r.dir, 'admin')), `dist/admin nu trebuie sa existe (stage=${JSON.stringify(stage)})`);
      for (const p of textFiles(r.dir)) {
        const text = readFileSync(p, 'utf8');
        assert.ok(!/decap-cms|\/api\/cms|cms\/admin/.test(text), `${p}: marcaj CMS in productie`);
      }
      assertPublicIndexing(r.dir, `stage=${JSON.stringify(stage)}`);
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  }
});

test('build cu PUBLIC_SITE_STAGE necunoscut pica, fara dist', { timeout: 300_000 }, () => {
  const r = stageBuild('weird');
  try {
    assert.notEqual(r.status, 0, 'build-ul trebuie sa pice');
    assert.match(r.output, /PUBLIC_SITE_STAGE/);
    assert.ok(!r.output.includes('weird'), 'nu afiseaza valoarea');
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

/** Continutul dist/admin/ e complet (fisierele din cms/admin/ oglindite intocmai + bundle-ul Decap). */
function assertAdminComplete(dir) {
  const admin = join(dir, 'admin');
  const source = join(ROOT, 'cms', 'admin');
  for (const name of ['config.yml', 'index.html', 'validare.js', 'widgets.js']) {
    assert.equal(readFileSync(join(admin, name), 'utf8'), readFileSync(join(source, name), 'utf8'), name);
  }
  assert.ok(existsSync(join(admin, 'decap', 'decap-cms.js')), 'decap-cms.js');
  assertNoindex(dir);
}

/** Sandbox-ul (preview) nu se indexeaza: X-Robots-Tag exact o data, robots.txt neschimbat (Disallow ar ascunde antetul). */
function assertNoindex(dir) {
  const headers = readFileSync(join(dir, '_headers'), 'utf8');
  assert.match(headers, /^\/\*\n {2}X-Robots-Tag: noindex, nofollow$/m, '_headers: X-Robots-Tag noindex');
  assert.equal(headers.match(/X-Robots-Tag/gi).length, 1, 'antetul apare exact o data');
  assert.ok(headers.startsWith(readFileSync(join(ROOT, 'public', '_headers'), 'utf8')), 'regulile din public/_headers raman intacte, blocul noindex vine la sfarsit');
  assert.equal(readFileSync(join(dir, 'robots.txt'), 'utf8'), readFileSync(join(ROOT, 'public', 'robots.txt'), 'utf8'), 'robots.txt neschimbat pe preview');
}

/** Productia si orice build care nu e pe `cms-sandbox` (de ex. `main`, `feat/x`): _headers si robots.txt exact cele din public/, fara noindex. */
function assertPublicIndexing(dir, label) {
  assert.equal(readFileSync(join(dir, '_headers'), 'utf8'), readFileSync(join(ROOT, 'public', '_headers'), 'utf8'), `_headers neschimbat (${label})`);
  assert.ok(!/X-Robots-Tag/i.test(readFileSync(join(dir, '_headers'), 'utf8')), `fara X-Robots-Tag (${label})`);
  assert.equal(readFileSync(join(dir, 'robots.txt'), 'utf8'), readFileSync(join(ROOT, 'public', 'robots.txt'), 'utf8'), `robots.txt neschimbat (${label})`);
}

/** Fara dist/admin si fara marcaje CMS in fisierele text. */
function assertNoCms(dir, label) {
  assert.ok(!existsSync(join(dir, 'admin')), `dist/admin nu trebuie sa existe (${label})`);
  for (const p of textFiles(dir)) {
    assert.ok(!/decap-cms|\/api\/cms|cms\/admin/.test(readFileSync(p, 'utf8')), `${p}: marcaj CMS (${label})`);
  }
  assertPublicIndexing(dir, label);
}

// Etapa dedusa din CF_PAGES_BRANCH (fara PUBLIC_SITE_STAGE), ca pe Cloudflare Pages: build() nu mosteneste
// PUBLIC_SITE_STAGE / CF_PAGES_BRANCH din procesul parinte, ele vin doar din extraEnv.
test('build cu CF_PAGES_BRANCH=cms-sandbox (fara PUBLIC_SITE_STAGE): dist/admin prezent si complet', { timeout: 300_000 }, () => {
  const r = build({ filled: true, extraEnv: { CF_PAGES_BRANCH: 'cms-sandbox' } });
  try {
    assert.equal(r.status, 0, r.output);
    assertAdminComplete(r.dir);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('build cu CF_PAGES_BRANCH=main, alt branch sau cms-sandbox-2 (fara PUBLIC_SITE_STAGE): fara admin si fara marcaje CMS', { timeout: 300_000 }, () => {
  for (const branch of ['main', 'feat/x', 'cms-sandbox-2']) {
    const r = build({ filled: true, extraEnv: { CF_PAGES_BRANCH: branch } });
    try {
      assert.equal(r.status, 0, r.output);
      assertNoCms(r.dir, branch);
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  }
});

test('build cu PUBLIC_SITE_STAGE=production explicit pe CF_PAGES_BRANCH=cms-sandbox: fara admin', { timeout: 300_000 }, () => {
  const r = build({ filled: true, extraEnv: { CF_PAGES_BRANCH: 'cms-sandbox', PUBLIC_SITE_STAGE: 'production' } });
  try {
    assert.equal(r.status, 0, r.output);
    assertNoCms(r.dir, 'production explicit pe cms-sandbox');
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

// Build-uri cu valorile reale din src/lib/firm.js si o cheie Turnstile "reala" (nu cea de test), ca sa poata fi
// verificate cu `pnpm check:deploy` (DIST_DIR = dist-ul de test).
const REAL_KEY = '0x4AAAAAAAfake-site-key-for-tests';
const realBuild = (stage) => build({ real: true, extraEnv: { PUBLIC_SITE_STAGE: stage, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY } });
/** Ruleaza check:deploy (din radacina repo-ului) pe un dist dat, fara PUBLIC_SITE_STAGE in mediu. */
function checkDeploy(distDir) {
  const env = { ...process.env, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, DIST_DIR: distDir };
  for (const k of Object.keys(env)) if (k.startsWith('FIRM_') || k === 'AI17_FIRM_TEST' || k === 'PUBLIC_SITE_STAGE' || k === 'CF_PAGES_BRANCH') delete env[k];
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check-deploy.mjs')], { cwd: ROOT, env, encoding: 'utf8' });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
}

test('build production real: fara dist/admin, iar check:deploy trece', { timeout: 300_000 }, () => {
  const r = realBuild('');
  try {
    assert.equal(r.status, 0, r.output);
    assert.ok(!existsSync(join(r.dir, 'admin')), 'dist/admin nu trebuie sa existe in productie');
    assertPublicIndexing(r.dir, 'production real');
    const check = checkDeploy(r.dir);
    assert.equal(check.status, 0, check.output);
    assert.match(check.output, /check:deploy: ok/);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('build preview: editorul complet in dist/admin, iar check:deploy pica pe el', { timeout: 300_000 }, () => {
  const r = realBuild('preview');
  try {
    assert.equal(r.status, 0, r.output);
    assertNoindex(r.dir);
    const admin = join(r.dir, 'admin');
    // Fisierele din cms/admin/ (index.html, config.yml, validare.js, widgets.js) sunt oglindite intocmai.
    const source = join(ROOT, 'cms', 'admin');
    const names = readdirSync(source).sort();
    assert.deepEqual(names, ['config.yml', 'index.html', 'validare.js', 'widgets.js']);
    for (const name of names) assert.equal(readFileSync(join(admin, name), 'utf8'), readFileSync(join(source, name), 'utf8'), name);
    // Bundle-ul Decap: intrarea, chunk-urile, fara .map; fiecare fisier sub limita Pages (25 MiB).
    const decap = join(admin, 'decap');
    const files = readdirSync(decap);
    assert.ok(files.includes('decap-cms.js'));
    assert.ok(files.some((f) => /^\d+\.decap-cms\.js$/.test(f)), 'chunk-uri');
    assert.ok(!files.some((f) => f.endsWith('.map')), 'fara .map');
    for (const f of files) assert.ok(statSync(join(decap, f)).size < 25 * 1024 * 1024, `${f} >= 25 MiB`);
    // check:deploy opreste artefactul de preview.
    const check = checkDeploy(r.dir);
    assert.notEqual(check.status, 0, 'check:deploy trebuie sa pice pe un dist de preview');
    assert.match(check.output, /editorul CMS|dist\/admin|\badmin\b/);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});
