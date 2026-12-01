// Teste de build pentru versiunea engleză: rute /en/, hreflang, canonical, OG, sitemap, comutator, închiderea fără cod
// (PUBLIC_EN_ENABLED=0). NU are sufixul .test.mjs: e importat din capture-form.test.mjs, ca toate build-urile
// `astro build` să ruleze în serie (două build-uri paralele în același cache dau eșecuri aleatorii).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, read, openBuild } from './legal-build.mjs';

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

const decode = (s) => s.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>');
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
const SWITCH = /<div class="flex items-center gap-1 font-sans text-xs font-semibold tracking-widest" role="group"[^>]*>[\s\S]*?<\/div>/;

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
  assert.deepEqual(meta(en, 'og:locale'), ['en_GB']);
  assert.deepEqual(meta(en, 'og:locale:alternate'), ['ro_RO']);
  assert.deepEqual(meta(ro, 'og:locale'), ['ro_RO']);
  assert.deepEqual(meta(ro, 'og:locale:alternate'), ['en_GB']);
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
  assert.equal(en.knowsLanguage, 'en-GB');
  assert.equal(ro.knowsLanguage, 'ro-RO');
  assert.equal(en.address.addressLocality, 'Constanța');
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
  assert.match(html, /<a href="\/en\/" class="btn-primary">/);
  const ro404 = read(dir, '404.html');
  assert.match(ro404, /<html lang="ro">/);
  assert.ok(!ro404.includes('rel="alternate"'));
});

test('EN deschis: sitemap cu / și /en/ și alternate xhtml; fără 404', () => {
  const dir = openBuild();
  const xml = read(dir, 'sitemap-0.xml');
  assert.match(xml, /<loc>https:\/\/ai17hub\.ro\/<\/loc><xhtml:link rel="alternate" hreflang="ro-RO" href="https:\/\/ai17hub\.ro\/"\/><xhtml:link rel="alternate" hreflang="en-GB" href="https:\/\/ai17hub\.ro\/en\/"\/>/);
  assert.match(xml, /<loc>https:\/\/ai17hub\.ro\/en\/<\/loc>/);
  assert.ok(!xml.includes('404'));
  assert.match(readFileSync(join(ROOT, 'public/robots.txt'), 'utf8'), /^Sitemap: https:\/\/ai17hub\.ro\/sitemap-index\.xml$/m);
});

test('EN deschis: linkurile legale din EN sunt marcate „(in Romanian)” cu hreflang="ro"; termenii doar în română', () => {
  const html = read(openBuild(), 'en/index.html');
  for (const path of ['/legal/confidentialitate', '/legal/cookies', '/legal/termeni']) {
    const a = tags(html, /<a [^>]*>[^<]*<\/a>/g).filter((t) => attr(t, 'href') === path);
    assert.ok(a.length > 0, `link către ${path}`);
    for (const t of a) {
      assert.equal(attr(t, 'hreflang'), 'ro', `${path}: hreflang`);
      assert.ok(t.includes('(in Romanian)'), `${path}: marcajul`);
    }
  }
});

test('EN închis (PUBLIC_EN_ENABLED=0): nicio pagină /en/, niciun hreflang, niciun comutator, sitemap fără /en/', () => {
  const dir = closedBuild();
  assert.ok(!existsSync(join(dir, 'en')), 'dist/en nu trebuie să existe');
  for (const page of ['index.html', '404.html', 'legal/termeni/index.html', 'legal/cookies/index.html', 'legal/confidentialitate/index.html']) {
    const html = read(dir, page);
    assert.ok(!html.includes('hreflang'), `${page}: hreflang`);
    assert.ok(!html.includes('og:locale:alternate'), `${page}: og:locale:alternate`);
    assert.ok(!SWITCH.test(html) && !html.includes('aria-current="true"'), `${page}: comutator`);
    assert.ok(!html.includes('/en/'), `${page}: referință la /en/`);
  }
  const xml = read(dir, 'sitemap-0.xml');
  assert.ok(!xml.includes('/en/') && !xml.includes('xhtml:link') && !xml.includes('404'));
  assert.match(xml, /<loc>https:\/\/ai17hub\.ro\/<\/loc>/);
});

// Hash-urile din _astro/ pot diferi între build-uri; se normalizează ca în compare.mjs.
const hash = (s) => s.replace(/(_astro\/[^"' )]*?)\.[A-Za-z0-9_-]{8}\.(\w+)/g, '$1.H.$2').replace(/_[A-Za-z0-9_-]{4,8}\.webp/g, '_H.webp');

test('EN închis: HTML-ul românesc e identic cu cel din build-ul deschis, minus comutator, hreflang și og:locale:alternate', () => {
  const open = read(openBuild(), 'index.html');
  const stripped = open
    .replace(SWITCH, '')
    .replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*" ?\/?>/g, '')
    .replace(/\s*<meta property="og:locale:alternate" content="[^"]*" ?\/?>/, '')
    .replace('"knowsLanguage":"ro-RO",', '');
  const norm = (s) => hash(s).replace(/\s+/g, ' ');
  assert.equal(norm(read(closedBuild(), 'index.html')), norm(stripped));
  for (const page of ['404.html', 'legal/termeni/index.html', 'legal/cookies/index.html', 'legal/confidentialitate/index.html']) {
    const openPage = read(openBuild(), page).replace('"knowsLanguage":"ro-RO",', '');
    assert.equal(norm(read(closedBuild(), page)), norm(openPage), `${page}: identic cu și fără EN (minus knowsLanguage din JSON-LD)`);
  }
});
