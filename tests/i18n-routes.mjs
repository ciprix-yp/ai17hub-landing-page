// Teste de build pentru versiunea engleză: rute /en/, hreflang, canonical, OG, sitemap, comutator, închiderea fără cod
// (PUBLIC_EN_ENABLED=0). NU are sufixul .test.mjs: e importat din capture-form.test.mjs, ca toate build-urile
// `astro build` să ruleze în serie (două build-uri paralele în același cache dau eșecuri aleatorii).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, read, openBuild, textFiles } from './legal-build.mjs';
import { decodeEntities } from './html-helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EN = JSON.parse(readFileSync(join(ROOT, 'src/i18n/en.json'), 'utf8'));
const RO = JSON.parse(readFileSync(join(ROOT, 'src/i18n/ro.json'), 'utf8'));

let closed;
after(() => {
  if (closed) rmSync(closed, { recursive: true, force: true });
});
function closedBuild() {
  if (!closed) {
    const r = build({ extraEnv: { PUBLIC_EN_ENABLED: '0' } });
    closed = r.dir;
    assert.equal(r.status, 0, r.output);
  }
  return closed;
}

const decode = decodeEntities; // o singură trecere: fără dublă decodare (&amp;lt; rămâne &lt;)
const attr = (tag, name) => {
  for (const m of tag.matchAll(/\s([\w:-]+)="([^"]*)"/g)) if (m[1] === name) return decode(m[2]);
  return undefined;
};
const tags = (html, re) => [...html.matchAll(re)].map((m) => m[0]);
const alternates = (html) =>
  Object.fromEntries(tags(html, /<link rel="alternate"[^>]*>/g).map((t) => [attr(t, 'hreflang'), attr(t, 'href')]));
const meta = (html, prop) => {
  return tags(html, /<meta [^>]*>/g)
    .filter((x) => attr(x, 'property') === prop || attr(x, 'name') === prop)
    .map((x) => attr(x, 'content'));
};
// Comutatorul de limbă: grupul cu aria-label „Select language” / „Selectează limba”.
const SWITCH = /<div class="flex items-center gap-1 font-sans text-xs font-semibold tracking-widest[^"]*" role="group"[^>]*>[\s\S]*?<\/div>/;

test('EN deschis: /en/ există, lang="en", titlul și descrierea din en.json', () => {
  const dir = openBuild();
  const html = read(dir, 'en/index.html');
  assert.match(html, /<html lang="en">/);
  assert.equal(decode(html.match(/<title>([^<]*)<\/title>/)[1]), EN['meta.title']);
  assert.deepEqual(meta(html, 'description'), [EN['meta.description']]);
  assert.deepEqual(meta(html, 'og:title'), [EN['meta.ogTitle']]);
  assert.deepEqual(meta(html, 'og:description'), [EN['meta.ogDescription']]);
  assert.deepEqual(meta(html, 'og:image:alt'), [EN['meta.ogImageAlt']]);
  assert.deepEqual(meta(html, 'twitter:title'), [EN['meta.title']]);
  assert.match(html, /<h1[\s\S]*?A hub for the Constanța/);
  assert.ok(!html.includes(RO['hero.ctaPrimary']), 'fără text românesc din hero în /en/');
});

test('EN deschis: canonical, hreflang reciproce, og:locale pe limbă', () => {
  const dir = openBuild();
  const ro = read(dir, 'index.html');
  const en = read(dir, 'en/index.html');
  const expected = { ro: 'https://ai17hub.ro/', en: 'https://ai17hub.ro/en/', 'x-default': 'https://ai17hub.ro/' };
  assert.deepEqual(alternates(ro), expected);
  assert.deepEqual(alternates(en), expected);
  assert.match(ro, /<html lang="ro">/);
  assert.match(ro, /<link rel="canonical" href="https:\/\/ai17hub\.ro\/"/);
  assert.match(en, /<link rel="canonical" href="https:\/\/ai17hub\.ro\/en\/"/);
  assert.deepEqual(meta(ro, 'og:url'), ['https://ai17hub.ro/']);
  assert.deepEqual(meta(en, 'og:url'), ['https://ai17hub.ro/en/']);
  assert.deepEqual(meta(en, 'og:locale'), ['en_US']);
  assert.deepEqual(meta(en, 'og:locale:alternate'), ['ro_RO']);
  assert.deepEqual(meta(ro, 'og:locale'), ['ro_RO']);
  assert.deepEqual(meta(ro, 'og:locale:alternate'), ['en_US']);
});

test('EN deschis: JSON-LD în limba paginii, cu aceeași structură', () => {
  const dir = openBuild();
  const ld = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const ro = ld(read(dir, 'index.html'));
  const en = ld(read(dir, 'en/index.html'));
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ro).sort());
  assert.equal(en.description, EN['meta.schemaDescription']);
  assert.equal(ro.description, RO['meta.schemaDescription']);
  assert.equal(en.url, 'https://ai17hub.ro/en/');
  assert.deepEqual(en.knowsLanguage, ['ro', 'en']);
  assert.deepEqual(ro.knowsLanguage, ['ro', 'en']);
  assert.equal(en['@id'], 'https://ai17hub.ro/#business');
  assert.equal(ro['@id'], en['@id']);
  assert.equal(en.address.addressLocality, 'Constanța');
});

test('JSON-LD: câmpuri noi în ambele limbi, fișiere reale, fără câmpuri neconfirmate, fără „<” în script', () => {
  const dir = openBuild();
  const raw = (html) => html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  for (const [page, lang, dict] of [['index.html', 'ro', RO], ['en/index.html', 'en', EN]]) {
    const payload = raw(read(dir, page));
    assert.ok(!payload.includes('<'), `${page}: „<” neescapat în JSON-LD`);
    const ld = JSON.parse(payload);
    assert.deepEqual(ld.alternateName, ['AI17 HUB', 'Avram Iancu 17']);
    assert.equal(ld.slogan, dict['hero.tagline']);
    assert.equal(ld.image, 'https://ai17hub.ro/og-image.jpg');
    assert.equal(ld.logo, 'https://ai17hub.ro/logo.jpg');
    assert.ok(Array.isArray(ld.knowsAbout) && ld.knowsAbout.length === 5, `${lang}: knowsAbout`);
    for (const forbidden of ['areaServed', 'sameAs', 'geo', 'openingHours', 'makesOffer']) {
      assert.ok(!(forbidden in ld), `${page}: ${forbidden} nu e confirmat`);
    }
  }
  for (const file of ['og-image.jpg', 'logo.jpg']) {
    assert.ok(existsSync(new URL(`../public/${file}`, import.meta.url)), `public/${file} lipsește`);
  }
});

test('llms.txt: fără {{, linkurile duc la pagini existente în dist, cifrele se regăsesc pe site', () => {
  const dir = openBuild();
  const llms = read(dir, 'llms.txt');
  assert.ok(!llms.includes('{{'), 'marcaj nefolosit în llms.txt');
  const urls = [...llms.matchAll(/https:\/\/ai17hub\.ro[^\s),]*/g)].map((m) => m[0]);
  assert.ok(urls.length >= 4, 'prea puține linkuri');
  for (const url of urls) {
    const [path, hash] = url.slice('https://ai17hub.ro'.length).split('#');
    assert.ok(path.endsWith('/'), `${url}: calea trebuie să se termine cu /`);
    assert.ok(existsSync(join(dir, path, 'index.html')), `${url}: pagina nu există în dist`);
    if (hash) assert.ok(read(dir, join(path, 'index.html')).includes(`id="${hash}"`), `${url}: ancora lipsește`);
  }
  const copy = Object.values(EN).join('\n');
  const enHtml = read(dir, 'en/index.html');
  for (const figure of ['1906', '€200', '36', '60', '65–100']) {
    assert.ok(llms.includes(figure), `llms.txt nu conține ${figure}`);
    assert.ok(copy.includes(figure), `${figure} nu se regăsește în en.json`);
  }
  // 1,500 m² vine din StatsBar (cifra e formatată la randare).
  assert.ok(llms.includes('1,500 m²') && enHtml.includes('1,500'), '1,500 lipsește din llms.txt sau din pagina EN');
  assert.ok(llms.includes('office@ai17hub.ro') && enHtml.includes('office@ai17hub.ro'));
  // Pagina Evenimente: cele trei premii, cu numele exacte din arhivă; fără „Grand Award” și fără cifra fără sursă.
  for (const name of ['Office & Mixed-Use Award', 'IMPACT AWARD – Sustainable Construction Award', 'SHARE Architecture Awards 2026']) {
    assert.ok(llms.includes(name), `llms.txt nu pomenește „${name}”`);
  }
  assert.ok(llms.includes('SHARE Architecture Awards 2026 (winner, Office, Civic and Community, Commercial and Production category'), 'SHARE apare ca premiu câștigat');
  assert.ok(!/finalist|nominat/i.test(llms.split('proiectele-finaliste').join('')), 'llms.txt: „finalist” sau „nomination”');
  assert.ok(!/Grand Award/i.test(llms) && !/40\s*%/.test(llms), 'llms.txt: „Grand Award” sau „40%”');
});

test('EN deschis: comutatorul de limbă în ambele pagini, cu hreflang/lang/aria în limba țintă', () => {
  const dir = openBuild();
  const ro = read(dir, 'index.html').match(SWITCH)?.[0];
  const en = read(dir, 'en/index.html').match(SWITCH)?.[0];
  assert.ok(ro && en, 'comutatorul lipsește');
  const roLink = tags(ro, /<a [^>]*>/g);
  assert.equal(roLink.length, 1);
  assert.equal(attr(roLink[0], 'href'), '/en/');
  assert.equal(attr(roLink[0], 'hreflang'), 'en');
  assert.equal(attr(roLink[0], 'lang'), 'en');
  assert.equal(attr(roLink[0], 'aria-label'), RO['nav.langSwitchAria']);
  assert.match(ro, /<span[^>]*aria-current="true"[^>]*>RO<\/span>/);
  const enLink = tags(en, /<a [^>]*>/g);
  assert.equal(enLink.length, 1);
  assert.equal(attr(enLink[0], 'href'), '/');
  assert.equal(attr(enLink[0], 'hreflang'), 'ro');
  assert.equal(attr(enLink[0], 'lang'), 'ro');
  assert.equal(attr(enLink[0], 'aria-label'), EN['nav.langSwitchAria']);
  assert.match(en, /<span[^>]*aria-current="true"[^>]*>EN<\/span>/);
  // vizibil și pe telefon: fără `hidden`
  assert.ok(!/class="[^"]*\bhidden\b/.test(ro) && !/class="[^"]*\bhidden\b/.test(en));
});

test('EN deschis: pagina 404 engleză e fișierul en/404.html (nu en/404/index.html), noindex, fără hreflang', () => {
  const dir = openBuild();
  assert.ok(existsSync(join(dir, 'en/404.html')));
  assert.ok(!existsSync(join(dir, 'en/404')), 'directorul en/404 trebuie să dispară');
  const html = read(dir, 'en/404.html');
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<meta name="robots" content="noindex"/);
  assert.ok(!html.includes('rel="alternate"'), 'fără <link rel="alternate"> (hreflang din linkurile legale e altceva)');
  assert.equal(decode(html.match(/<title>([^<]*)<\/title>/)[1]), EN['notFound.metaTitle']);
  assert.match(html, /<a href="\/en\/" class="btn-primary[^"]*">/);
  const ro404 = read(dir, '404.html');
  assert.match(ro404, /<html lang="ro">/);
  assert.ok(!ro404.includes('rel="alternate"'));
});

test('EN deschis: sitemap cu / și /en/ și alternate xhtml; fără 404', () => {
  const dir = openBuild();
  const xml = read(dir, 'sitemap-0.xml');
  assert.match(xml, /<loc>https:\/\/ai17hub\.ro\/<\/loc><xhtml:link rel="alternate" hreflang="ro" href="https:\/\/ai17hub\.ro\/"\/><xhtml:link rel="alternate" hreflang="en" href="https:\/\/ai17hub\.ro\/en\/"\/>/);
  assert.match(xml, /<loc>https:\/\/ai17hub\.ro\/en\/<\/loc>/);
  assert.ok(!xml.includes('404'));
  assert.match(readFileSync(join(ROOT, 'public/robots.txt'), 'utf8'), /^Sitemap: https:\/\/ai17hub\.ro\/sitemap-index\.xml$/m);
});

const anchors = (html) => tags(html, /<a [^>]*>[^<]*<\/a>/g);
// Comutatorul de limbă (grupul SWITCH) duce legitim la pagina din cealaltă limbă; verificările „fără link” îl scot.
const withoutSwitch = (html) => html.replace(SWITCH, '');
const anchorsTo = (html, path) => anchors(html).filter((t) => attr(t, 'href') === path);

test('EN deschis: din EN, confidențialitatea și cookies duc la paginile EN; termenii doar în română, cu „(in Romanian)” și hreflang="ro"', () => {
  const dir = openBuild();
  for (const page of ['en/index.html', 'en/404.html', 'en/legal/privacy/index.html', 'en/legal/cookies/index.html']) {
    const html = read(dir, page);
    for (const [path, label] of [['/en/legal/privacy/', 'Privacy Policy'], ['/en/legal/cookies/', 'Cookie Policy']]) {
      const a = anchorsTo(html, path);
      assert.ok(a.length > 0, `${page}: link către ${path}`);
      for (const t of a) {
        assert.equal(attr(t, 'hreflang'), undefined, `${page}: ${path} fără hreflang`);
        assert.ok(t.toLowerCase().includes(label.toLowerCase()) && !t.includes('(in Romanian)'), `${page}: ${path} fără marcaj`);
      }
    }
    const terms = anchorsTo(html, '/legal/termeni/');
    assert.ok(terms.length > 0, `${page}: link către termeni`);
    for (const t of terms) {
      assert.equal(attr(t, 'hreflang'), 'ro', `${page}: termeni hreflang`);
      assert.ok(t.includes('(in Romanian)'), `${page}: termeni marcajul`);
    }
    for (const ro of ['/legal/confidentialitate/', '/legal/cookies/']) assert.equal(anchorsTo(withoutSwitch(html), ro).length, 0, `${page}: fără ${ro} (RO, în afara comutatorului de limbă)`);
  }
  // Din RO, linkurile rămân spre paginile RO, fără marcaj.
  for (const page of ['index.html', '404.html', 'legal/termeni/index.html', 'legal/cookies/index.html', 'legal/confidentialitate/index.html']) {
    const html = read(dir, page);
    for (const path of ['/legal/confidentialitate/', '/legal/cookies/', '/legal/termeni/']) {
      for (const t of anchorsTo(html, path)) assert.ok(attr(t, 'hreflang') === undefined && !t.includes('(in Romanian)'), `${page}: ${path}`);
    }
    assert.equal(anchorsTo(withoutSwitch(html), '/en/legal/privacy/').length + anchorsTo(withoutSwitch(html), '/en/legal/cookies/').length, 0, `${page}: fără linkuri EN legale (în afara comutatorului de limbă)`);
  }
});

test('EN deschis: niciun link intern nu duce la o pagină existentă fără slash final (fără 308)', () => {
  const dir = openBuild();
  const pages = textFiles(dir).filter((p) => p.endsWith('.html'));
  assert.ok(pages.length >= 8, 'paginile din dist');
  for (const file of pages) {
    for (const a of anchors(readFileSync(file, 'utf8'))) {
      const href = attr(a, 'href');
      if (href === undefined || !href.startsWith('/') || href.startsWith('//')) continue;
      const path = href.split(/[?#]/)[0];
      if (path === '' || path.endsWith('/')) continue;
      const page = path.slice(1);
      assert.ok(!existsSync(join(dir, page, 'index.html')), `${file}: ${href} trebuie să aibă slash final`);
    }
  }
  // Linkurile legale din footer există și au slash (nu trec cu vederea din cauza filtrului de mai sus).
  const hrefs = anchors(read(dir, 'index.html')).map((a) => attr(a, 'href'));
  for (const path of ['/legal/confidentialitate/', '/legal/cookies/', '/legal/termeni/']) assert.ok(hrefs.includes(path), path);
});

test('EN deschis: bifa GDPR din /en/ trimite la /en/legal/privacy, în tab nou', () => {
  const html = read(openBuild(), 'en/index.html');
  const a = anchorsTo(html, '/en/legal/privacy/').filter((t) => attr(t, 'target') === '_blank');
  assert.equal(a.length, 1);
  assert.equal(attr(a[0], 'hreflang'), undefined);
  assert.match(a[0], /rel="noopener"/);
  assert.ok(a[0].includes(EN['form.gdprPolicyLink']));
  assert.ok(read(openBuild(), 'index.html').includes('<a href="/legal/confidentialitate/"'));
});

test('formular: / trimite lang "ro", /en/ trimite lang "en" (din prop-ul formularului); eroarea tehnică (400 invalid) e în limba paginii', () => {
  const dir = openBuild();
  const texts = (html) => JSON.parse(decode(html.match(/<script type="application\/json" id="form-texts">([\s\S]*?)<\/script>/)[1]));
  const ro = texts(read(dir, 'index.html'));
  const en = texts(read(dir, 'en/index.html'));
  assert.equal(ro.lang, 'ro');
  assert.equal(en.lang, 'en');
  assert.equal(en.errorTechnical, EN['form.errorTechnical']);
  assert.equal(ro.errorTechnical, RO['form.errorTechnical']);
  // `invalid` nu are cod de câmp propriu: cade pe eroarea tehnică, în limba paginii (vezi lead-form.js).
  assert.ok(!readFileSync(join(ROOT, 'src/lib/lead-form.js'), 'utf8').match(/FIELD_CODES = \[[^\]]*'invalid'/));
  assert.match(readFileSync(join(ROOT, 'src/components/CaptureFormScript.astro'), 'utf8'), /lang: TEXT\.lang,/);
});

const LEGAL_PAIR_FILES = [
  ['legal/confidentialitate/index.html', 'en/legal/privacy/index.html', '/legal/confidentialitate/', '/en/legal/privacy/'],
  ['legal/cookies/index.html', 'en/legal/cookies/index.html', '/legal/cookies/', '/en/legal/cookies/'],
];

test('EN deschis: perechile legale au hreflang reciproce (ro/en/x-default), canonical și og:locale pe limbă; termenii fără hreflang', async () => {
  const dir = openBuild();
  const { ROUTES, isLive } = await import('../src/i18n/routes.ts');
  const legalPairs = ['privacy', 'cookies', 'terms']
    .filter((key) => isLive(key, 'ro') && isLive(key, 'en'))
    .map((key) => [ROUTES[key].ro.path, ROUTES[key].en.path]);
  assert.deepEqual(
    legalPairs,
    LEGAL_PAIR_FILES.map((p) => [p[2], p[3]]),
  );
  for (const [roFile, enFile, roPath, enPath] of LEGAL_PAIR_FILES) {
    const ro = read(dir, roFile);
    const en = read(dir, enFile);
    const expected = { ro: `https://ai17hub.ro${roPath}`, en: `https://ai17hub.ro${enPath}`, 'x-default': `https://ai17hub.ro${roPath}` };
    assert.deepEqual(alternates(ro), expected, roFile);
    assert.deepEqual(alternates(en), expected, enFile);
    assert.match(ro, /<html lang="ro">/);
    assert.match(en, /<html lang="en">/);
    assert.ok(ro.includes(`<link rel="canonical" href="https://ai17hub.ro${roPath}">`), `${roFile}: canonical`);
    assert.ok(en.includes(`<link rel="canonical" href="https://ai17hub.ro${enPath}">`), `${enFile}: canonical`);
    assert.deepEqual(meta(en, 'og:locale'), ['en_US']);
    assert.deepEqual(meta(ro, 'og:locale'), ['ro_RO']);
    assert.deepEqual(meta(en, 'og:url'), [`https://ai17hub.ro${enPath}`]);
  }
  const terms = read(dir, 'legal/termeni/index.html');
  assert.ok(!terms.includes('rel="alternate"') && !terms.includes('og:locale:alternate'), 'termeni: fără hreflang');
});

test('EN deschis: sitemap cu paginile legale EN și alternate reciproce între slug-urile diferite; termenii fără alternate', async () => {
  const xml = read(openBuild(), 'sitemap-0.xml');
  for (const [, , roPath, enPath] of LEGAL_PAIR_FILES) {
    const ro = `https://ai17hub.ro${roPath}`;
    const en = `https://ai17hub.ro${enPath}`;
    const links = `<xhtml:link rel="alternate" hreflang="ro" href="${ro}"/><xhtml:link rel="alternate" hreflang="en" href="${en}"/>`;
    assert.ok(xml.includes(`<loc>${ro}</loc>${links}`), `${roPath}: alternate`);
    assert.ok(xml.includes(`<loc>${en}</loc>${links}`), `${enPath}: alternate`);
  }
  assert.ok(xml.includes('<loc>https://ai17hub.ro/legal/termeni/</loc></url>'), 'termeni: fără alternate');
});

// Rutele dinamice nu intră în `routes` (au {slug}); singura live azi e `article` (Jurnal), cu articolul din src/content/journal.
const ARTICLE_URLS = ['https://ai17hub.ro/jurnal/avram-iancu-17-hub-castigator-share-architecture-awards-2026/', 'https://ai17hub.ro/en/journal/avram-iancu-17-hub-castigator-share-architecture-awards-2026/'];

test('EN deschis: hreflang și sitemap urmează harta de rute (doar rutele live; planned nu apar; fără 404)', async () => {
  const dir = openBuild();
  const { liveRoutes, alternatesFor } = await import('../src/i18n/routes.ts');
  const routes = liveRoutes().filter((r) => r.key !== '404' && !r.path.includes('{slug}'));
  const file = (p) => (p === '/' ? 'index.html' : `${p.slice(1)}index.html`);
  const urls = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const xml = read(dir, 'sitemap-0.xml');
  assert.deepEqual(
    urls(xml).sort(),
    [...routes.map((r) => `https://ai17hub.ro${r.path}`), ...ARTICLE_URLS].sort(),
    'sitemap = rutele live (+ articolele Jurnalului, rută dinamică)',
  );
  for (const { key, path } of routes) {
    const html = read(dir, file(path));
    const alt = alternatesFor(key);
    // `alternatesFor` listează și varianta singură (ex. termeni: doar ro + x-default); pagina emite hreflang
    // doar când ambele variante sunt live (altfel `alternateUrl` dă null), deci așteptarea e `{}`.
    const expected = alt.ro && alt.en ? Object.fromEntries(Object.entries(alt).map(([l, p]) => [l, `https://ai17hub.ro${p}`])) : {};
    assert.deepEqual(alternates(html), expected, `${path}: hreflang`);
    assert.ok(html.includes(`<link rel="canonical" href="https://ai17hub.ro${path}">`), `${path}: canonical`);
  }
});

test('EN deschis: comutatorul din footerul compact (legal, termeni, 404): țintă corectă, ≥44 px, hreflang/lang/aria pe limba țintă', () => {
  const dir = openBuild();
  const footerSwitch = (html) => html.match(/<div class="mb-8" data-footer-lang>\s*(<div class="flex items-center gap-1[\s\S]*?<\/div>)\s*<\/div>/)?.[1];
  const cases = [
    ['legal/confidentialitate/index.html', 'ro', '/en/legal/privacy/'],
    ['legal/cookies/index.html', 'ro', '/en/legal/cookies/'],
    ['en/legal/privacy/index.html', 'en', '/legal/confidentialitate/'],
    ['en/legal/cookies/index.html', 'en', '/legal/cookies/'],
    ['legal/termeni/index.html', 'ro', '/en/'],
    ['404.html', 'ro', '/en/'],
    ['en/404.html', 'en', '/'],
  ];
  for (const [page, lang, href] of cases) {
    const sw = footerSwitch(read(dir, page));
    assert.ok(sw, `${page}: comutatorul din footer`);
    const links = tags(sw, /<a [^>]*>/g);
    assert.equal(links.length, 1, page);
    const target = lang === 'ro' ? 'en' : 'ro';
    assert.equal(attr(links[0], 'href'), href, `${page}: href`);
    assert.equal(attr(links[0], 'hreflang'), target);
    assert.equal(attr(links[0], 'lang'), target);
    assert.equal(attr(links[0], 'aria-label'), (lang === 'ro' ? RO : EN)['nav.langSwitchAria']);
    assert.equal(attr(sw.match(/<div [^>]*>/)[0], 'aria-label'), (lang === 'ro' ? RO : EN)['nav.langAria']);
    assert.ok(sw.includes('min-h-[44px] min-w-[44px]'), `${page}: ținte ≥44 px`);
    assert.match(sw, new RegExp(`<span[^>]*aria-current="true"[^>]*>${lang.toUpperCase()}</span>`));
  }
  // Footerul complet (pagina principală) nu are comutator propriu: e în antet.
  assert.ok(!read(dir, 'index.html').includes('data-footer-lang') && !read(dir, 'en/index.html').includes('data-footer-lang'));
});

test('EN închis (PUBLIC_EN_ENABLED=0): nicio pagină /en/, niciun hreflang, niciun comutator, sitemap fără /en/', () => {
  const dir = closedBuild();
  assert.ok(!existsSync(join(dir, 'en')), 'dist/en nu trebuie să existe');
  assert.ok(!existsSync(join(dir, 'en/legal/privacy')) && !existsSync(join(dir, 'en/legal/cookies')), 'fără paginile legale EN');
  for (const page of ['index.html', '404.html', 'legal/termeni/index.html', 'legal/cookies/index.html', 'legal/confidentialitate/index.html']) {
    const html = read(dir, page);
    assert.ok(!html.includes('hreflang'), `${page}: hreflang`);
    assert.ok(!html.includes('og:locale:alternate'), `${page}: og:locale:alternate`);
    assert.ok(!SWITCH.test(html) && !html.includes('aria-current="true"') && !html.includes('data-footer-lang'), `${page}: comutator`);
    assert.ok(!html.includes('/en/'), `${page}: referință la /en/`);
  }
  const xml = read(dir, 'sitemap-0.xml');
  assert.ok(!xml.includes('/en/') && !xml.includes('xhtml:link') && !xml.includes('404'));
  assert.match(xml, /<loc>https:\/\/ai17hub\.ro\/<\/loc>/);
});

// Hash-urile din _astro/ pot diferi între build-uri; se normalizează ca în compare.mjs.
const hash = (s) => s.replace(/(_astro\/[^"' )]*?)\.[A-Za-z0-9_-]{8}\.(\w+)/g, '$1.H.$2').replace(/_[A-Za-z0-9_-]{4,8}\.webp/g, '_H.webp');

test('EN închis: HTML-ul românesc e identic cu cel din build-ul deschis, minus comutatoare, hreflang, og:locale:alternate și knowsLanguage', () => {
  const stripEn = (html) =>
    html
      .replace(SWITCH, '')
      .replace(/<div class="mb-8" data-footer-lang>\s*<\/div>/, '') // învelișul din footer rămas după comutator
      .replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*" ?\/?>/g, '')
      .replace(/\s*<meta property="og:locale:alternate" content="[^"]*" ?\/?>/, '')
      .replace('"@id":"https://ai17hub.ro/#business",', '')
      .replace('"knowsLanguage":["ro","en"],', '"knowsLanguage":"ro",');
  const norm = (s) => hash(s).replace(/\s+/g, ' ');
  for (const page of ['index.html', '404.html', 'legal/termeni/index.html', 'legal/cookies/index.html', 'legal/confidentialitate/index.html']) {
    assert.equal(norm(read(closedBuild(), page)), norm(stripEn(read(openBuild(), page))), `${page}: identic cu și fără EN`);
  }
});

test('og:/twitter: title și description sunt ale paginii pe legal și 404, nu ale homepage-ului', () => {
  const dir = openBuild();
  const pages = ['legal/termeni/index.html', 'legal/cookies/index.html', 'legal/confidentialitate/index.html', '404.html', 'en/legal/privacy/index.html', 'en/legal/cookies/index.html', 'en/404.html'];
  for (const page of pages) {
    const html = read(dir, page);
    const title = decode(html.match(/<title>([^<]*)<\/title>/)[1]);
    const description = meta(html, 'description');
    assert.equal(description.length, 1, page);
    assert.deepEqual(meta(html, 'og:title'), [title], `${page}: og:title`);
    assert.deepEqual(meta(html, 'twitter:title'), [title], `${page}: twitter:title`);
    assert.deepEqual(meta(html, 'og:description'), description, `${page}: og:description`);
    assert.deepEqual(meta(html, 'twitter:description'), description, `${page}: twitter:description`);
    assert.ok(![RO['meta.ogTitle'], EN['meta.ogTitle']].includes(meta(html, 'og:title')[0]), `${page}: nu titlul homepage-ului`);
  }
  // homepage-ul își păstrează textele OG dedicate
  assert.deepEqual(meta(read(dir, 'index.html'), 'og:title'), [RO['meta.ogTitle']]);
  assert.deepEqual(meta(read(dir, 'en/index.html'), 'og:description'), [EN['meta.ogDescription']]);
});

test('JSON-LD cu EN închis: un singur limbaj (ro), fără @id comun', () => {
  const html = read(closedBuild(), 'index.html');
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(ld.knowsLanguage, 'ro');
  assert.equal(ld['@id'], undefined);
});
