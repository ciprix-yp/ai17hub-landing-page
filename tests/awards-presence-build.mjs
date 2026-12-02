// Teste de PREZENȚĂ pentru premii și nominalizări (secțiunea de pe pagina principală, pagina Evenimente, `award` în JSON-LD).
// Rulare explicită (două build-uri `astro build`, mai lente decât restul suitei; NU e importat din capture-form.test.mjs):
//   node --test tests/awards-presence-build.mjs
//
// Mecanism: `src/content/` nu se atinge. Fiecare scenariu face o COPIE TEMPORARĂ a proiectului (src/, astro.config.mjs,
// package.json, tsconfig.json copiate; node_modules/ și public/ doar legate simbolic), pune intrările de test în
// `<copie>/src/content/archive/` (alături de FOMO real) și rulează build-ul cu `cwd` pe copie (`build({ root })` din
// legal-build.mjs). Copia și rezultatul se șterg la final. Absența (doar FOMO) e testată în events-build.mjs.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, read } from './legal-build.mjs';
import { decodeEntities, stripElements } from './html-helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const decode = decodeEntities;
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const visibleText = (html) => decode(stripElements(html, ['script', 'style']).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

const PHOTOS = `photos:
  - image: "../../assets/renders/hub-exterior.jpg"
    alt: "ALT1"
  - image: "../../assets/renders/parter-01.jpg"
    alt: "ALT2"
`;

/** Un fișier de intrare de test (frontmatter plat); `photos` = blocul YAML, opțional. */
function entry(lang, { key, kind, date, organizer, photos = '' }) {
  const ro = lang === 'ro';
  const label = ro ? { award: 'Premiu', nomination: 'Nominalizare' }[kind] : { award: 'Award', nomination: 'Nomination' }[kind];
  const alt1 = ro ? 'Fațada clădirii văzută din stradă' : 'The building facade seen from the street';
  const alt2 = ro ? 'Interiorul parterului, văzut din intrare' : 'The ground floor interior seen from the entrance';
  return `---
slug: ${key}
title: "${label} de test ${key}"
description: "Intrare de test pentru build, existentă doar în copia temporară."
kind: ${kind}
date: "${date}"
place: "${ro ? 'Locul de test' : 'Test venue'}"
${organizer ? `organizer: "${ro ? 'Organizator de test' : 'Test organizer'}"\n` : ''}summary: "${ro ? 'Rezumat de test suficient de lung pentru limita minimă a schemei.' : 'Test summary that is long enough for the schema minimum length.'}"
${photos.replace('ALT1', alt1).replace('ALT2', alt2)}---
`;
}

const dirs = [];
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** Copie temporară a proiectului cu intrările date; întoarce directorul build-ului (dist). */
function buildWith(entries) {
  const copy = mkdtempSync(join(tmpdir(), 'ai17-awards-src-'));
  dirs.push(copy);
  cpSync(join(ROOT, 'src'), join(copy, 'src'), { recursive: true });
  for (const f of ['astro.config.mjs', 'package.json', 'tsconfig.json']) cpSync(join(ROOT, f), join(copy, f));
  symlinkSync(join(ROOT, 'node_modules'), join(copy, 'node_modules'));
  symlinkSync(join(ROOT, 'public'), join(copy, 'public'));
  for (const e of entries) {
    for (const lang of ['ro', 'en']) writeFileSync(join(copy, 'src/content/archive', `${e.key}.${lang}.md`), entry(lang, e));
  }
  const r = build({ root: copy });
  dirs.push(r.dir);
  assert.equal(r.status, 0, r.output);
  return r.dir;
}

const LANGS = {
  ro: { home: 'index.html', events: 'evenimente/index.html', eventsPath: '/evenimente/', viewAll: 'Vezi toate', title: 'Premii și nominalizări' },
  en: { home: 'en/index.html', events: 'en/events/index.html', eventsPath: '/en/events/', viewAll: 'View all', title: 'Awards & nominations' },
};
const awardTitle = (lang, key) => `${lang === 'ro' ? 'Premiu' : 'Award'} de test ${key}`;
const nomTitle = (lang, key) => `${lang === 'ro' ? 'Nominalizare' : 'Nomination'} de test ${key}`;

test('premiu + 3 nominalizări (premiul cu 2 poze): secțiunea apare, maxim 3 pe pagina principală, award în JSON-LD fără nominalizări', { timeout: 300_000 }, () => {
  const dir = buildWith([
    { key: 'premiu-a', kind: 'award', date: '2026-11-01', organizer: true, photos: PHOTOS },
    { key: 'nom-b', kind: 'nomination', date: '2026-10-01' },
    { key: 'nom-c', kind: 'nomination', date: '2026-08-01' },
    { key: 'nom-d', kind: 'nomination', date: '2026-06-01' },
  ]);
  for (const [lang, L] of Object.entries(LANGS)) {
    // Pagina principală: secțiune compactă, cele mai recente 3, link „Vezi toate” spre pagina Evenimente.
    const home = read(dir, L.home);
    const section = home.match(/<section id="premii"[\s\S]*?<\/section>/)?.[0];
    assert.ok(section, `${lang}: secțiunea de premii pe pagina principală`);
    assert.equal([...section.matchAll(/<li /g)].length, 3, `${lang}: maxim 3 intrări`);
    const text = decode(section.replace(/<[^>]+>/g, ' '));
    for (const k of [awardTitle(lang, 'premiu-a'), nomTitle(lang, 'nom-b'), nomTitle(lang, 'nom-c')]) assert.ok(text.includes(k), `${lang}: ${k}`);
    assert.ok(!text.includes(nomTitle(lang, 'nom-d')), `${lang}: a patra intrare nu apare pe pagina principală`);
    assert.ok(text.includes(L.title), `${lang}: titlul secțiunii`);
    assert.match(section, new RegExp(`<a href="${L.eventsPath}"[^>]*>\\s*${L.viewAll}\\s*</a>`), `${lang}: link „${L.viewAll}”`);
    assert.ok(section.indexOf(awardTitle(lang, 'premiu-a')) < section.indexOf(nomTitle(lang, 'nom-b')), `${lang}: cele mai noi primele`);
    assert.ok(!/position:\s*(?:fixed|sticky)|animation/i.test(section), `${lang}: nu e banner`);

    // Pagina Evenimente: toate cele 4 intrări, premiul cu 2 poze (srcset, alt din date, dimensiuni declarate).
    const events = read(dir, L.events);
    assert.ok(events.includes('id="events-honors-title"'), `${lang}: secțiunea de premii pe pagina Evenimente`);
    assert.ok(events.includes('id="events-archive-title"'), `${lang}: arhiva de evenimente (FOMO) rămâne`);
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
