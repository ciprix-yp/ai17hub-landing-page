// Teste de build pentru paginile `preview` (Incubare, Spații). NU are sufixul .test.mjs: e importat din
// capture-form.test.mjs, ca toate build-urile `astro build` să ruleze în serie, în același proces. Se poate rula și
// singur: `node --test tests/drafts-build.mjs`.
//
// (a) build de producție implicit (mediu curat, fără CF_*, fără flag, ca `publica2.sh`): paginile lipsesc, nu apar în
//     sitemap, în href-uri, în JSON-LD sau în llms.txt, iar `check:deploy` trece;
// (b) build cu drafts (preview Pages non-main, apoi flag local): paginile există în RO și EN, `noindex` + marcaj, fără
//     canonical/hreflang, ies din sitemap, `_headers` are X-Robots-Tag, `check:deploy` pică pe acel dist;
// (c) AI17_DRAFT_PAGES=1 pe producția Pages (main) pică la guard-build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, textFiles } from './legal-build.mjs';
import { attrValues, duplicateIds, htmlSecurityProblems } from './html-helpers.mjs';
import { ROUTES, ROUTE_KEYS, ROUTE_LANGS } from '../src/i18n/routes.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Cheie Turnstile falsă, nevidă și diferită de cheia de test Cloudflare (`check:deploy` o cere în dist).
const FAKE_KEY = '0x4AAAAAAAfake-site-key-for-tests';

/** Rutele statice cu o stare dată, ca adrese (RO și EN). */
const pathsWith = (predicate) =>
  ROUTE_KEYS.flatMap((key) => ROUTE_LANGS.map((lang) => ROUTES[key][lang]))
    .filter((v) => predicate(v.status) && !v.path.includes('{slug}'))
    .map((v) => v.path);
const PREVIEW_PATHS = pathsWith((s) => s === 'preview');
const NON_LIVE_PATHS = pathsWith((s) => s !== 'live');
/** Fișierele HTML ale paginilor `preview`, în dist. */
const PREVIEW_FILES = PREVIEW_PATHS.map((p) => `${p.replace(/^\/|\/$/g, '')}/index.html`);

const buildWith = (extraEnv) => build({ real: true, extraEnv: { PUBLIC_TURNSTILE_SITE_KEY: FAKE_KEY, ...extraEnv } });

/** `check:deploy` pe un dist, ca în procedura de publicare (mediu curat, cu cheia falsă). */
function checkDeploy(dir) {
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check-deploy.mjs')], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, DIST_DIR: dir, PUBLIC_TURNSTILE_SITE_KEY: FAKE_KEY },
    encoding: 'utf8',
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

const htmlFiles = (dir) => textFiles(dir).filter((p) => p.endsWith('.html'));
const rel = (dir, p) => p.slice(dir.length + 1);
const sitemapLocs = (dir) =>
  readdirSync(dir)
    .filter((n) => /^sitemap.*\.xml$/.test(n))
    .flatMap((n) => [...readFileSync(join(dir, n), 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]));
const urlPath = (value) => value.split('#')[0].split('?')[0];

test('producție implicită (mediu curat, fără CF_* și fără flag): fără paginile preview, check:deploy trece', { timeout: 300_000 }, () => {
  assert.ok(PREVIEW_PATHS.length >= 4, 'harta are rute preview');
  const r = buildWith({});
  try {
    assert.equal(r.status, 0, r.output);
    // Nicio pagină preview nu există în dist.
    for (const file of PREVIEW_FILES) assert.ok(!existsSync(join(r.dir, file)), `${file} nu trebuie să existe în producție`);
    for (const dirName of ['incubare', 'spatii', 'en/incubation', 'en/spaces']) assert.ok(!existsSync(join(r.dir, dirName)), `${dirName}/ nu trebuie să existe`);
    // Sitemap: doar rute live.
    const locs = sitemapLocs(r.dir);
    assert.ok(locs.length > 0);
    for (const loc of locs) assert.ok(!NON_LIVE_PATHS.includes(new URL(loc).pathname), `sitemap conține o rută ne-live: ${loc}`);
    // Niciun href, nicio mențiune JSON-LD spre paginile preview, pe nicio pagină.
    for (const file of htmlFiles(r.dir)) {
      const html = readFileSync(file, 'utf8');
      for (const href of attrValues(html, 'href')) {
        assert.ok(!PREVIEW_PATHS.includes(urlPath(href)), `${rel(r.dir, file)}: href spre o pagină preview (${href})`);
      }
      assert.ok(!html.includes('ai17-route-status'), `${rel(r.dir, file)}: marcaj preview în producție`);
      for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        for (const p of PREVIEW_PATHS) assert.ok(!m[1].includes(p), `${rel(r.dir, file)}: JSON-LD menționează ${p}`);
      }
    }
    // llms.txt (din public/): nicio adresă a unei rute ne-live.
    const llms = readFileSync(join(r.dir, 'llms.txt'), 'utf8');
    for (const p of NON_LIVE_PATHS) assert.ok(!llms.includes(`https://ai17hub.ro${p}`), `llms.txt conține ${p}`);
    // _headers neschimbat (fără noindex) și artefactul trece garda de deploy.
    assert.ok(!/X-Robots-Tag/i.test(readFileSync(join(r.dir, '_headers'), 'utf8')));
    const deploy = checkDeploy(r.dir);
    assert.equal(deploy.code, 0, deploy.out);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

/** Verificările comune pe un dist cu drafts. */
function assertDraftDist(dir) {
  for (const file of PREVIEW_FILES) {
    const html = readFileSync(join(dir, file), 'utf8');
    assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, `${file}: un singur H1`);
    assert.match(html, /<meta name="robots" content="noindex">/, `${file}: noindex`);
    assert.match(html, /<meta name="ai17-route-status" content="preview">/, `${file}: marcajul de stare`);
    assert.ok(!/<link[^>]*rel="canonical"/.test(html), `${file}: fără canonical`);
    assert.ok(!/<link[^>]*rel="alternate"/.test(html), `${file}: fără hreflang`);
    assert.ok(!html.includes('og:locale:alternate'), `${file}: fără og:locale:alternate`);
    assert.ok(htmlSecurityProblems(html, file).length === 0, `${file}: probleme de securitate`);
    assert.deepEqual(duplicateIds(html), [], `${file}: id-uri duplicate`);
  }
  // Comutatorul de limbă duce la perechea preview, nu la altă pagină.
  assert.ok(attrValues(readFileSync(join(dir, 'incubare/index.html'), 'utf8'), 'href').includes('/en/incubation/'));
  assert.ok(attrValues(readFileSync(join(dir, 'en/spaces/index.html'), 'utf8'), 'href').includes('/spatii/'));
  // Sitemap fără ele; antet noindex, exact o dată.
  for (const loc of sitemapLocs(dir)) assert.ok(!NON_LIVE_PATHS.includes(new URL(loc).pathname), `sitemap: ${loc}`);
  const headers = readFileSync(join(dir, '_headers'), 'utf8');
  assert.match(headers, /^\/\*\n {2}X-Robots-Tag: noindex, nofollow$/m);
  assert.equal(headers.match(/X-Robots-Tag/gi).length, 1, 'antetul apare exact o dată');
  // Paginile live nu trimit spre ele, nici cu drafts.
  for (const file of htmlFiles(dir).filter((p) => !PREVIEW_FILES.includes(rel(dir, p)))) {
    for (const href of attrValues(readFileSync(file, 'utf8'), 'href')) {
      assert.ok(!PREVIEW_PATHS.includes(urlPath(href)), `${rel(dir, file)}: pagină live cu link spre o pagină preview (${href})`);
    }
  }
  // Garda de deploy pică pe un astfel de dist, chiar cu mediu curat.
  const deploy = checkDeploy(dir);
  assert.equal(deploy.code, 1, deploy.out);
  // Prima plasă care prinde: antetul noindex din _headers; urmează paginile preview și marcajul (acoperite în check-deploy.test.mjs).
  assert.match(deploy.out, /X-Robots-Tag|nu sunt live/);
}

test('drafts pe preview Pages (CF_PAGES=1, branch feat/x): paginile există în RO și EN, noindex, fără canonical/hreflang; check:deploy pică', { timeout: 300_000 }, () => {
  const r = buildWith({ CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' });
  try {
    assert.equal(r.status, 0, r.output);
    for (const file of PREVIEW_FILES) assert.ok(existsSync(join(r.dir, file)), `${file} lipsește`);
    assertDraftDist(r.dir);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('drafts cu AI17_DRAFT_PAGES=1 (build local): aceleași pagini și aceleași garanții', { timeout: 300_000 }, () => {
  const r = buildWith({ AI17_DRAFT_PAGES: '1' });
  try {
    assert.equal(r.status, 0, r.output);
    for (const file of PREVIEW_FILES) assert.ok(existsSync(join(r.dir, file)), `${file} lipsește`);
    assertDraftDist(r.dir);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('AI17_DRAFT_PAGES=0 pe preview Pages oprește paginile; valoare necunoscută oprește build-ul fără a o afișa', { timeout: 300_000 }, () => {
  const off = buildWith({ CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x', AI17_DRAFT_PAGES: '0' });
  try {
    assert.equal(off.status, 0, off.output);
    for (const file of PREVIEW_FILES) assert.ok(!existsSync(join(off.dir, file)), `${file} nu trebuie să existe cu flag 0`);
  } finally {
    rmSync(off.dir, { recursive: true, force: true });
  }
  const bad = buildWith({ AI17_DRAFT_PAGES: 'weird-value' });
  try {
    assert.notEqual(bad.status, 0, 'build-ul trebuie să pice');
    assert.match(bad.output, /AI17_DRAFT_PAGES/);
    assert.ok(!bad.output.includes('weird-value'), 'nu afișează valoarea');
  } finally {
    rmSync(bad.dir, { recursive: true, force: true });
  }
});

test('AI17_DRAFT_PAGES=1 pe producția Pages (main) pică la guard-build, fără valoare în mesaj', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'guard-build.mjs')], {
    env: { PATH: process.env.PATH, CF_PAGES: '1', CF_PAGES_BRANCH: 'main', PUBLIC_TURNSTILE_SITE_KEY: FAKE_KEY, AI17_DRAFT_PAGES: '1' },
    encoding: 'utf8',
  });
  assert.equal(r.status, 1);
  assert.match(`${r.stdout}${r.stderr}`, /AI17_DRAFT_PAGES/);
  assert.match(`${r.stdout}${r.stderr}`, /Build oprit/);
});
