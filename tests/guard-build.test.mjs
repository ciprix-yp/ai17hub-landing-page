import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/guard-build.mjs', import.meta.url));
const TEST_KEY = '1x00000000000000000000AA';
const REAL_KEY = '0x4AAAAAAAfake-site-key-for-tests';

const run = (env) => {
  const r = spawnSync(process.execPath, [SCRIPT], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const prod = { CF_PAGES: '1', CF_PAGES_BRANCH: 'main' };

test('productie Cloudflare fara cheie => esec', () => {
  assert.equal(run(prod).code, 1);
  assert.equal(run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: '  ' }).code, 1);
});

test('productie Cloudflare cu cheia de test => esec', () => {
  assert.equal(run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: TEST_KEY }).code, 1);
});

test('productie Cloudflare cu cheie reala => ok', () => {
  assert.equal(run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }).code, 0);
});

test('local, CI GitHub, preview si alte branch-uri: nu face nimic', () => {
  assert.equal(run({}).code, 0, 'local fara cheie');
  assert.equal(run({ PUBLIC_TURNSTILE_SITE_KEY: TEST_KEY }).code, 0, 'local cu cheia de test');
  assert.equal(run({ CI: 'true', GITHUB_ACTIONS: 'true' }).code, 0, 'CI GitHub');
  assert.equal(run({ CF_PAGES: '1', CF_PAGES_BRANCH: 'fix/site-formular-gdpr' }).code, 0, 'preview, alt branch');
  assert.equal(run({ CF_PAGES: '0', CF_PAGES_BRANCH: 'main' }).code, 0, 'CF_PAGES != 1');
});

test('nu afiseaza valori de chei', () => {
  const r = run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: TEST_KEY });
  assert.ok(!r.out.includes(TEST_KEY));
});

test('PUBLIC_SITE_STAGE=preview pe productie Cloudflare => esec (chiar cu cheie reala)', () => {
  const r = run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, PUBLIC_SITE_STAGE: 'preview' });
  assert.equal(r.code, 1);
  assert.match(r.out, /PUBLIC_SITE_STAGE/);
  assert.ok(!r.out.includes(REAL_KEY));
});

test('valoare invalida pentru PUBLIC_SITE_STAGE => esec oriunde (local, CI, preview, productie)', () => {
  for (const env of [{}, { CI: 'true', GITHUB_ACTIONS: 'true' }, { CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' }, prod]) {
    const r = run({ ...env, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, PUBLIC_SITE_STAGE: 'weird' });
    assert.equal(r.code, 1, JSON.stringify(env));
    assert.match(r.out, /PUBLIC_SITE_STAGE/);
    assert.ok(!r.out.includes('weird'), 'nu afiseaza valoarea');
  }
});

test('PUBLIC_SITE_STAGE=preview pe preview Cloudflare sau local: trece', () => {
  assert.equal(run({ PUBLIC_SITE_STAGE: 'preview' }).code, 0, 'local');
  assert.equal(run({ CF_PAGES: '1', CF_PAGES_BRANCH: 'cms-preview', PUBLIC_SITE_STAGE: 'preview' }).code, 0, 'preview Pages');
});

test('productie normala (stage gol sau production) trece', () => {
  assert.equal(run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, PUBLIC_SITE_STAGE: '' }).code, 0);
  assert.equal(run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, PUBLIC_SITE_STAGE: 'production' }).code, 0);
});

// Etapa se deduce si din CF_PAGES_BRANCH (resolveStage): matricea completa pe Pages.
const BRANCHES = ['cms-sandbox', 'main', 'feat/x', undefined, 'cms-sandbox-2', 'CMS-SANDBOX'];
const withBranch = (branch, extra) => ({ CF_PAGES: '1', ...(branch === undefined ? {} : { CF_PAGES_BRANCH: branch }), PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, ...extra });

test('matrice: PUBLIC_SITE_STAGE necunoscut pica pe orice branch Pages, fara a afisa valoarea', () => {
  for (const branch of BRANCHES) {
    const r = run(withBranch(branch, { PUBLIC_SITE_STAGE: 'weird' }));
    assert.equal(r.code, 1, String(branch));
    assert.ok(!r.out.includes('weird'));
  }
});

test('matrice: pe main, preview explicit pica; production/gol/lipsa trec (cu cheie reala)', () => {
  assert.equal(run(withBranch('main', { PUBLIC_SITE_STAGE: 'preview' })).code, 1);
  for (const stage of ['production', '', undefined]) {
    assert.equal(run(withBranch('main', stage === undefined ? {} : { PUBLIC_SITE_STAGE: stage })).code, 0, JSON.stringify(stage));
  }
});

test('matrice: pe alte branch-uri (inclusiv cms-sandbox) garda nu cere cheie si nu opreste etapa valida', () => {
  for (const branch of BRANCHES.filter((b) => b !== 'main')) {
    for (const stage of ['production', 'preview', '', undefined]) {
      const env = { CF_PAGES: '1', ...(branch === undefined ? {} : { CF_PAGES_BRANCH: branch }), ...(stage === undefined ? {} : { PUBLIC_SITE_STAGE: stage }) };
      assert.equal(run(env).code, 0, `${branch} / ${JSON.stringify(stage)}`);
    }
  }
});

test('AI17_DRAFT_PAGES: valoare necunoscuta pica oriunde, fara a afisa valoarea', () => {
  for (const env of [{}, { CI: 'true' }, { CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' }, prod]) {
    const r = run({ ...env, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, AI17_DRAFT_PAGES: 'weird' });
    assert.equal(r.code, 1, JSON.stringify(env));
    assert.match(r.out, /AI17_DRAFT_PAGES/);
    assert.ok(!r.out.includes('weird'), 'nu afiseaza valoarea');
  }
});

test('AI17_DRAFT_PAGES=1 pe productia Pages (main) pica, cu mesaj fara valoare', () => {
  const r = run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, AI17_DRAFT_PAGES: '1' });
  assert.equal(r.code, 1);
  assert.match(r.out, /AI17_DRAFT_PAGES/);
  assert.match(r.out, /Build oprit/);
});

test('AI17_DRAFT_PAGES=1 pe preview Pages sau local trece; =0 si gol trec peste tot', () => {
  assert.equal(run({ CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x', AI17_DRAFT_PAGES: '1' }).code, 0, 'preview Pages');
  assert.equal(run({ AI17_DRAFT_PAGES: '1' }).code, 0, 'local');
  assert.equal(run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, AI17_DRAFT_PAGES: '0' }).code, 0, 'productie cu 0');
  assert.equal(run({ ...prod, PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, AI17_DRAFT_PAGES: '' }).code, 0, 'productie cu gol');
});

test('CF_PAGES_BRANCH=cms-sandbox fara PUBLIC_SITE_STAGE: preview, trece si fara cheie', () => {
  assert.equal(run({ CF_PAGES: '1', CF_PAGES_BRANCH: 'cms-sandbox' }).code, 0);
});
