import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { z } from 'astro/zod';
import { COLLECTIONS, makeSchemas } from '../src/lib/content-schemas.ts';
import { langFromFilePath, keyFromFilePath, PAGE_COLLECTIONS, validateContent } from '../src/lib/content-validate.ts';

const FIXTURES = new URL('./fixtures/content/', import.meta.url);
/** Colecțiile cu fixture-uri: paginile din PAGE_COLLECTIONS se verifică pe conținutul real (tests/page-content.test.mjs). */
const FIXTURE_COLLECTIONS = COLLECTIONS.filter((c) => !Object.hasOwn(PAGE_COLLECTIONS, c));
// `image()` din Astro nu rulează în node --test: înlocuitor care acceptă un string (calea).
const schemas = makeSchemas(() => z.string());

/** Frontmatter minim (`cheie: valoare`, scalari), suficient pentru fixture-uri. */
function parseFrontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  assert.ok(m, 'fixture fără frontmatter');
  const data = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    const raw = line.slice(i + 1).trim();
    data[line.slice(0, i).trim()] = raw === 'true' ? true : raw === 'false' ? false : raw !== '' && !isNaN(Number(raw)) ? Number(raw) : raw;
  }
  return data;
}

function loadFixtures() {
  const out = [];
  for (const collection of FIXTURE_COLLECTIONS) {
    for (const name of readdirSync(new URL(`${collection}/`, FIXTURES))) {
      const filePath = `${collection}/${name}`;
      out.push({ collection, filePath, data: parseFrontmatter(readFileSync(new URL(filePath, FIXTURES), 'utf8')) });
    }
  }
  return out;
}

const fixtures = loadFixtures();
const dataOf = (collection) => fixtures.find((f) => f.collection === collection && f.filePath.endsWith('.ro.md')).data;

test('fiecare colecție are fixture-uri și toate trec schema', () => {
  for (const c of FIXTURE_COLLECTIONS) assert.ok(fixtures.some((f) => f.collection === c), `fără fixture pentru ${c}`);
  for (const f of fixtures) {
    const r = schemas[f.collection].safeParse(f.data);
    assert.ok(r.success, `${f.filePath}: ${r.error?.message}`);
  }
});

test('fixture-urile sunt marcate ca exemple', () => {
  for (const f of fixtures) assert.match(f.data.title, /^(Exemplu|Example)/, f.filePath);
});

test('slug cu diacritice sau majuscule e respins', () => {
  for (const bad of ['spațiu', 'Incubare', 'doua--cratime', '-x', 'a b', '']) {
    assert.equal(schemas.pages.safeParse({ ...dataOf('pages'), slug: bad }).success, false, bad);
  }
});

test('lipsa title sau description e respinsă', () => {
  for (const c of FIXTURE_COLLECTIONS) {
    const { title: _t, ...noTitle } = dataOf(c);
    const { description: _d, ...noDesc } = dataOf(c);
    assert.equal(schemas[c].safeParse(noTitle).success, false, `${c} fără title`);
    assert.equal(schemas[c].safeParse(noDesc).success, false, `${c} fără description`);
  }
});

test('preț negativ, unitate necunoscută și priceMax < price sunt respinse', () => {
  const ok = dataOf('packages');
  assert.equal(schemas.packages.safeParse({ ...ok, price: -1 }).success, false);
  assert.equal(schemas.packages.safeParse({ ...ok, unit: 'year' }).success, false);
  assert.equal(schemas.packages.safeParse({ ...ok, priceMax: 50 }).success, false);
  assert.equal(schemas.packages.safeParse({ ...ok, priceMax: undefined }).success, true);
});

test('date invalidă în journal e respinsă', () => {
  const ok = dataOf('journal');
  assert.equal(schemas.journal.safeParse({ ...ok, date: 'nu-e-data' }).success, false);
  assert.equal(schemas.journal.safeParse({ ...ok, date: '2026-13-45' }).success, false);
  assert.equal(schemas.journal.safeParse({ ...ok, date: '2026-02-03' }).success, true);
});

test('alte câmpuri specifice: serviceType, level, url', () => {
  assert.equal(schemas.services.safeParse({ ...dataOf('services'), serviceType: 'altceva' }).success, false);
  assert.equal(schemas.spaces.safeParse({ ...dataOf('spaces'), level: -1 }).success, false);
  assert.equal(schemas.partners.safeParse({ ...dataOf('partners'), url: 'http://example.com' }).success, false);
});

test('langFromFilePath și keyFromFilePath', () => {
  assert.equal(langFromFilePath('src/content/pages/incubation.ro.md'), 'ro');
  assert.equal(langFromFilePath('pages/incubation.en.md'), 'en');
  assert.equal(keyFromFilePath('src/content/pages/incubation.ro.md'), 'incubation');
  for (const bad of ['incubation.md', 'incubation.fr.md', 'incubation.ro.mdx', 'README.md', 'x.ro.md.bak', '']) {
    assert.throws(() => langFromFilePath(bad), /invalid/, bad);
    assert.throws(() => keyFromFilePath(bad), /invalid/, bad);
  }
});

test('keyFromFilePath: cheia trebuie să fie kebab-case (fără puncte, majuscule sau underscore)', () => {
  for (const bad of ['x.ro.en.md', 'pages/Incubation.ro.md', 'pages/a_b.en.md', 'pages/.ro.md']) {
    assert.throws(() => keyFromFilePath(bad), /invalid/, bad);
  }
  assert.throws(() => keyFromFilePath('pages/x.ro.en.md'), /Cheie invalidă în numele fișierului/);
  assert.equal(keyFromFilePath('pages/digital-lab.ro.md'), 'digital-lab');
});

test('getContent: fără fallback la entry.id, cere filePath', () => {
  const src = readFileSync(new URL('../src/lib/content.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('?? entry.id'));
  assert.match(src, /nu are filePath/);
});

test('content.config.ts: colecții explicite, fără wrapper de loader', () => {
  const src = readFileSync(new URL('../src/content.config.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('readdirSync') && !src.includes('Object.fromEntries'));
  for (const n of COLLECTIONS) {
    assert.match(src, new RegExp(`(?:\\b|')${n}'?: defineCollection\\(`), n);
  }
});

const entry = (collection, key, lang, slug) => ({ collection, key, lang, slug });
const pair = (collection, key, ro, en) => [entry(collection, key, 'ro', ro), entry(collection, key, 'en', en)];

function fixtureEntries() {
  return fixtures.map((f) => {
    const file = f.filePath.split('/')[1];
    return entry(f.collection, keyFromFilePath(file), langFromFilePath(file), f.data.slug);
  });
}

test('validator: fixture-urile sunt valide', () => {
  assert.deepEqual(validateContent(fixtureEntries()), []);
});

test('validator: cheie doar în RO sau doar în EN -> eroare cu colecție și fișier', () => {
  const errs = validateContent([entry('journal', 'x', 'ro', 'x-ro')]);
  assert.equal(errs.length, 1);
  assert.match(errs[0], /journal\/x\.en\.md/);
  assert.match(errs[0], /lipsește/);
  const errs2 = validateContent([entry('journal', 'x', 'en', 'x-en')]);
  assert.match(errs2[0], /journal\/x\.ro\.md/);
});

test('validator: slug diferit de hartă -> eroare', () => {
  const errs = validateContent(pair('pages', 'incubation', 'incubari', 'incubation'));
  assert.equal(errs.length, 1);
  assert.match(errs[0], /pages\/incubation\.ro\.md/);
  assert.match(errs[0], /„incubare”/);
  const errsEn = validateContent(pair('pages', 'incubation', 'incubare', 'incubating'));
  assert.match(errsEn[0], /pages\/incubation\.en\.md/);
  assert.deepEqual(validateContent(pair('pages', 'incubation', 'incubare', 'incubation')), []);
});

test('validator: rutele dinamice și cheile din afara hărții au slug liber (kebab-case)', () => {
  assert.deepEqual(validateContent(pair('journal', 'article', 'orice-slug', 'orice-slug')), []);
  assert.deepEqual(validateContent(pair('pages', 'ceva-nou', 'orice', 'anything')), []);
  assert.match(validateContent(pair('journal', 'a', 'Slug Rău', 'ok'))[0], /invalid/);
});

test('validator: la journal slug-ul RO e identic cu cel EN (sitemap-ul leagă perechea doar așa)', () => {
  const errs = validateContent(pair('journal', 'a', 'un-articol', 'an-article'));
  assert.equal(errs.length, 1);
  assert.match(errs[0], /journal\/a\.en\.md.*„an-article”.*diferă.*RO.*„un-articol”/);
  assert.deepEqual(validateContent(pair('journal', 'a', 'acelasi', 'acelasi')), []);
  // alte colecții își păstrează slug-urile traduse
  assert.deepEqual(validateContent(pair('partners', 'a', 'un-partener', 'a-partner')), []);
});

test('validator: pagina principală (rădăcină) nu are slug impus', () => {
  assert.deepEqual(validateContent(pair('pages', 'home', 'acasa', 'home')), []);
});

test('validator: duplicate cheie+limbă și slug duplicat', () => {
  const dupKey = validateContent([...pair('journal', 'x', 'a', 'a'), entry('journal', 'x', 'ro', 'b')]);
  assert.ok(dupKey.some((e) => /duplicată/.test(e)));
  const dupSlug = validateContent([...pair('journal', 'x', 'la-fel', 'la-fel'), ...pair('journal', 'y', 'la-fel', 'la-fel')]);
  assert.equal(dupSlug.length, 2, 'duplicat în RO și în EN');
  assert.match(dupSlug[0], /journal\/y\.ro\.md.*duplicat.*journal\/x\.ro\.md/);
  // același slug în colecții diferite e în regulă
  assert.deepEqual(validateContent([...pair('journal', 'x', 'la-fel', 'la-fel'), ...pair('partners', 'x', 'la-fel', 'b')]), []);
});

test('validator: slug diferit de hartă și la colecția services (nu doar pages)', () => {
  const bad = validateContent(pair('services', 'lab-bim', 'bim', 'bim-modeling'));
  assert.equal(bad.length, 1);
  assert.match(bad[0], /services\/lab-bim\.ro\.md/);
  assert.match(bad[0], /„modelare-bim”/);
  assert.deepEqual(validateContent(pair('services', 'lab-bim', 'modelare-bim', 'bim-modeling')), []);
  // Colecțiile care nu sunt legate de hartă (journal) rămân libere, chiar dacă cheia coincide cu una din hartă.
  assert.deepEqual(validateContent(pair('journal', 'lab-bim', 'orice', 'orice')), []);
});

test('validator: cheie de rută dinamică (event) într-o colecție legată de hartă: slug-ul rămâne liber', () => {
  assert.deepEqual(validateContent(pair('pages', 'event', 'a', 'b')), []);
  assert.match(validateContent(pair('pages', 'event', 'Slug Rău', 'b'))[0], /invalid/);
});

test('journal: imageAlt obligatoriu cu image, fără alt generic/placeholder; galeria 0–12 poze cu alt real', () => {
  const ok = dataOf('journal');
  const alt = 'Un bărbat ține un trofeu din lemn pe o scenă';
  assert.equal(schemas.journal.safeParse({ ...ok, image: 'a.jpg', imageAlt: alt }).success, true);
  assert.equal(schemas.journal.safeParse({ ...ok, image: 'a.jpg' }).success, false, 'image fără imageAlt');
  for (const bad of ['foto 1', 'imagine', 'poza.jpg', 'scurt', 'TBD pentru poză aici', '...']) {
    assert.equal(schemas.journal.safeParse({ ...ok, image: 'a.jpg', imageAlt: bad }).success, false, `imageAlt: ${bad}`);
    assert.equal(schemas.journal.safeParse({ ...ok, gallery: [{ image: 'a.jpg', alt: bad }] }).success, false, `gallery alt: ${bad}`);
  }
  const photo = { image: 'a.jpg', alt: alt };
  assert.equal(schemas.journal.safeParse({ ...ok, gallery: Array(12).fill(photo) }).success, true);
  assert.equal(schemas.journal.safeParse({ ...ok, gallery: Array(13).fill(photo) }).success, false, 'max. 12 poze');
  assert.equal(schemas.journal.safeParse({ ...ok, credit: 'Fotografii: iuliansandu.ro' }).success, true);
  for (const bad of ['', '   ', 'TBD', 'în curând']) assert.equal(schemas.journal.safeParse({ ...ok, credit: bad }).success, false, `credit: ${bad}`);
  assert.deepEqual(schemas.journal.parse(ok).gallery, [], 'galeria implicită e goală');
});
