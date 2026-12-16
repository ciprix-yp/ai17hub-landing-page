// Teste cu conținut CONTROLAT pentru arhivă: prezența premiilor și nominalizărilor (secțiune pe pagina principală, pagina
// Evenimente, `award` în JSON-LD) ȘI absența lor (arhivă doar cu un eveniment: fără secțiuni, fără `award`, fără urme).
// Nu depind de ce e în `src/content/archive/` (conținutul real se poate schimba liber). Importat din capture-form.test.mjs
// (rulează în serie cu celelalte build-uri); se poate rula și singur (~10 s, rulează și testele din legal-build.mjs):
//   node --test tests/awards-presence-build.mjs
//
// Mecanism: `src/content/` și `node_modules/.astro` NU se ating. Fiecare scenariu face o COPIE TEMPORARĂ a proiectului:
// src/, scripts/, cms/, astro.config.mjs, package.json, tsconfig.json copiate; public/ legat simbolic; node_modules/ reconstruit din
// legături simbolice pe fiecare intrare, FĂRĂ `.astro` și `.vite` (data-store-ul și cache-ul Vite ale copiei rămân în copie).
// În copie, `src/content/archive/` e golit și primește doar intrările scenariului. Copia și rezultatul se șterg la final.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, read } from './legal-build.mjs';
import { decodeEntities, stripElements } from './html-helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const decode = decodeEntities;
const RO_EN = { ro: JSON.parse(readFileSync(join(ROOT, 'src/i18n/ro.json'), 'utf8')), en: JSON.parse(readFileSync(join(ROOT, 'src/i18n/en.json'), 'utf8')) };
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const visibleText = (html) => decode(stripElements(html, ['script', 'style']).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

const PHOTOS = `photos:
  - image: "../../assets/renders/hub-exterior.jpg"
    alt: "ALT1"
  - image: "../../assets/renders/parter-01.jpg"
    alt: "ALT2"
`;

// O poză PORTRET (raport 3:4): un card cu doar ea nu poate fi card lat.
const PORTRAIT_PHOTOS = `photos:
  - image: "../../assets/uploads/premii-romanian-awards-2026.jpg"
    alt: "ALT1"
`;
/** Slug-ul articolului real din Jurnal (există în copia temporară): intrările cu `article` au link intern. */
const ARTICLE = 'avram-iancu-17-hub-castigator-share-architecture-awards-2026';

/** Un fișier de intrare de test (frontmatter plat); `photos` = blocul YAML, opțional; `article` = slug din Jurnal, opțional. */
function entry(lang, { key, kind, date, organizer, photos = '', article }) {
  const ro = lang === 'ro';
  const label = ro ? { award: 'Premiu', nomination: 'Nominalizare', event: 'Eveniment' }[kind] : { award: 'Award', nomination: 'Nomination', event: 'Event' }[kind];
  const alt1 = ro ? 'Fațada clădirii văzută din stradă' : 'The building facade seen from the street';
  const alt2 = ro ? 'Interiorul parterului, văzut din intrare' : 'The ground floor interior seen from the entrance';
  return `---
slug: ${key}
title: "${label} de test ${key}"
description: "Intrare de test pentru build, existentă doar în copia temporară."
kind: ${kind}
date: "${date}"
place: "${ro ? 'Locul de test' : 'Test venue'}"
${organizer ? `organizer: "${ro ? 'Organizator de test' : 'Test organizer'}"\n` : ''}${article ? `article: ${article}\n` : ''}summary: "${ro ? 'Rezumat de test suficient de lung pentru limita minimă a schemei.' : 'Test summary that is long enough for the schema minimum length.'}"
${photos.replace('ALT1', alt1).replace('ALT2', alt2)}---
`;
}

const EXTERNAL_FINALISTE_URL = 'https://romaniaconstruieste.ro/proiectele-finaliste-romanian-awards-for-construction-and-development-2026/';

const dirs = [];
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** node_modules al copiei: legături simbolice pe intrările reale, fără `.astro` (data-store) și `.vite` (cache). */
function linkNodeModules(copy) {
  mkdirSync(join(copy, 'node_modules'));
  for (const name of readdirSync(join(ROOT, 'node_modules'))) {
    if (name === '.astro' || name === '.vite') continue;
    symlinkSync(join(ROOT, 'node_modules', name), join(copy, 'node_modules', name));
  }
}

/** Evenimentul de test, prezent în toate scenariile (fără poze), ca arhiva de evenimente să nu fie goală. */
const EVENT = { key: 'ev-test', kind: 'event', date: '2026-05-24' };

/** Copie temporară a proiectului cu arhiva înlocuită de intrările date (+ evenimentul de test); întoarce directorul build-ului (dist). */
function buildWith(entries) {
  const copy = mkdtempSync(join(tmpdir(), 'ai17-awards-src-'));
  dirs.push(copy);
  cpSync(join(ROOT, 'src'), join(copy, 'src'), { recursive: true });
  for (const f of ['astro.config.mjs', 'package.json', 'tsconfig.json']) cpSync(join(ROOT, f), join(copy, f));
  // astro.config.mjs importă scripts/cms-admin-integration.mjs (editorul CMS, #22), care citește cms/ și decap-cms din node_modules.
  for (const d of ['scripts', 'cms']) cpSync(join(ROOT, d), join(copy, d), { recursive: true });
  linkNodeModules(copy);
  symlinkSync(join(ROOT, 'public'), join(copy, 'public'));
  const archiveDir = join(copy, 'src/content/archive');
  for (const f of readdirSync(archiveDir)) rmSync(join(archiveDir, f));
  for (const e of [EVENT, ...entries]) {
    for (const lang of ['ro', 'en']) writeFileSync(join(archiveDir, `${e.key}.${lang}.md`), entry(lang, e));
  }
  const r = build({ root: copy });
  dirs.push(r.dir);
  assert.equal(r.status, 0, r.output);
  return r.dir;
}

const LANGS = {
  ro: { home: 'index.html', events: 'evenimente/index.html', eventsPath: '/evenimente/', eventsLink: 'Evenimente și premii →', backHome: 'Înapoi la pagina principală', homePath: '/', seeEvents: 'Vezi evenimentele →', title: 'Premii' },
  en: { home: 'en/index.html', events: 'en/events/index.html', eventsPath: '/en/events/', eventsLink: 'Events & awards →', backHome: 'Back to home', homePath: '/en/', seeEvents: 'See events →', title: 'Awards' },
};

const textOf = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Prima ancoră `<a href="<cale>" …>…</a>` din fragment (potrivire de șiruri, fără regex din date): textul ei vizibil, sau null. */
function anchorTo(fragment, href) {
  const start = fragment.indexOf(`<a href="${href}"`);
  if (start < 0) return null;
  const end = fragment.indexOf('</a>', start);
  return end < 0 ? null : textOf(fragment.slice(start, end));
}
/** Ancora care conține textul dat: { href, text } (href-ul din tag), sau null. */
function anchorWithText(fragment, text) {
  const at = fragment.indexOf(text);
  if (at < 0) return null;
  const start = fragment.lastIndexOf('<a ', at);
  const end = fragment.indexOf('</a>', at);
  if (start < 0 || end < 0 || fragment.indexOf('</a>', start) < end) return null;
  const tag = fragment.slice(start, fragment.indexOf('>', start));
  const h = tag.indexOf('href="');
  return { href: h < 0 ? null : tag.slice(h + 6, tag.indexOf('"', h + 6)), text: textOf(fragment.slice(start, end)) };
}
const awardTitle = (lang, key) => `${lang === 'ro' ? 'Premiu' : 'Award'} de test ${key}`;
const eventTitle = (lang) => `${lang === 'ro' ? 'Eveniment' : 'Event'} de test ev-test`;
const nomTitle = (lang, key) => `${lang === 'ro' ? 'Nominalizare' : 'Nomination'} de test ${key}`;

test('premiu + 3 nominalizări (premiul cu 2 poze): secțiunea apare, maxim 3 pe pagina principală, award în JSON-LD fără nominalizări', { timeout: 300_000 }, () => {
  const dir = buildWith([
    { key: 'premiu-a', kind: 'award', date: '2026-11-01', organizer: true, photos: PHOTOS },
    { key: 'nom-b', kind: 'nomination', date: '2026-10-01' },
    { key: 'nom-c', kind: 'nomination', date: '2026-08-01' },
    { key: 'nom-d', kind: 'nomination', date: '2026-06-01' },
  ]);
  for (const [lang, L] of Object.entries(LANGS)) {
    // Pagina principală: secțiune compactă, cele mai recente 3, link „Evenimente și premii →” (awards.eventsLink) spre pagina Evenimente.
    const home = read(dir, L.home);
    const section = home.match(/<section id="premii"[\s\S]*?<\/section>/)?.[0];
    assert.ok(section, `${lang}: secțiunea de premii pe pagina principală`);
    assert.equal([...section.matchAll(/<li /g)].length, 3, `${lang}: maxim 3 intrări`);
    const text = decode(section.replace(/<[^>]+>/g, ' '));
    for (const k of [awardTitle(lang, 'premiu-a'), nomTitle(lang, 'nom-b'), nomTitle(lang, 'nom-c')]) assert.ok(text.includes(k), `${lang}: ${k}`);
    assert.ok(!text.includes(nomTitle(lang, 'nom-d')), `${lang}: a patra intrare nu apare pe pagina principală`);
    assert.ok(text.includes(L.title), `${lang}: titlul secțiunii`);
    assert.equal(anchorTo(section, L.eventsPath), L.eventsLink, `${lang}: link „${L.eventsLink}” spre ${L.eventsPath} în secțiunea de premii`);
    assert.ok(section.indexOf(awardTitle(lang, 'premiu-a')) < section.indexOf(nomTitle(lang, 'nom-b')), `${lang}: cele mai noi primele`);
    assert.ok(!/position:\s*(?:fixed|sticky)|animation/i.test(section), `${lang}: nu e banner`);

    // Pagina Evenimente: toate cele 4 intrări, premiul cu 2 poze (srcset, alt din date, dimensiuni declarate).
    const events = read(dir, L.events);
    assert.ok(events.includes('id="events-honors-title"'), `${lang}: secțiunea de premii pe pagina Evenimente`);
    assert.ok(events.includes('id="events-archive-title"') && visibleText(events).includes(eventTitle(lang)), `${lang}: arhiva de evenimente rămâne`);
    const honors = events.match(/<section[^>]*aria-labelledby="events-honors-title"[\s\S]*?<\/section>/)[0];
    assert.equal([...honors.matchAll(/<article /g)].length, 4, `${lang}: 4 carduri`);
    const imgs = [...honors.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
    assert.equal(imgs.length, 2, `${lang}: 2 poze`);
    const alts = lang === 'ro'
      ? ['Fațada clădirii văzută din stradă', 'Interiorul parterului, văzut din intrare']
      : ['The building facade seen from the street', 'The ground floor interior seen from the entrance'];
    imgs.forEach((img, i) => {
      assert.ok(img.includes(`alt="${alts[i]}"`), `${lang}: alt din date (${alts[i]})`);
      assert.match(img, /srcset="[^"]+ 320w, [^"]+ 640w, [^"]+ 960w"/);
      assert.match(img, /width="640"/);
      assert.match(img, /height="480"/);
    });
    assert.match(honors, /aria-label="(?:Fotografii|Photos): /);

    // JSON-LD: `award` doar cu premiul câștigat (organizator + an), pe nodul LocalBusiness; nicio nominalizare, niciun Event.
    const expectedAward = `${awardTitle(lang, 'premiu-a')} (${lang === 'ro' ? 'Organizator de test' : 'Test organizer'}, 2026)`;
    for (const file of [L.home, L.events]) {
      const blocks = ldBlocks(read(dir, file));
      const withAward = blocks.filter((b) => 'award' in b);
      assert.equal(withAward.length, 1, `${file}: un singur nod cu award (fără duplicate)`);
      assert.equal(withAward[0]['@type'], 'LocalBusiness');
      assert.deepEqual(withAward[0].award, [expectedAward], `${file}: award`);
      assert.ok(blocks.every((b) => b['@type'] !== 'Event'));
      assert.ok(!JSON.stringify(blocks).includes(nomTitle(lang, 'nom-b')), `${file}: nominalizarea nu intră în JSON-LD`);
    }
    // Paginile fără premii în date (ex. paginile legale) nu primesc cheia.
    const legal = lang === 'ro' ? 'legal/cookies/index.html' : 'en/legal/cookies/index.html';
    assert.ok(ldBlocks(read(dir, legal)).every((b) => !('award' in b)), `${legal}: fără award`);
  }
});

// --- hover și layout pe HTML-ul CONSTRUIT (nu pe șiruri de clase din sursă) -----------------------------------------------------
/** Hrefurile ancorelor dintr-un fragment HTML (potrivire de șiruri, fără RegExp din date). */
function hrefsIn(fragment) {
  const out = [];
  for (let at = fragment.indexOf('<a '); at >= 0; at = fragment.indexOf('<a ', at + 3)) {
    const tag = fragment.slice(at, fragment.indexOf('>', at));
    const h = tag.indexOf('href="');
    if (h >= 0) out.push(tag.slice(h + 6, tag.indexOf('"', h + 6)));
  }
  return out;
}
/** Link intern = cale absolută pe site (`/…`), nu `//host` și nu `https://…`. */
const internalLinks = (fragment) => hrefsIn(fragment).filter((h) => h.startsWith('/') && !h.startsWith('//'));

/** HTML-ul fiecărui element `<tag>` care are exact tokenul de clasă `cls` (cu potrivirea etichetelor imbricate de același fel). */
function elementsWithClass(html, tag, cls) {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  const isOpen = (at) => html.startsWith(open, at) && (html[at + open.length] === ' ' || html[at + open.length] === '>');
  const out = [];
  for (let at = html.indexOf(open); at >= 0; at = html.indexOf(open, at + 1)) {
    if (!isOpen(at)) continue;
    const tagEnd = html.indexOf('>', at);
    const classAttr = /\sclass="([^"]*)"/.exec(html.slice(at, tagEnd));
    if (!classAttr || !classAttr[1].split(/\s+/).includes(cls)) continue;
    let depth = 1;
    let i = tagEnd + 1;
    while (depth > 0) {
      const nextClose = html.indexOf(close, i);
      assert.ok(nextClose >= 0, `${tag}: etichetă neînchisă`);
      let nextOpen = html.indexOf(open, i);
      while (nextOpen >= 0 && nextOpen < nextClose && !isOpen(nextOpen)) nextOpen = html.indexOf(open, nextOpen + 1);
      if (nextOpen >= 0 && nextOpen < nextClose) {
        depth++;
        i = nextOpen + open.length;
      } else {
        depth--;
        i = nextClose + close.length;
      }
    }
    out.push(html.slice(at, i));
  }
  return out;
}

/** Regula: fiecare `card-lift` conține un link intern, fiecare `card-hover` niciunul. Întoarce { lift, hover } = numărul de carduri. */
function checkHoverRule(html, label) {
  let lift = 0;
  let hover = 0;
  for (const tag of ['article', 'li', 'figure']) {
    for (const card of elementsWithClass(html, tag, 'card-lift')) {
      lift++;
      assert.ok(internalLinks(card).length > 0, `${label}: card-lift fără link intern: ${card.slice(0, 120)}`);
    }
    for (const card of elementsWithClass(html, tag, 'card-hover')) {
      hover++;
      assert.deepEqual(internalLinks(card), [], `${label}: card-hover cu link intern: ${card.slice(0, 120)}`);
    }
  }
  return { lift, hover };
}

/** Secțiunea de premii de pe pagina principală: lista, cardurile (cu atributele de date) și pozele. */
function awardsSection(dir, lang) {
  const html = read(dir, LANGS[lang].home);
  const section = html.match(/<section id="premii"[\s\S]*?<\/section>/)[0];
  const ul = section.match(/<ul [^>]*data-cols="(\d)"[^>]*>/);
  assert.ok(ul, `${lang}: lista are data-cols`);
  const items = elementsWithClass(section, 'li', 'card-surface');
  return { section, cols: Number(ul[1]), items, wide: items.map((i) => i.slice(0, i.indexOf('>')).includes('data-wide')), imgs: items.map((i) => (i.match(/<img /g) ?? []).length) };
}

test('layout premii: cardul lat DOAR când primul card (cel mai recent) are poză peisaj; ordine DOM = ordine vizuală; sizes din padding-uri', { timeout: 300_000 }, () => {
  const wideFirst = buildWith([
    { key: 'premiu-a', kind: 'award', date: '2026-11-01', photos: PHOTOS, article: ARTICLE },
    { key: 'nom-b', kind: 'nomination', date: '2026-10-01' },
    { key: 'nom-c', kind: 'nomination', date: '2026-08-01', photos: PHOTOS },
  ]);
  // Poza peisaj doar pe al doilea card: niciun card lat, 3 coloane, poza stă în cardul al doilea.
  const landscapeSecond = buildWith([
    { key: 'premiu-a', kind: 'award', date: '2026-11-01' },
    { key: 'nom-b', kind: 'nomination', date: '2026-10-01', photos: PHOTOS },
    { key: 'nom-c', kind: 'nomination', date: '2026-08-01' },
  ]);
  // Doar poză portret pe primul card: nu e peisaj, deci niciun card lat; poza portret nu se afișează în secțiunea compactă.
  const portraitOnly = buildWith([
    { key: 'premiu-a', kind: 'award', date: '2026-11-01', photos: PORTRAIT_PHOTOS },
    { key: 'nom-b', kind: 'nomination', date: '2026-10-01' },
    { key: 'nom-c', kind: 'nomination', date: '2026-08-01' },
  ]);
  const one = buildWith([{ key: 'premiu-a', kind: 'award', date: '2026-11-01', photos: PHOTOS }]);
  const oneNoPhoto = buildWith([{ key: 'premiu-a', kind: 'award', date: '2026-11-01' }]);
  const two = buildWith([
    { key: 'premiu-a', kind: 'award', date: '2026-11-01' },
    { key: 'nom-b', kind: 'nomination', date: '2026-10-01' },
  ]);
  for (const lang of Object.keys(LANGS)) {
    const a = awardsSection(wideFirst, lang);
    assert.deepEqual(a.wide, [true, false, false], `${lang}: doar primul card e lat`);
    assert.equal(a.cols, 2, `${lang}: restul pe 2 coloane`);
    assert.deepEqual(a.imgs, [1, 0, 1], `${lang}: pozele stau în cardurile lor`);
    assert.ok(a.section.indexOf(awardTitle(lang, 'premiu-a')) < a.section.indexOf(nomTitle(lang, 'nom-b')) && a.section.indexOf(nomTitle(lang, 'nom-b')) < a.section.indexOf(nomTitle(lang, 'nom-c')), `${lang}: ordinea DOM cronologică`);
    assert.ok(!a.section.includes('order-first') && !a.section.includes('order-last'), `${lang}: ordinea vizuală = ordinea DOM (fără order-*)`);
    // sizes: cardul lat 528 px (≥1200) și (100vw - 144px) / 2; cardul îngust pe 2 coloane 524 px și (100vw - 152px) / 2.
    const sizes = [...a.section.matchAll(/ sizes="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(sizes, [
      '(min-width: 1200px) 528px, (min-width: 1024px) calc((100vw - 144px) / 2), calc(100vw - 88px)',
      '(min-width: 1200px) 524px, (min-width: 1024px) calc((100vw - 152px) / 2), calc(100vw - 88px)',
    ], `${lang}: sizes`);

    // Marginea de sus a pozei: doar cardul lat (grilă pe 2 coloane) o anulează la lg; la cardul îngust poza rămâne sub text, cu mt-4.
    const imgClasses = (items) => items.flatMap((i) => [...i.matchAll(/<img [^>]*>/g)].map((m) => (/\sclass="([^"]*)"/.exec(m[0])?.[1] ?? '').split(/\s+/)));
    const [wideImg, narrowImg] = imgClasses(a.items);
    assert.ok(wideImg.includes('mt-4') && wideImg.includes('lg:mt-0'), `${lang}: poza cardului lat: mt-4 + lg:mt-0`);
    assert.ok(narrowImg.includes('mt-4') && !narrowImg.includes('lg:mt-0'), `${lang}: poza cardului îngust: mt-4, fără lg:mt-0`);

    const b = awardsSection(landscapeSecond, lang);
    assert.deepEqual(imgClasses(b.items).map((c) => c.includes('lg:mt-0')), [false], `${lang}: poza din card îngust fără lg:mt-0`);
    assert.deepEqual(b.wide, [false, false, false], `${lang}: poză peisaj pe al doilea card => niciun card lat`);
    assert.equal(b.cols, 3, `${lang}: fără card lat, 3 carduri pe 3 coloane`);
    assert.deepEqual(b.imgs, [0, 1, 0], `${lang}: poza e în al doilea card`);
    assert.ok(b.section.includes('(min-width: 1200px) 328px, (min-width: 1024px) calc((100vw - 216px) / 3)'), `${lang}: sizes pe 3 coloane`);

    const c = awardsSection(portraitOnly, lang);
    assert.deepEqual(c.wide, [false, false, false], `${lang}: doar poză portret => niciun card lat`);
    assert.equal(c.cols, 3);
    assert.ok(!c.section.includes('<img'), `${lang}: poza portret nu apare în secțiunea compactă`);

    const d = awardsSection(one, lang);
    assert.deepEqual([d.wide, d.cols, d.items.length], [[true], 2, 1], `${lang}: un singur card cu poză peisaj e lat`);
    const e = awardsSection(oneNoPhoto, lang);
    assert.deepEqual([e.wide, e.cols, e.items.length], [[false], 1, 1], `${lang}: un singur card fără poză: o coloană`);
    const f = awardsSection(two, lang);
    assert.deepEqual([f.wide, f.cols, f.items.length], [[false, false], 2, 2], `${lang}: două carduri fără poză: 2 coloane`);
  }
});

test('hover pe HTML-ul construit: card-lift = card cu link intern, card-hover = fără (premii, arhivă, Jurnal, galerie)', { timeout: 300_000 }, () => {
  const dir = buildWith([
    { key: 'premiu-a', kind: 'award', date: '2026-11-01', photos: PHOTOS, article: ARTICLE },
    { key: 'nom-b', kind: 'nomination', date: '2026-10-01' },
    { key: 'nom-c', kind: 'nomination', date: '2026-08-01', photos: PHOTOS },
  ]);
  for (const [lang, L] of Object.entries(LANGS)) {
    // Pagina principală: doar premiul cu articol are link intern.
    const home = awardsSection(dir, lang);
    assert.deepEqual(checkHoverRule(home.section, `${lang} acasă`), { lift: 1, hover: 2 });
    assert.ok(elementsWithClass(home.section, 'li', 'card-lift')[0].includes(awardTitle(lang, 'premiu-a')), `${lang}: card-lift e premiul cu articol`);
    // Pagina Evenimente (ArchiveCard): 1 card cu articol, 3 fără (inclusiv evenimentul de test).
    assert.deepEqual(checkHoverRule(read(dir, L.events), `${lang} evenimente`), { lift: 1, hover: 3 });
    // Jurnal: cardul listei duce la articol; galeria articolului: fiecare poză e link spre varianta mare.
    const journal = lang === 'ro' ? 'jurnal' : 'en/journal';
    const list = checkHoverRule(read(dir, `${journal}/index.html`), `${lang} jurnal`);
    assert.ok(list.lift >= 1 && list.hover === 0, `${lang}: lista Jurnalului: ${JSON.stringify(list)}`);
    const article = checkHoverRule(read(dir, `${journal}/${ARTICLE}/index.html`), `${lang} articol`);
    assert.ok(article.lift >= 1 && article.hover === 0, `${lang}: galeria articolului: ${JSON.stringify(article)}`);
  }
});

test('doar o nominalizare: secțiunea apare, dar award lipsește din JSON-LD', { timeout: 300_000 }, () => {
  const dir = buildWith([{ key: 'nom-solo', kind: 'nomination', date: '2026-10-01' }]);
  for (const [lang, L] of Object.entries(LANGS)) {
    for (const file of [L.home, L.events]) {
      const html = read(dir, file);
      assert.ok(visibleText(html).includes(nomTitle(lang, 'nom-solo')), `${file}: nominalizarea apare`);
      for (const node of ldBlocks(html)) assert.ok(!('award' in node), `${file}: fără award`);
    }
    assert.ok(read(dir, L.home).includes('id="premii"'), `${lang}: secțiunea pe pagina principală`);
    assert.ok(read(dir, L.events).includes('id="events-honors-title"'), `${lang}: secțiunea pe pagina Evenimente`);
  }
});

test('doar un eveniment (fără premii și nominalizări): niciun urmă de secțiuni, de award sau de promisiuni în metadate', { timeout: 300_000 }, () => {
  const dir = buildWith([]);
  for (const [lang, L] of Object.entries(LANGS)) {
    for (const file of [L.home, L.events]) {
      const html = read(dir, file);
      const text = visibleText(html);
      assert.ok(!html.includes('id="premii"') && !html.includes('awards-title') && !html.includes('events-honors-title'), `${file}: fără secțiunea/containerul premiilor`);
      for (const title of [RO_EN.ro['events.honorsTitle'], RO_EN.en['events.honorsTitle'], RO_EN.ro['events.honorsListAria'], RO_EN.en['events.honorsListAria']]) {
        assert.ok(!text.includes(title) && !decode(html).includes(title), `${file}: „${title}” nu trebuie să apară`);
      }
      for (const node of ldBlocks(html)) assert.ok(!('award' in node), `${file}: cheia award în JSON-LD`);
      // metadate: title, description, og, twitter
      const metas = [...html.matchAll(/<meta [^>]*>/g)].map((m) => m[0]).filter((m) => /(?:name|property)="(?:description|og:title|og:description|twitter:title|twitter:description)"/.test(m));
      const all = [...metas.map((m) => decode(m.match(/content="([^"]*)"/)[1])), decode(html.match(/<title>([^<]*)<\/title>/)[1])].join(' | ');
      if (file === L.events) assert.ok(!/premi|award|nominal/i.test(all), `${file}: promisiune falsă în metadate: ${all}`);
    }
    const events = read(dir, L.events);
    assert.ok(visibleText(events).includes(eventTitle(lang)), `${lang}: evenimentul apare în arhivă`);
    const main = events.slice(events.indexOf('<main'), events.indexOf('</main>'));
    assert.ok(!/<img /.test(main), `${lang}: fără poze`);
    const text = visibleText(main);
    for (const bad of [/\bTBD\b/i, /\bTODO\b/i, /în curând/i, /coming soon/i, /\bplaceholder\b/i, /\bLIVE\b/, /lorem/i]) assert.ok(!bad.test(text), `${lang}: ${bad} în pagină`);
    for (const word of ['calendar', 'abon', 'subscribe', 'înscri', 'sign up', 'RSVP']) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `${lang}: „${word}” în pagină`);
  }
});

test('conținut real: SHARE (premiu câștigat, primul, cu poză și link spre articol), cele 2 premii din 29 sept. 2026 și FOMO, în ordine; JSON-LD cu 3 premii; fără „finalist”, „Grand Award” / „40%”', { timeout: 300_000 }, () => {
  const r = build({ root: ROOT });
  dirs.push(r.dir);
  assert.equal(r.status, 0, r.output);
  const T = {
    ro: {
      share: 'SHARE Architecture Awards 2026', office: 'Office & Mixed-Use Award', impact: 'IMPACT AWARD', fomo: 'FOMO', d1: '4 decembrie 2026', d2: '29 septembrie 2026',
      kind: 'Premiu', categorie: 'Office, Civic and Community, Commercial and Production', anuntat: 'anunțați pe 4 decembrie 2026, la Royal Academy of Arts',
      articlePath: '/jurnal/avram-iancu-17-hub-castigator-share-architecture-awards-2026/', articleLink: 'Citește despre premiu în Jurnal →',
      shareAlt: 'Pe scenă, un bărbat ține un trofeu din lemn, lângă o femeie și un bărbat care aplaudă; pe ecran, proiectul Avram Iancu 17 HUB',
      journalFiles: ['jurnal/index.html', 'jurnal/avram-iancu-17-hub-castigator-share-architecture-awards-2026/index.html'],
    },
    en: {
      share: 'SHARE Architecture Awards 2026', office: 'Office & Mixed-Use Award', impact: 'IMPACT AWARD', fomo: 'FOMO', d1: 'December 4, 2026', d2: 'September 29, 2026',
      kind: 'Award', categorie: 'Office, Civic and Community, Commercial and Production', anuntat: 'announced on December 4, 2026, at the Royal Academy of Arts',
      articlePath: '/en/journal/avram-iancu-17-hub-castigator-share-architecture-awards-2026/', articleLink: 'Read about the award in the Journal →',
      shareAlt: 'On stage, a man holds a wooden trophy beside a woman and an applauding man; the screen shows the Avram Iancu 17 HUB project',
      journalFiles: ['en/journal/index.html', 'en/journal/avram-iancu-17-hub-castigator-share-architecture-awards-2026/index.html'],
    },
  };
  for (const [lang, L] of Object.entries(LANGS)) {
    const t = T[lang];
    const events = read(r.dir, L.events);
    const text = visibleText(events);
    assert.ok(events.includes('id="events-honors-title"'), `${lang}: secțiunea de premii`);
    const idx = [t.share, t.office, t.impact, t.fomo].map((s) => text.indexOf(s));
    assert.ok(idx.every((i) => i >= 0), `${lang}: toate intrările apar: ${idx}`);
    assert.deepEqual([...idx].sort((a, b) => a - b), idx, `${lang}: ordinea SHARE, Office, Impact, FOMO`);
    assert.ok(text.includes(t.d1) && text.includes(t.d2), `${lang}: datele afișate`);
    // SHARE: premiu câștigat, anunțat pe 4 decembrie la Royal Academy of Arts (nu la Barbican); DEVO, forma din articolul oficial.
    assert.ok(text.includes('Royal Academy of Arts'), `${lang}: locul ceremoniei SHARE`);
    assert.ok(text.includes(t.categorie) && text.includes('Ready to Build'), `${lang}: categoria și secțiunea câștigate`);
    assert.ok(text.includes('DEVO 2026 – Major Construction and Development Forum'), `${lang}: forma oficială DEVO`);
    assert.ok(!text.includes('Projects Forum'), `${lang}: „Projects Forum” nu e forma oficială`);
    assert.ok(text.includes(t.anuntat), `${lang}: „${t.anuntat}”`);
    // SHARE e premiu (nu nominalizare): eticheta cardului, primul în listă
    const shareCard = events.split('<article').slice(1).find((a) => a.includes('SHARE Architecture Awards 2026:'));
    assert.ok(shareCard, `${lang}: cardul SHARE`);
    assert.ok(textOf(shareCard.slice(shareCard.indexOf('>') + 1)).startsWith(`${t.kind} · ${t.d1}`), `${lang}: SHARE e etichetat „${t.kind}”: ${textOf(shareCard.slice(shareCard.indexOf('>') + 1)).slice(0, 60)}`);
    assert.ok(events.indexOf(shareCard) < events.indexOf(events.split('<article').slice(1).find((a) => a.includes('Mixed-Use Award'))), `${lang}: SHARE înaintea premiilor din septembrie`);
    // linkuri oficiale externe + linkul spre articolul din Jurnal (intern, fără filă nouă)
    for (const href of ['https://romaniaconstruieste.ro/proiectele-finaliste-romanian-awards-for-construction-and-development-2026/', 'https://awards.share-architects.com/winners-2026/']) {
      assert.ok(events.includes(`<a href="${href}" target="_blank" rel="noopener noreferrer"`), `${lang}: ${href}`);
    }
    assert.ok(!events.includes('awards.share-architects.com/projects/'), `${lang}: linkul vechi de finalist a dispărut`);
    assert.equal(anchorTo(shareCard, t.articlePath), t.articleLink, `${lang}: link spre articol în cardul SHARE`);
    assert.ok(shareCard.includes(`<a href="${t.articlePath}" class=`), `${lang}: linkul spre articol e intern (fără filă nouă)`);
    // poza SHARE: aceeași ca poza principală a articolului, cu alt-ul din articol
    const shareImg = [...shareCard.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
    assert.equal(shareImg.length, 1, `${lang}: o poză pe cardul SHARE`);
    assert.ok(shareImg[0].includes(`alt="${t.shareAlt}"`) && shareImg[0].includes('00-echipa-scena'), `${lang}: poza și alt-ul SHARE`);
    // poza portret: WebP generat, raport 3:4
    const main = events.slice(events.indexOf('<main'), events.indexOf('</main>'));
    const imgs = [...main.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
    assert.equal(imgs.length, 2, `${lang}: două poze (SHARE + premiul Office)`);
    const portrait = imgs.filter((i) => i.includes('premii-romanian-awards-2026'));
    assert.equal(portrait.length, 1, `${lang}: poza portret a premiului Office`);
    assert.match(portrait[0], /srcset="[^"]*\.webp[^"]*"/);
    assert.match(portrait[0], /width="480"/);
    assert.match(portrait[0], /height="640"/);
    // pagina principală: secțiunea compactă cu link spre pagina Evenimente
    const section = read(r.dir, L.home).match(/<section id="premii"[\s\S]*?<\/section>/)?.[0];
    assert.ok(section, `${lang}: secțiunea pe pagina principală`);
    assert.equal(anchorTo(section, L.eventsPath), L.eventsLink, `${lang}: link „${L.eventsLink}” spre ${L.eventsPath} în secțiunea de premii`);
    // Singura secțiune de premii, imediat după hero și înaintea verticalelor/spațiilor; cardul Evenimente duce la pagină.
    const homeHtml = read(r.dir, L.home);
    assert.equal(homeHtml.split('id="premii"').length - 1, 1, `${lang}: un singur id="premii"`);
    assert.equal(homeHtml.split('id="awards-title"').length - 1, 1, `${lang}: un singur titlu de premii`);
    const at = homeHtml.indexOf('id="premii"');
    for (const id of ['verticale', 'spatii', 'poveste']) assert.ok(at < homeHtml.indexOf(`id="${id}"`), `${lang}: premiile înainte de #${id}`);
    assert.ok(homeHtml.indexOf('id="hero"') < at, `${lang}: premiile după hero`);
    const cardStart = homeHtml.indexOf('data-interest="evenimente"');
    const evCard = homeHtml.slice(cardStart, homeHtml.indexOf('</article>', cardStart));
    assert.equal(anchorTo(evCard, L.eventsPath), L.seeEvents, `${lang}: cardul Evenimente: link „${L.seeEvents}” spre ${L.eventsPath}`);
    // Pagina Evenimente: cale înapoi acasă și contact direct.
    const evPage = read(r.dir, L.events);
    const evMain = evPage.slice(evPage.indexOf('<main'), evPage.indexOf('</main>'));
    assert.ok(evMain.includes(`<a href="${L.homePath}"`), `${lang}: breadcrumb spre acasă`);
    const ctaStart = evMain.indexOf('id="events-cta-title"');
    assert.ok(ctaStart > 0, `${lang}: blocul final`);
    const cta = evMain.slice(ctaStart);
    const back = anchorWithText(cta, L.backHome);
    assert.ok(back, `${lang}: „${L.backHome}” în blocul final`);
    assert.equal(back.href, L.homePath, `${lang}: „${L.backHome}” duce acasă`);
    assert.ok(cta.includes('href="tel:+40746123553"') && cta.includes('href="mailto:office@ai17hub.ro"'), `${lang}: telefon și email în blocul final`);
    assert.equal([...section.matchAll(/<li /g)].length, 3, `${lang}: 3 intrări (SHARE + 2 premii)`);
    // pagina principală: SHARE primul, ca premiu, cu poză și link spre articol
    const homeShare = section.split('<li ')[1];
    assert.ok(textOf(homeShare.slice(homeShare.indexOf('>') + 1)).startsWith(`${t.kind} · ${t.d1}`) && homeShare.includes('SHARE Architecture Awards 2026:'), `${lang}: SHARE primul, ca premiu, pe pagina principală`);
    assert.equal(anchorTo(homeShare, t.articlePath), t.articleLink, `${lang}: link spre articol în cardul SHARE de pe pagina principală`);
    assert.ok(homeShare.includes(`alt="${t.shareAlt}"`) && homeShare.includes('00-echipa-scena'), `${lang}: poza SHARE pe pagina principală`);
    // JSON-LD: cele 3 premii câștigate, cele mai noi primele, fără duplicate
    for (const file of [L.home, L.events]) {
      const withAward = ldBlocks(read(r.dir, file)).filter((b) => 'award' in b);
      assert.equal(withAward.length, 1, `${file}: un nod cu award`);
      const award = withAward[0].award;
      assert.equal(award.length, 3, `${file}: exact 3 premii`);
      assert.equal(new Set(award).size, 3, `${file}: fără duplicate`);
      assert.ok(award[0].startsWith('SHARE Architecture Awards 2026:') && award[0].endsWith('(2026)'), `${file}: SHARE primul: ${award[0]}`);
      assert.ok(award[1].startsWith(t.office) && award[2].startsWith(t.impact), `${file}: ordinea premiilor`);
    }
    // „finalist” nu apare în textul vizibil (nici în atributele pe care le controlăm) pe cele 4 pagini + cele 4 pagini de Jurnal;
    // singura excepție: adresa oficială a articolului romaniaconstruieste.ro, al cărei slug conține „finaliste” (nu o putem schimba).
    for (const file of [L.home, L.events, ...t.journalFiles]) {
      const html = read(r.dir, file).split(EXTERNAL_FINALISTE_URL).join('');
      assert.ok(!html.toLowerCase().includes('finalist'), `${file}: „finalist” în HTML`);
    }
  }
  // Absențe în conținutul build-ului (nu în CSS, unde „40%” apare în keyframes): „Grand Award” (= Project of the Year, alt proiect) și cifra fără sursă.
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  for (const f of walk(r.dir).filter((p) => /\.(?:html|xml|json|txt)$/.test(p))) {
    const s = readFileSync(f, 'utf8');
    assert.ok(!/Grand Award/i.test(s), `${f}: „Grand Award”`);
    assert.ok(!/40\s*%/.test(s), `${f}: „40%”`);
  }
  // Doar variantele WebP ale pozei: JPG-ul original (~170 KB) nu trebuie emis în dist/_astro (un upgrade Astro care schimbă simbolul
  // intern `astro:image-asset:raw-src`, folosit în src/lib/content.ts, l-ar readuce în tăcere). Pozele trebuie să fie totuși acolo.
  const astroFiles = readdirSync(join(r.dir, '_astro'));
  const premii = astroFiles.filter((n) => n.startsWith('premii-romanian-awards-2026.'));
  assert.ok(premii.some((n) => n.endsWith('.webp')), 'variantele WebP ale pozei lipsesc din dist/_astro');
  assert.deepEqual(premii.filter((n) => /^premii-romanian-awards-2026\.[^_.]+\.jpg$/.test(n)), [], 'JPG-ul original nu trebuie emis în dist/_astro');
});

test('poze pe card: o singură poză portret => 3:4 fără decupare; o singură poză peisaj și un set mixt rămân în grila 4:3', { timeout: 300_000 }, () => {
  const portrait = '../../assets/uploads/premii-romanian-awards-2026.jpg';
  const landscape = '../../assets/renders/hub-exterior.jpg';
  const item = (p, i) => `  - image: "${p}"\n    alt: "ALT${i + 1}"\n`;
  const photos = (...paths) => 'photos:\n' + paths.map((p, i) => item(p, i)).join('');
  const dir = buildWith([
    { key: 'solo-portret', kind: 'award', date: '2026-11-03', photos: photos(portrait) },
    { key: 'solo-peisaj', kind: 'award', date: '2026-11-02', photos: photos(landscape) },
    { key: 'mixt', kind: 'award', date: '2026-11-01', photos: photos(portrait, landscape) },
  ]);
  for (const [lang, L] of Object.entries(LANGS)) {
    const honors = read(dir, L.events).match(/<section[^>]*aria-labelledby="events-honors-title"[\s\S]*?<\/section>/)[0];
    const card = (key) => honors.split('<article').find((a) => a.includes(awardTitle(lang, key)));
    const [solo, peisaj, mixt] = ['solo-portret', 'solo-peisaj', 'mixt'].map(card);
    for (const [name, c] of Object.entries({ solo, peisaj, mixt })) assert.ok(c, `${lang}: cardul ${name}`);

    const imgsOf = (c) => [...c.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
    // portret singur: raport nativ 3:4, lățime limitată, srcset 240/480/768 WebP
    assert.equal(imgsOf(solo).length, 1);
    assert.match(imgsOf(solo)[0], /aspect-\[3\/4\]/, `${lang}: poza portret are aspect-[3/4]`);
    assert.ok(!/aspect-\[4\/3\]/.test(imgsOf(solo)[0]), `${lang}: poza portret nu e forțată la 4:3 (se decupa)`);
    assert.match(imgsOf(solo)[0], /srcset="[^"]+\.webp 240w, [^"]+\.webp 480w, [^"]+\.webp 768w"/);
    assert.match(solo, /<ul class="[^"]*sm:max-w-sm[^"]*"/, `${lang}: lista cu poza portret are lățime maximă`);
    // peisaj singur: neschimbat (4:3, 320/640/960), fără lățime maximă
    assert.equal(imgsOf(peisaj).length, 1);
    assert.match(imgsOf(peisaj)[0], /aspect-\[4\/3\]/, `${lang}: poza peisaj rămâne 4:3`);
    assert.ok(!/aspect-\[3\/4\]/.test(imgsOf(peisaj)[0]));
    assert.match(imgsOf(peisaj)[0], /srcset="[^"]+ 320w, [^"]+ 640w, [^"]+ 960w"/);
    assert.ok(!peisaj.includes('sm:max-w-sm'), `${lang}: peisajul nu primește max-w-sm`);
    // două poze, una portret: toate în grila 4:3 (3:4 doar pentru o poză portret SINGURĂ)
    assert.equal(imgsOf(mixt).length, 2);
    for (const img of imgsOf(mixt)) {
      assert.match(img, /aspect-\[4\/3\]/, `${lang}: setul mixt rămâne în grila 4:3`);
      assert.ok(!/aspect-\[3\/4\]/.test(img));
    }
  }
});

test('izolare: build-urile din copie nu scriu în node_modules/.astro al repo-ului real', () => {
  const store = join(ROOT, 'node_modules/.astro/data-store.json');
  if (!existsSync(store)) return;
  const text = readFileSync(store, 'utf8');
  for (const marker of ['ev-test', 'nom-solo', 'premiu-a', 'Test venue']) assert.ok(!text.includes(marker), `data-store real conține „${marker}”`);
});
