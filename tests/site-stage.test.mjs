import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStage, resolveStage, resolveDraftPages, STAGES, PREVIEW_BRANCH } from '../src/lib/site-stage.js';
import { CMS_SANDBOX_ORIGIN } from '../server/cms-oauth.js';

test('parseStage: lipsa, gol sau production => production', () => {
  assert.equal(parseStage(undefined), 'production');
  assert.equal(parseStage(''), 'production');
  assert.equal(parseStage('production'), 'production');
});

test('parseStage: preview => preview', () => {
  assert.equal(parseStage('preview'), 'preview');
});

test('parseStage: orice altceva arunca (fail-closed), fara a afisa valoarea', () => {
  for (const bad of ['weird', 'Preview', 'PRODUCTION', ' preview', 'preview ', 'staging', '0', 'null', ' ']) {
    assert.throws(() => parseStage(bad), /PUBLIC_SITE_STAGE/, JSON.stringify(bad));
  }
  try {
    parseStage('secret-looking-value');
  } catch (error) {
    assert.ok(!error.message.includes('secret-looking-value'));
    for (const stage of STAGES) assert.ok(error.message.includes(stage));
  }
});

test('coerenta: PREVIEW_BRANCH, backend.branch din config.yml si originea editorului (proiectul Pages ai17hub-cms)', () => {
  const config = readFileSync(new URL('../cms/admin/config.yml', import.meta.url), 'utf8');
  const backendBranch = /^\s+branch:\s*(\S+)\s*$/m.exec(config)?.[1];
  const baseUrl = /^\s+base_url:\s*(\S+)\s*$/m.exec(config)?.[1];
  assert.equal(PREVIEW_BRANCH, 'cms-sandbox');
  assert.equal(backendBranch, 'cms-sandbox');
  assert.equal(backendBranch, PREVIEW_BRANCH);
  // Subdomeniul e numele proiectului Pages, nu al branch-ului.
  assert.equal(new URL(CMS_SANDBOX_ORIGIN).host, 'ai17hub-cms.pages.dev');
  assert.equal(baseUrl, CMS_SANDBOX_ORIGIN);
});

// Toate combinatiile: PUBLIC_SITE_STAGE x CF_PAGES_BRANCH.
const EXPLICIT = ['production', 'preview', '', undefined, 'weird'];
const BRANCHES = ['cms-sandbox', 'main', 'feat/x', undefined, 'cms-sandbox-2', 'CMS-SANDBOX'];

/** Rezultatul asteptat, scris independent de implementare. */
function expected(explicit, branch) {
  if (explicit === 'weird') return 'throws';
  if (explicit === 'production') return 'production';
  if (explicit === 'preview') return 'preview';
  return branch === 'cms-sandbox' ? 'preview' : 'production';
}

for (const explicit of EXPLICIT) {
  for (const branch of BRANCHES) {
    test(`resolveStage: PUBLIC_SITE_STAGE=${JSON.stringify(explicit)} x CF_PAGES_BRANCH=${JSON.stringify(branch)}`, () => {
      const env = {};
      if (explicit !== undefined) env.PUBLIC_SITE_STAGE = explicit;
      if (branch !== undefined) env.CF_PAGES_BRANCH = branch;
      const want = expected(explicit, branch);
      if (want === 'throws') {
        assert.throws(() => resolveStage(env), (error) => /PUBLIC_SITE_STAGE/.test(error.message) && !error.message.includes('weird'));
      } else {
        assert.equal(resolveStage(env), want);
      }
    });
  }
}

test('resolveStage: env lipsa sau gol => production; nu citeste alte variabile', () => {
  assert.equal(resolveStage(undefined), 'production');
  assert.equal(resolveStage(null), 'production');
  assert.equal(resolveStage({}), 'production');
  assert.equal(resolveStage({ CF_PAGES: '1', GITHUB_REF_NAME: 'cms-sandbox' }), 'production');
});

// resolveDraftPages: fail-closed; matricea completa, rezultatul scris independent de implementare.
const CASES = [
  // [env, rezultat asteptat: true | false | 'throws']
  [undefined, false],
  [null, false],
  [{}, false, 'build local, fara variabile CF_*'],
  [{ CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }, false, 'productie Pages'],
  [{ CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' }, true, 'preview Pages feat/*'],
  [{ CF_PAGES: '1', CF_PAGES_BRANCH: 'cms-sandbox' }, true, 'sandbox CMS'],
  [{ CF_PAGES_BRANCH: 'feat/x' }, false, 'CF_PAGES lipsa cu branch setat'],
  [{ CF_PAGES: '0', CF_PAGES_BRANCH: 'feat/x' }, false, 'CF_PAGES != 1'],
  [{ CF_PAGES: '1' }, false, 'branch lipsa'],
  [{ CF_PAGES: '1', CF_PAGES_BRANCH: '' }, false, 'branch gol'],
  [{ CF_PAGES_BRANCH: 'cms-sandbox' }, true, 'etapa preview din branch, chiar fara CF_PAGES'],
  [{ PUBLIC_SITE_STAGE: 'preview' }, true, 'etapa preview explicita'],
  [{ AI17_DRAFT_PAGES: '1' }, true, 'flag 1 local'],
  [{ AI17_DRAFT_PAGES: '1', CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' }, true],
  [{ AI17_DRAFT_PAGES: '1', CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }, 'throws', 'flag 1 pe productie'],
  [{ AI17_DRAFT_PAGES: '0' }, false],
  [{ AI17_DRAFT_PAGES: '0', CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' }, false, 'flag 0 bate deductia'],
  [{ AI17_DRAFT_PAGES: '0', CF_PAGES: '1', CF_PAGES_BRANCH: 'cms-sandbox' }, false],
  [{ AI17_DRAFT_PAGES: '0', CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }, false],
  [{ AI17_DRAFT_PAGES: '' }, false, 'flag gol => deductie'],
  [{ AI17_DRAFT_PAGES: '', CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' }, true],
  [{ AI17_DRAFT_PAGES: '', CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }, false],
  [{ AI17_DRAFT_PAGES: 'true' }, 'throws', 'valoare necunoscuta'],
  [{ AI17_DRAFT_PAGES: 'yes', CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' }, 'throws'],
  [{ AI17_DRAFT_PAGES: ' 1' }, 'throws'],
  [{ AI17_DRAFT_PAGES: '01' }, 'throws'],
  [{ AI17_DRAFT_PAGES: ' ' }, 'throws'],
];

for (const [env, want, label] of CASES) {
  test(`resolveDraftPages: ${JSON.stringify(env)}${label ? ` (${label})` : ''} => ${want}`, () => {
    if (want === 'throws') {
      assert.throws(() => resolveDraftPages(env), /AI17_DRAFT_PAGES/);
    } else {
      assert.equal(resolveDraftPages(env), want);
    }
  });
}

test('resolveDraftPages: erorile nu afiseaza valoarea primita', () => {
  for (const env of [{ AI17_DRAFT_PAGES: 'secret-looking-value' }, { AI17_DRAFT_PAGES: '1', CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }]) {
    try {
      resolveDraftPages(env);
      assert.fail('trebuia sa arunce');
    } catch (error) {
      assert.ok(!error.message.includes('secret-looking-value'));
    }
  }
});
