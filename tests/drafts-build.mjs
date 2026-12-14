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
    // Producția nu lasă fișiere .css/.js nereferite în dist/_astro (generic, nu după nume), iar paginile nu referă fișiere
    // inexistente. Un fișier referit al unei pagini live nu poate fi șters de hook.
    const assetsText = [...htmlFiles(r.dir), ...textFiles(r.dir).filter((p) => /\.(?:css|js)$/.test(p))].map((p) => [p, readFileSync(p, 'utf8')]);
    for (const name of readdirSync(join(r.dir, '_astro')).filter((n) => /\.(?:css|js)$/.test(n))) {
      assert.ok(assetsText.some(([p, text]) => !p.endsWith(`/_astro/${name}`) && text.includes(name)), `dist/_astro/${name}: fișier .css/.js nereferit`);
    }
    for (const file of htmlFiles(r.dir)) {
      const html = readFileSync(file, 'utf8');
      for (const asset of attrValues(html, 'href').concat(attrValues(html, 'src')).filter((u) => u.startsWith('/_astro/'))) {
        assert.ok(existsSync(join(r.dir, asset.split('?')[0])), `${rel(r.dir, file)}: referă un fișier inexistent (${asset})`);
      }
    }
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

const jsonLdNodes = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const gapCount = (html) => (html.match(/\[(?:de completat|to be completed)\]/g) ?? []).length;
// Rute care nu se construiesc (încă): niciun link spre ele din paginile noi.
const UNBUILT_HREF = /^(?:\/en)?\/(?:contact|inchiriere-sali|venue-rental|digital-lab|parteneri|partners)(?:\/|$)/;

/** Pagina Incubare (RO și EN) într-un dist cu drafts. */
function assertIncubationPages(dir) {
  const gaps = {};
  for (const [file, lang] of [['incubare/index.html', 'ro'], ['en/incubation/index.html', 'en']]) {
    const html = readFileSync(join(dir, file), 'utf8');
    const path = lang === 'ro' ? '/incubare/' : '/en/incubation/';
    assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, `${file}: un singur H1`);
    assert.ok(!/<form[\s>]/.test(html), `${file}: pagina nu are <form> (formularul vine în pasul 3)`);
    assert.ok(!/\[\[|\{\{/.test(html), `${file}: marcaj intern ([[ sau {{) în pagină`);
    // Tabelul pachetelor: caption, 4 rânduri de pachet, antete de rând.
    const table = /<table[\s\S]*?<\/table>/.exec(html)?.[0] ?? '';
    assert.match(table, /<caption[\s>]/, `${file}: tabelul are <caption>`);
    assert.equal((table.match(/<th scope="row"/g) ?? []).length, 4, `${file}: 4 rânduri de pachet`);
    assert.equal((table.match(/<th scope="col"/g) ?? []).length, 4, `${file}: 4 antete de coloană`);
    // Imagini: alt nevid și legendă „Randare” / „Foto” pe fiecare figură.
    const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
    assert.ok(imgs.length >= 3, `${file}: imaginile paginii`);
    for (const img of imgs) {
      if (img.includes('nav-logo') || img.includes('/logo')) continue;
      assert.match(img, /\balt="[^"]{10,}"/, `${file}: <img> fără alt nevid: ${img.slice(0, 80)}`);
    }
    const label = lang === 'ro' ? /Randare|Foto/ : /Rendering|Photo/;
    for (const fig of html.matchAll(/<figure\b[\s\S]*?<\/figure>/g)) assert.match(fig[0], new RegExp(`<figcaption[^>]*>(?:${label.source})`), `${file}: figură fără legendă`);
    // JSON-LD: BreadcrumbList, Service cu @id al paginii, un singur Offer (200 EUR), furnizor prezent pe aceeași pagină.
    const nodes = jsonLdNodes(html);
    const crumbs = nodes.find((n) => n['@type'] === 'BreadcrumbList');
    assert.equal(crumbs?.itemListElement.length, 2, `${file}: BreadcrumbList`);
    assert.equal(crumbs.itemListElement[1].item, `https://ai17hub.ro${path}`);
    const svc = nodes.find((n) => n['@type'] === 'Service');
    assert.equal(svc?.['@id'], `https://ai17hub.ro${path}#service`, `${file}: @id Service`);
    assert.ok(nodes.some((n) => n['@type'] === 'LocalBusiness' && n['@id'] === svc.provider['@id']), `${file}: provider fără nod LocalBusiness pe pagină`);
    assert.equal(svc.offers.length, 1, `${file}: exact un Offer`);
    assert.equal(svc.offers[0].priceSpecification.price, 200);
    assert.equal(svc.offers[0].priceSpecification.priceCurrency, 'EUR');
    assert.equal(svc.offers[0].priceSpecification.valueAddedTaxIncluded, false);
    // Linkuri: niciun href spre rute ne-construite.
    for (const href of attrValues(html, 'href')) assert.ok(!UNBUILT_HREF.test(urlPath(href)), `${file}: href spre o rută ne-construită (${href})`);
    gaps[lang] = gapCount(html);
  }
  assert.equal(gaps.ro, gaps.en, 'același număr de marcaje de completat în RO și EN');
  assert.ok(gaps.ro > 0, 'marcajele de completat rămân vizibile în pagină');
  // Paginile live nu duc spre Incubare.
  for (const file of ['index.html', 'en/index.html']) {
    for (const href of attrValues(readFileSync(join(dir, file), 'utf8'), 'href')) {
      assert.ok(!/\/(?:incubare|incubation)\/?$/.test(urlPath(href)), `${file}: link spre Incubare pe o pagină live (${href})`);
    }
  }
}

/** Pagina Spații (RO și EN) într-un dist cu drafts. */
function assertSpacesPages(dir) {
  const gaps = {};
  for (const [file, lang] of [['spatii/index.html', 'ro'], ['en/spaces/index.html', 'en']]) {
    const html = readFileSync(join(dir, file), 'utf8');
    const path = lang === 'ro' ? '/spatii/' : '/en/spaces/';
    assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, `${file}: un singur H1`);
    assert.ok(!/<form[\s>]/.test(html), `${file}: pagina nu are <form>`);
    assert.ok(!/\[\[|\{\{/.test(html), `${file}: marcaj intern ([[ sau {{) în pagină`);
    // Trei niveluri cu id unic; bara de ancore are exact aceste ținte (+ facilități), toate prezente în pagină.
    const ids = [...html.matchAll(/<section\b[^>]*\bid="([\w-]+)"/g)].map((m) => m[1]);
    for (const id of ['parter', 'supanta', 'mansarda', 'facilitati']) assert.equal(ids.filter((x) => x === id).length, 1, `${file}: secțiunea #${id} lipsește sau e dublată`);
    const bar = /<nav\b[^>]*id="spatii-ancore"[^>]*aria-label="[^"]+"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '';
    assert.ok(bar !== '', `${file}: bara de ancore (cu aria-label)`);
    const targets = [...bar.matchAll(/href="#([\w-]+)"/g)].map((m) => m[1]);
    assert.deepEqual(targets, ['parter', 'supanta', 'mansarda', 'facilitati'], `${file}: ținte ale barei de ancore`);
    for (const id of targets) assert.ok(ids.includes(id), `${file}: ținta #${id} nu există`);
    // Imagini: alt nevid, legendă pe fiecare figură; fotografia fațadei are data, randarea cu ferestre în arc nu e în hero.
    const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((i) => !i.includes('nav-logo') && !i.includes('/logo'));
    assert.ok(imgs.length >= 12, `${file}: imaginile paginii (${imgs.length})`);
    for (const img of imgs) assert.match(img, /\balt="[^"]{10,}"/, `${file}: <img> fără alt nevid: ${img.slice(0, 80)}`);
    const label = lang === 'ro' ? 'Randare|Foto, mai 2026' : 'Rendering|Photo, May 2026';
    const figures = [...html.matchAll(/<figure\b[\s\S]*?<\/figure>/g)].map((m) => m[0]);
    assert.equal(figures.length, imgs.length, `${file}: o figură pe imagine`);
    for (const fig of figures) assert.match(fig, new RegExp(`<figcaption[^>]*>(?:${label})</figcaption>`), `${file}: figură fără legendă corectă`);
    const header = /<header\b[\s\S]*?<\/header>/.exec(html.slice(html.indexOf('<main')))?.[0] ?? '';
    assert.match(header, new RegExp(`<figcaption[^>]*>${lang === 'ro' ? 'Foto, mai 2026' : 'Photo, May 2026'}</figcaption>`), `${file}: hero-ul e fotografia datată`);
    assert.ok(!/hub-exterior|render-02/.test(header), `${file}: randarea fațadei nu e imaginea principală`);
    // JSON-LD: doar firimitura paginii (în afara nodurilor comune ale site-ului).
    const nodes = jsonLdNodes(html);
    const crumbs = nodes.find((n) => n['@type'] === 'BreadcrumbList');
    assert.equal(crumbs?.itemListElement.length, 2, `${file}: BreadcrumbList`);
    assert.equal(crumbs.itemListElement[1].item, `https://ai17hub.ro${path}`);
    assert.ok(!nodes.some((n) => n['@type'] === 'Service' || n['@type'] === 'ImageObject' || 'amenityFeature' in n), `${file}: JSON-LD în plus`);
    // Linkuri: niciun href spre rute ne-construite.
    for (const href of attrValues(html, 'href')) assert.ok(!UNBUILT_HREF.test(urlPath(href)), `${file}: href spre o rută ne-construită (${href})`);
    gaps[lang] = gapCount(html);
  }
  assert.equal(gaps.ro, gaps.en, 'același număr de marcaje de completat în RO și EN');
  assert.ok(gaps.ro > 0, 'marcajele de completat rămân vizibile în pagină');
  // Paginile live nu duc spre Spații.
  for (const file of ['index.html', 'en/index.html']) {
    for (const href of attrValues(readFileSync(join(dir, file), 'utf8'), 'href')) {
      assert.ok(!/\/(?:spatii|spaces)\/?$/.test(urlPath(href)), `${file}: link spre Spații pe o pagină live (${href})`);
    }
  }
}

/** Verificările comune pe un dist cu drafts. */
function assertDraftDist(dir) {
  assertIncubationPages(dir);
  assertSpacesPages(dir);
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
