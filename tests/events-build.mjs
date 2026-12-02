// Teste de build pentru pagina „Evenimente” (RO + EN). NU are sufixul .test.mjs: e importat din capture-form.test.mjs,
// ca toate build-urile `astro build` să ruleze în serie (refolosește build-ul comun `openBuild`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBuild, read } from './legal-build.mjs';
import { decodeEntities, stripElements } from './html-helpers.mjs';
import { ROUTES, liveRoutes } from '../src/i18n/routes.ts';
import { pageBreadcrumbs } from '../src/lib/seo.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RO = JSON.parse(readFileSync(join(ROOT, 'src/i18n/ro.json'), 'utf8'));
const EN = JSON.parse(readFileSync(join(ROOT, 'src/i18n/en.json'), 'utf8'));

const PAGES = {
  ro: { file: 'evenimente/index.html', url: 'https://ai17hub.ro/evenimente/', path: '/evenimente/', dict: RO, home: '/', other: '/en/events/' },
  en: { file: 'en/events/index.html', url: 'https://ai17hub.ro/en/events/', path: '/en/events/', dict: EN, home: '/en/', other: '/evenimente/' },
};

const decode = decodeEntities;
const tagAttr = (tag, name) => {
  for (const m of tag.matchAll(/\s([\w:-]+)="([^"]*)"/g)) if (m[1] === name) return decode(m[2]);
  return undefined;
};
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
/** Textul vizibil: fără scripturi, stiluri și comentarii; etichete scoase, entități decodate. */
const visibleText = (html) =>
  decode(stripElements(html, ['script', 'style']).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

test('Evenimente: un singur H1, lang corect, titlu și descriere din i18n', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    assert.equal([...html.matchAll(/<h1[\s>]/g)].length, 1, `${lang}: un singur H1`);
    assert.match(html, new RegExp(`<html lang="${lang}">`));
    assert.equal(decode(html.match(/<title>([^<]*)<\/title>/)[1]), p.dict['events.metaTitle']);
    const desc = [...html.matchAll(/<meta [^>]*>/g)].map((m) => m[0]).find((x) => tagAttr(x, 'name') === 'description');
    assert.equal(tagAttr(desc, 'content'), p.dict['events.metaDescription']);
    assert.match(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1], new RegExp(p.dict['events.title']));
  }
});

test('Evenimente: canonical și hreflang reciproce, din harta de rute', () => {
  const dir = openBuild();
  const expected = { ro: PAGES.ro.url, en: PAGES.en.url, 'x-default': PAGES.ro.url };
  for (const [lang, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    assert.deepEqual([...html.matchAll(/<link rel="canonical"[^>]*>/g)].map((m) => tagAttr(m[0], 'href')), [p.url], `${lang}: canonical`);
    const alts = Object.fromEntries([...html.matchAll(/<link rel="alternate"[^>]*>/g)].map((m) => [tagAttr(m[0], 'hreflang'), tagAttr(m[0], 'href')]));
    assert.deepEqual(alts, expected, `${lang}: hreflang`);
  }
});

test('Evenimente: BreadcrumbList (Acasă → Evenimente) și niciun JSON-LD Event', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    const blocks = ldBlocks(read(dir, p.file));
    const crumbs = blocks.filter((b) => b['@type'] === 'BreadcrumbList');
    assert.equal(crumbs.length, 1, `${lang}: o singură BreadcrumbList`);
    assert.deepEqual(
      crumbs[0].itemListElement.map((i) => [i.position, i.name, i.item]),
      [
        [1, p.dict['breadcrumb.home'], `https://ai17hub.ro${p.home}`],
        [2, p.dict['events.title'], p.url],
      ],
    );
    assert.ok(blocks.every((b) => b['@type'] !== 'Event'), `${lang}: fără JSON-LD Event`);
  }
});

test('Evenimente: breadcrumb vizibil, cu pagina curentă marcată', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    assert.match(html, new RegExp(`<nav aria-label="${p.dict['breadcrumb.aria']}"`), lang);
    assert.match(html, new RegExp(`<a href="${p.home}"[^>]*>${p.dict['breadcrumb.home']}</a>`), lang);
    assert.match(html, /<span aria-current="page"[^>]*>[^<]+<\/span>/, lang);
  }
});

test('pageBreadcrumbs: adrese absolute din harta de rute, în limba cerută', () => {
  const ro = pageBreadcrumbs('ro', 'events', 'Evenimente');
  assert.deepEqual(ro.itemListElement.map((i) => i.item), ['https://ai17hub.ro/', 'https://ai17hub.ro/evenimente/']);
  const en = pageBreadcrumbs('en', 'events', 'Events');
  assert.deepEqual(en.itemListElement.map((i) => [i.name, i.item]), [['Home', 'https://ai17hub.ro/en/'], ['Events', 'https://ai17hub.ro/en/events/']]);
  assert.throws(() => pageBreadcrumbs('ro', 'event', 'x'), /slug/);
});

test('Evenimente: ambele pagini în sitemap, cu alternate reciproce', () => {
  const dir = openBuild();
  const sitemap = read(dir, 'sitemap-0.xml');
  for (const p of Object.values(PAGES)) assert.ok(sitemap.includes(`<loc>${p.url}</loc>`), p.url);
  const entry = sitemap.match(/<url><loc>https:\/\/ai17hub\.ro\/evenimente\/<\/loc>[\s\S]*?<\/url>/)[0];
  assert.ok(entry.includes(`hreflang="ro" href="${PAGES.ro.url}"`) && entry.includes(`hreflang="en" href="${PAGES.en.url}"`));
});

test('Evenimente: fiecare rută live din hartă are fișier în dist (RO și EN)', () => {
  const dir = openBuild();
  for (const r of liveRoutes()) {
    if (r.path.includes('{slug}') || r.key === '404') continue;
    assert.ok(existsSync(join(dir, r.path.replace(/^\//, ''), 'index.html')), `${r.key} ${r.lang}: ${r.path}`);
  }
  assert.equal(ROUTES.events.ro.status, 'live');
  assert.equal(ROUTES.event.ro.status, 'planned', 'detaliul evenimentului rămâne rezervat aplicației (ADR 0003)');
});

test('Evenimente: link în antet cu adresa din hartă; aria-current doar pe pagina nouă; comutatorul duce la pereche', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    const link = html.match(new RegExp(`<a href="${p.path}"[^>]*aria-current="page"[^>]*>\\s*${p.dict['nav.events']}\\s*</a>`));
    assert.ok(link, `${lang}: link „${p.dict['nav.events']}” cu aria-current`);
    assert.doesNotMatch(link[0], /(?:^|[\s"])(?:\w+:)?hidden(?=[\s"])/, 'linkul nu e ascuns la nicio lățime');
    assert.match(link[0], /nav-events /, 'plasat prin grid-template-areas (rând propriu sub 640 px)');
    assert.doesNotMatch(link[0], /\border-/, 'fără `order`: ordinea DOM = ordinea vizuală (WCAG 2.4.3)');
    assert.match(link[0], /min-h-\[44px\]/, 'țintă de atingere de cel puțin 44 px');
    // În antet (înainte de <main>): linkul, comutatorul RO/EN și butonul „Aplică” rămân toate în markup.
    const header = html.slice(html.indexOf('<header id="navbar"'), html.indexOf('</header>'));
    assert.ok(header.includes(`href="${p.path}"`) && header.includes('role="group"') && header.includes('class="nav-cta btn-primary'), `${lang}: antet complet`);
    const sw = html.match(/<a href="([^"]*)" class="[^"]*" hreflang="(?:ro|en)" lang="(?:ro|en)" aria-label="[^"]*">/);
    assert.equal(sw[1], p.other, `${lang}: comutatorul duce la pereche`);
    // În antetul paginii principale linkul există, fără aria-current.
    const homeHtml = read(dir, p.home.replace(/^\//, '') + 'index.html');
    const homeLink = homeHtml.match(new RegExp(`<a href="${p.path}"([^>]*)>`));
    assert.ok(homeLink, `${lang}: link în antetul paginii principale`);
    assert.ok(!homeLink[1].includes('aria-current'), `${lang}: pagina principală nu marchează linkul`);
  }
});

test('Evenimente: subsolul paginii principale duce la pagina Evenimente', () => {
  const dir = openBuild();
  for (const p of Object.values(PAGES)) {
    const homeHtml = read(dir, p.home.replace(/^\//, '') + 'index.html');
    const footer = homeHtml.slice(homeHtml.indexOf('<footer'));
    assert.ok(footer.includes(`href="${p.path}"`), p.path);
  }
});

test('Evenimente: CTA spre formularul de pe pagina principală, în ambele limbi', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    const href = `${p.home}#aplica`;
    assert.match(html, new RegExp(`<a href="${href}" class="btn-primary[^"]*">${p.dict['events.ctaButton']}</a>`), lang);
    assert.ok(read(dir, p.home.replace(/^\//, '') + 'index.html').includes('id="aplica"'), `${lang}: ancora există pe pagina principală`);
  }
});

test('Evenimente: doar cu FOMO nu există secțiunea de premii, nici text de înlocuire', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    const text = visibleText(html);
    assert.ok(!html.includes('events-honors-title'), `${lang}: fără containerul premiilor`);
    for (const word of [RO['events.honorsTitle'], EN['events.honorsTitle'], RO['events.honorsListAria'], EN['events.honorsListAria']]) {
      assert.ok(!html.includes(decode(word).replace('&', '&amp;')) && !text.includes(word), `${lang}: „${word}” nu trebuie să apară`);
    }
    for (const bad of [/\bTBD\b/i, /\bTODO\b/i, /în curând/i, /coming soon/i, /\bplaceholder\b/i, /\bLIVE\b/, /lorem/i]) {
      assert.ok(!bad.test(text), `${lang}: ${bad} în pagină`);
    }
    for (const word of ['calendar', 'abon', 'subscribe', 'înscri', 'sign up', 'RSVP']) {
      assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `${lang}: „${word}” în pagină`);
    }
  }
});

test('Evenimente: FOMO apare în RO și EN, la trecut, cu data formatată și <time>', () => {
  const dir = openBuild();
  const ro = read(dir, PAGES.ro.file);
  const en = read(dir, PAGES.en.file);
  assert.ok(ro.includes('<time datetime="2026-05-24">24 mai 2026</time>'));
  assert.ok(en.includes('<time datetime="2026-05-24">May 24, 2026</time>'));
  assert.match(visibleText(ro), /FOMO: „Constanța cu fața spre mare — cum reconstruim un oraș”/);
  assert.match(visibleText(ro), /Mihai Stebingăr a vorbit la FOMO/);
  assert.match(visibleText(en), /Mihai Stebingăr spoke at FOMO/);
  assert.match(ro, /<article /);
  assert.ok(!/<img /.test(ro.slice(ro.indexOf('<main'), ro.indexOf('</main>'))), 'FOMO nu are poze');
});

test('Pagina principală: doar cu FOMO nu există secțiunea de premii și nici cheia award în JSON-LD (RO și EN)', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    for (const file of [p.home.replace(/^\//, '') + 'index.html', p.file]) {
      const html = read(dir, file);
      assert.ok(!html.includes('id="premii"') && !html.includes('awards-title'), `${file}: fără secțiunea de premii`);
      for (const title of [RO['events.honorsTitle'], EN['events.honorsTitle']]) {
        assert.ok(!visibleText(html).includes(decode(title)), `${file}: „${title}”`);
      }
      for (const node of ldBlocks(html)) assert.ok(!('award' in node), `${file}: cheia award în JSON-LD (${lang})`);
    }
  }
});

/** Antetul unei pagini (de la `<header id="navbar"` la `</header>`). */
const headerOf = (html) => html.slice(html.indexOf('<header id="navbar"'), html.indexOf('</header>'));

test('Antet: ordinea în markup = ordinea vizuală (logo, comutator, buton, Evenimente), în ambele limbi', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    for (const file of [p.file, p.home.replace(/^\//, '') + 'index.html']) {
      const header = headerOf(read(dir, file));
      const at = (needle) => header.indexOf(needle);
      const order = [`href="${p.home}" aria-label`, 'role="group"', 'class="nav-cta btn-primary', `href="${p.path}"`].map(at);
      assert.ok(order.every((i) => i > -1), `${file}: elementele antetului`);
      assert.deepEqual([...order].sort((a, b) => a - b), order, `${lang} ${file}: ordinea DOM`);
    }
  }
});

test('Antet: butonul „Aplică” și orice fragment din antet duc într-un loc care există', () => {
  const dir = openBuild();
  const pages = ['index.html', 'en/index.html', PAGES.ro.file, PAGES.en.file];
  for (const file of pages) {
    const html = read(dir, file);
    const lang = file.startsWith('en/') ? 'en' : 'ro';
    const cta = headerOf(html).match(/<a href="([^"]*)" class="nav-cta/)[1];
    assert.equal(cta, `${PAGES[lang].home}#aplica`, `${file}: CTA cu calea paginii principale`);
    // Orice href cu fragment din antet: fie pe aceeași pagină (id există), fie pe altă pagină (cale completă).
    for (const m of headerOf(html).matchAll(/href="([^"]*#[^"]*)"/g)) {
      const [path, frag] = m[1].split('#');
      assert.notEqual(path, '', `${file}: fragment gol/relativ „${m[1]}”`);
      const target = path.replace(/^\//, '') + 'index.html';
      assert.ok(read(dir, target).includes(`id="${frag}"`), `${file}: ${m[1]} nu duce la un id existent`);
    }
  }
});

test('Evenimente: titlul și descrierea (meta, og, twitter) nu promit premii cât timp nu există intrări', () => {
  const dir = openBuild();
  for (const [lang, p] of Object.entries(PAGES)) {
    const html = read(dir, p.file);
    const metas = [...html.matchAll(/<meta [^>]*>/g)].map((m) => m[0]).filter((m) => /(?:name|property)="(?:description|og:title|og:description|twitter:title|twitter:description)"/.test(m));
    assert.equal(metas.length, 5, `${lang}: meta description, og și twitter`);
    const all = [...metas.map((m) => tagAttr(m, 'content')), decode(html.match(/<title>([^<]*)<\/title>/)[1])].join(' | ');
    assert.ok(!/premi|award|nominal/i.test(all), `${lang}: promisiune falsă în metadate: ${all}`);
  }
});

test('Antet: grid cu exact două rânduri sub 640 px și un rând de la 640 px (contract CSS)', () => {
  const src = readFileSync(join(ROOT, 'src/components/NavBar.astro'), 'utf8');
  assert.match(src, /grid-template-columns: minmax\(0, 1fr\) auto auto;\s*grid-template-areas: "home lang cta" "events events events";/);
  assert.match(src, /@media \(min-width: 640px\) \{\s*\.nav-grid \{\s*grid-template-columns: minmax\(0, 1fr\) auto auto auto;\s*grid-template-areas: "home lang cta events";/);
  assert.ok(!/flex-wrap/.test(src), 'fără flex-wrap (logo-ul trebuie să se micșoreze, nu să împingă elemente pe alt rând)');
});
