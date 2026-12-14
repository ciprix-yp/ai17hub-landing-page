// Modelul de conținut al paginilor Incubare și Spații: schema, paritatea RO/EN, golurile pe rutele `live`, lista de imagini
// și regulile pe fișierele reale (fără HTML, fără marcaje interne, fără nume de persoane, spații nedespărțite).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { z } from 'astro/zod';
import { parseFrontmatter } from 'astro/markdown';
import { makeSchemas } from '../src/lib/content-schemas.ts';
import { entryInfo } from '../src/lib/content-entry.ts';
import { PAGE_COLLECTIONS, validateContent } from '../src/lib/content-validate.ts';
import { LINKABLE_ROUTES, LINK_HASHES, LINK_QUERIES, pageGaps, pageParity, uploadPathProblem } from '../src/lib/page-schemas.ts';
import { EXCLUDED_RENDER_IDS, RENDER_IDS } from '../src/lib/render-ids.js';
import { PLACEHOLDER_EN, PLACEHOLDER_RO } from '../src/lib/placeholders.js';
import { ROUTES } from '../src/i18n/routes.ts';

// `image()` din Astro nu rulează în node --test: înlocuitor care acceptă un string (calea).
const schemas = makeSchemas(() => z.string());
const CONTENT = new URL('../src/content/', import.meta.url);
const PAGES = [
  ['incubation-page', 'incubation'],
  ['spaces-page', 'spaces'],
];
const LANGS = ['ro', 'en'];

function load(collection, key, lang) {
  const raw = readFileSync(new URL(`${collection}/${key}.${lang}.md`, CONTENT), 'utf8');
  const { frontmatter, content } = parseFrontmatter(raw);
  return { raw, data: frontmatter, body: content };
}
const clone = (collection, key, lang) => structuredClone(load(collection, key, lang).data);
const statusOf = (key, lang) => ROUTES[key]?.[lang].status;
const infoOf = (collection, key, lang, data) => entryInfo(collection, `${key}.${lang}.md`, data);

/** Toate șirurile dintr-o structură, cu calea lor. */
function* strings(value, path = '') {
  if (typeof value === 'string') yield [path, value];
  else if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* strings(v, `${path}.${i}`);
  else if (typeof value === 'object' && value !== null) for (const [k, v] of Object.entries(value)) yield* strings(v, path === '' ? k : `${path}.${k}`);
}

const issuesOf = (collection, data) => {
  const r = schemas[collection].safeParse(data);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

// --- lista de imagini --------------------------------------------------------------------------------------------------------

test('RENDER_IDS = fișierele din src/assets/renders/ minus cele excluse în src/lib/renders.ts', () => {
  const files = readdirSync(new URL('../src/assets/renders/', import.meta.url))
    .filter((n) => n.endsWith('.jpg'))
    .map((n) => n.replace(/\.jpg$/, ''));
  const rendersTs = readFileSync(new URL('../src/lib/renders.ts', import.meta.url), 'utf8');
  const excludedInTs = [...rendersTs.matchAll(/'!\.\.\/assets\/renders\/([^']+)\.jpg'/g)].map((m) => m[1]);
  assert.deepEqual([...EXCLUDED_RENDER_IDS].sort(), excludedInTs.sort(), 'excluderile din render-ids.js = cele din renders.ts');
  const expected = files.filter((id) => !excludedInTs.includes(id)).sort();
  assert.deepEqual([...RENDER_IDS], expected);
  assert.deepEqual([...RENDER_IDS], [...RENDER_IDS].sort(), 'lista e în ordine alfabetică');
});

test('cheile linkabile există în harta de rute și sunt statice', () => {
  for (const key of LINKABLE_ROUTES) {
    assert.ok(Object.hasOwn(ROUTES, key), key);
    for (const lang of LANGS) assert.ok(!ROUTES[key][lang].path.includes('{slug}'), `${key} (${lang}) e dinamică`);
  }
});

// --- fișierele reale ---------------------------------------------------------------------------------------------------------

for (const [collection, key] of PAGES) {
  for (const lang of LANGS) {
    const where = `${collection}/${key}.${lang}.md`;

    test(`${where}: trece schema reală, fără corp și fără slug`, () => {
      const { data, body } = load(collection, key, lang);
      assert.deepEqual(issuesOf(collection, data), []);
      assert.equal(body.trim(), '', 'fără corp markdown');
      assert.ok(!('slug' in data), 'adresa vine din harta de rute, nu din frontmatter');
    });

    test(`${where}: fără HTML, fără marcaje interne, fără nume de persoane și fără cifre neconfirmate`, () => {
      const { raw } = load(collection, key, lang);
      assert.ok(!/<[A-Za-z/!?]/.test(raw), 'HTML');
      assert.ok(!raw.includes('[['), '[[');
      assert.ok(!raw.includes('{{'), '{{');
      assert.ok(!/Anca|Stebing|Mihai|MASSTUDIO|propus|lot\s?1/i.test(raw), 'nume de persoane sau marcaje de lucru');
      // Prețurile birourilor mic/mediu/mare și formulările propuse, încă neconfirmate, nu apar în repo.
      assert.ok(!/\b(?:325|444|950)\b|1[.,]600/.test(raw), 'preț neconfirmat');
      assert.ok(!/permanent|year-round|peste 100|over 100|more than 100/i.test(raw), 'formulare neconfirmată');
    });

    test(`${where}: spațiu nedespărțit între cifră și unitate (€, m², minute, ore)`, () => {
      const { raw } = load(collection, key, lang);
      assert.ok(!/\d (?:€|m²|minute|minutes|ore|hours|de ore)/.test(raw), 'folosește \\u00A0 între cifră și unitate');
    });

    test(`${where}: randările au alt cu „${lang === 'ro' ? 'Randare:' : 'Rendering:'}”, fotografiile au luna`, () => {
      const { data } = load(collection, key, lang);
      const prefix = lang === 'ro' ? 'Randare:' : 'Rendering:';
      const medias = [];
      const walk = (v) => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (typeof v === 'object' && v !== null) {
          if ('kind' in v && 'alt' in v) medias.push(v);
          else Object.values(v).forEach(walk);
        }
      };
      walk(data);
      assert.ok(medias.length > 0);
      for (const m of medias) {
        if (m.kind === 'render') assert.ok(m.alt.startsWith(prefix), `${m.asset}: alt-ul randării începe cu „${prefix}”`);
        else assert.equal(m.taken, '2026-05', `${m.asset}: fotografia are luna`);
        if (m.asset?.startsWith('status-')) assert.equal(m.kind, 'photo', `${m.asset} e fotografie`);
        else assert.equal(m.kind, 'render', `${m.asset} e randare`);
      }
      // Randarea fațadei cu ferestre în arc nu e imagine principală.
      assert.ok(!['hub-exterior', 'render-02'].includes(data.hero.image.asset));
    });
  }

  test(`${collection}/${key}: paritate RO/EN (id-uri, prețuri, imagini, linkuri, număr de elemente) și chei permise`, () => {
    const [ro, en] = LANGS.map((lang) => infoOf(collection, key, lang, load(collection, key, lang).data));
    assert.deepEqual(ro.parity, en.parity);
    assert.deepEqual(validateContent([ro, en]), []);
    assert.ok(PAGE_COLLECTIONS[collection].includes(key));
  });
}

test('conținutul real are goluri (placeholder-e), deci pe harta reală (preview) trece, iar pe una cu ruta live pică', () => {
  const entries = PAGES.flatMap(([c, k]) => LANGS.map((l) => infoOf(c, k, l, load(c, k, l).data)));
  assert.ok(entries.every((e) => e.gaps.length > 0), 'fiecare fișier are cel puțin un gol');
  assert.deepEqual(validateContent(entries, statusOf), [], 'harta reală: incubation și spaces sunt preview');
  assert.ok(entries.every((e) => statusOf(e.key, e.lang) === 'preview'), 'dacă o rută devine live, completează întâi conținutul');
  const live = validateContent(entries, () => 'live');
  assert.equal(live.length, entries.length, live.join('\n'));
  assert.match(live.join('\n'), /incubation-page\/incubation\.ro\.md: ruta „incubation” e live în RO, dar conținutul are goluri/);
  assert.match(live.join('\n'), /packages\.items\.1\.price: preț lipsă/);
});

test('o limbă live și una preview: doar limba live cere conținut complet', () => {
  const [ro, en] = LANGS.map((l) => infoOf('incubation-page', 'incubation', l, load('incubation-page', 'incubation', l).data));
  const errors = validateContent([ro, en], (key, lang) => (lang === 'ro' ? 'live' : 'preview'));
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /incubation\.ro\.md/);
});

/** Înlocuiește placeholder-ele și adaugă prețurile lipsă: conținut „complet”. */
function complete(data) {
  const fix = (v) => {
    if (typeof v === 'string') return v.replaceAll(PLACEHOLDER_RO, 'Text final').replaceAll(PLACEHOLDER_EN, 'Final text');
    if (Array.isArray(v)) return v.map(fix);
    if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)]));
    return v;
  };
  const out = fix(data);
  for (const item of out.packages?.items ?? []) item.price ??= 100;
  return out;
}

test('conținut complet (fără placeholder-e, cu toate prețurile) trece și pe o rută live; fără preț pică', () => {
  const entries = LANGS.map((l) => infoOf('incubation-page', 'incubation', l, complete(load('incubation-page', 'incubation', l).data)));
  assert.deepEqual(validateContent(entries, () => 'live'), []);
  const noPrice = LANGS.map((l) => {
    const data = complete(load('incubation-page', 'incubation', l).data);
    delete data.packages.items[2].price;
    return infoOf('incubation-page', 'incubation', l, data);
  });
  const errors = validateContent(noPrice, () => 'live');
  assert.equal(errors.length, 2, errors.join('\n'));
  assert.match(errors[0], /packages\.items\.2\.price: preț lipsă/);
});

test('pageGaps: placeholder în orice câmp text și preț lipsă; pageParity: id-uri, prețuri, imagini, lungimi', () => {
  assert.deepEqual(pageGaps({ a: { b: ['ok', 'text [de completat]'] } }), ['a.b.1: placeholder „[de completat]”']);
  assert.deepEqual(pageGaps({ a: 'Text [To Be Completed]' }), ['a: placeholder „[to be completed]”']);
  assert.deepEqual(pageGaps({ packages: { items: [{ id: 'small', price: 0 }, { id: 'large' }] } }), ['packages.items.1.price: preț lipsă']);
  const parity = pageParity({ packages: { items: [{ id: 'small', name: 'x', price: 5, image: { asset: 'a', upload: { src: 1 }, kind: 'render' } }] } }, () => 'fișier');
  assert.deepEqual(parity, {
    'packages.items.length': '1',
    'packages.items.0.id': 'small',
    'packages.items.0.price': '5',
    'packages.items.0.image.asset': 'a',
    'packages.items.0.image.upload': 'fișier',
    'packages.items.0.image.kind': 'render',
  });
});

test('paritate: preț, id, imagine, tip, ancoră și numărul de elemente diferite între RO și EN pică', () => {
  const ro = load('incubation-page', 'incubation', 'ro').data;
  const mutate = (fn) => {
    const en = structuredClone(load('incubation-page', 'incubation', 'en').data);
    fn(en);
    return validateContent([infoOf('incubation-page', 'incubation', 'ro', ro), infoOf('incubation-page', 'incubation', 'en', en)]).join('\n');
  };
  assert.match(mutate((en) => (en.packages.items[0].price = 250)), /câmpul „packages\.items\.0\.price” diferă între RO \(„200”\) și EN \(„250”\)/);
  assert.match(mutate((en) => delete en.packages.items[0].price), /packages\.items\.0\.price” diferă între RO \(„200”\) și EN \(„lipsește”\)/);
  assert.match(mutate((en) => (en.hero.image.asset = 'render-03')), /hero\.image\.asset” diferă/);
  assert.match(mutate((en) => (en.hero.image.kind = 'photo')), /hero\.image\.kind” diferă/);
  assert.match(mutate((en) => (en.hero.cta.hash = 'parter')), /hero\.cta\.hash” diferă/);
  assert.match(mutate((en) => en.faq.items.pop()), /faq\.items\.length” diferă/);
  assert.match(mutate((en) => en.crossroads.pop()), /crossroads\.length” diferă/);
});

test('o pagină în colecție cu cheie din afara listei permise e respinsă', () => {
  const data = load('incubation-page', 'incubation', 'ro').data;
  const errors = validateContent([infoOf('incubation-page', 'spaces', 'ro', data), infoOf('incubation-page', 'spaces', 'en', data)]);
  assert.match(errors.join('\n'), /incubation-page\/spaces\.ro\.md: cheie nepermisă în colecția „incubation-page” \(se acceptă doar: incubation/);
});

// --- schema: ce trebuie să respingă ------------------------------------------------------------------------------------------

test('schema respinge: câmpuri necunoscute (slug, body), HTML, marcaje interne, linkuri și imagini în afara listelor', () => {
  const base = clone('incubation-page', 'incubation', 'ro');
  const bad = (fn) => {
    const data = structuredClone(base);
    fn(data);
    return issuesOf('incubation-page', data).join('\n');
  };
  assert.deepEqual(issuesOf('incubation-page', base), []);
  assert.match(bad((d) => (d.slug = 'incubare')), /slug/);
  assert.match(bad((d) => (d.hero.extra = 1)), /hero/);
  assert.match(bad((d) => (d.hero.text = 'Text <b>gros</b>')), /hero\.text.*HTML/);
  assert.match(bad((d) => (d.hero.text = 'Text [[C: întrebare]]')), /hero\.text.*marcaje interne/);
  assert.match(bad((d) => (d.hero.text = 'Text {{propus §7.1}}')), /hero\.text.*marcaje interne/);
  assert.equal(bad((d) => (d.hero.text = 'Preț < 100 și > 50 [de completat]')), '', '„<” urmat de spațiu și placeholder-ul sunt permise');
  assert.match(bad((d) => (d.hero.cta.route = 'article')), /hero\.cta\.route/);
  assert.match(bad((d) => (d.hero.cta.route = 'altceva')), /hero\.cta\.route/);
  assert.match(bad((d) => (d.hero.cta.hash = 'oferta')), /hero\.cta\.hash/);
  assert.match(bad((d) => (d.hero.cta.query = 'utm=x')), /hero\.cta\.query/);
  assert.match(bad((d) => (d.hero.cta.url = 'https://exemplu.ro')), /hero\.cta/);
  assert.match(bad((d) => (d.hero.image.asset = 'render-09')), /hero\.image\.asset/);
  assert.match(bad((d) => (d.hero.image.asset = 'supanta-10')), /hero\.image\.asset/);
  assert.match(bad((d) => (d.hero.image.alt = 'imagine')), /hero\.image\.alt/);
  assert.match(bad((d) => (d.hero.image.alt = 'scurt')), /hero\.image\.alt/);
  assert.match(bad((d) => (d.hero.image.upload = '../../assets/uploads/x.jpg')), /exact unul dintre/);
  assert.match(bad((d) => delete d.hero.image.asset), /exact unul dintre/);
  assert.match(bad((d) => (d.hero.image.kind = 'photo')), /hero\.image\.taken.*luna/);
  assert.match(bad((d) => (d.hero.image.taken = '2026-05')), /randarea nu are dată/);
  assert.match(bad((d) => (d.hero.image.kind = 'screenshot')), /hero\.image\.kind/);
  assert.match(bad((d) => (d.title = 'Prea scurt')), /^title/);
  assert.match(bad((d) => (d.description = 'a'.repeat(161))), /description/);
  assert.match(bad((d) => (d.description = 'a'.repeat(69))), /description/);
});

test('schema: fotografia cere luna AAAA-LL; pachetele au id-uri exacte, în ordine; priceMax ≥ price', () => {
  const photo = clone('spaces-page', 'spaces', 'ro');
  photo.hero.image.taken = '2026-13';
  assert.match(issuesOf('spaces-page', photo).join('\n'), /hero\.image\.taken/);
  photo.hero.image.taken = '2026-5';
  assert.match(issuesOf('spaces-page', photo).join('\n'), /hero\.image\.taken/);

  const inc = clone('incubation-page', 'incubation', 'ro');
  inc.packages.items.reverse();
  assert.match(issuesOf('incubation-page', inc).join('\n'), /pachetele trebuie să fie, în ordine: open-space, small, medium, large/);
  const inc2 = clone('incubation-page', 'incubation', 'ro');
  inc2.packages.items[1].id = 'huge';
  assert.match(issuesOf('incubation-page', inc2).join('\n'), /packages\.items\.1\.id/);
  const inc3 = clone('incubation-page', 'incubation', 'ro');
  inc3.packages.items[3].price = 900;
  inc3.packages.items[3].priceMax = 800;
  assert.match(issuesOf('incubation-page', inc3).join('\n'), /priceMax cere price și trebuie să fie ≥ price/);
  inc3.packages.items[3].priceMax = 1600;
  assert.deepEqual(issuesOf('incubation-page', inc3), []);
  inc3.packages.items[3].price = 900.5;
  assert.match(issuesOf('incubation-page', inc3).join('\n'), /price/);
  const inc4 = clone('incubation-page', 'incubation', 'ro');
  inc4.packages.items[1].priceMax = 400;
  assert.match(issuesOf('incubation-page', inc4).join('\n'), /priceMax cere price/);
  // Prețul 0 nu e valid (ar însemna „gratuit” în tabel și un Offer cu preț 0): minim 1.
  const inc6 = clone('incubation-page', 'incubation', 'ro');
  inc6.packages.items[0].price = 0;
  assert.match(issuesOf('incubation-page', inc6).join('\n'), /packages\.items\.0\.price/);
  inc6.packages.items[0].price = 200;
  inc6.packages.items[0].priceMax = 0;
  assert.match(issuesOf('incubation-page', inc6).join('\n'), /packages\.items\.0\.priceMax/);
  const inc5 = clone('incubation-page', 'incubation', 'ro');
  inc5.packages.items.pop();
  assert.match(issuesOf('incubation-page', inc5).join('\n'), /packages\.items/);
});

test('schema: „upload” acceptă doar ../../assets/uploads/<fișier> fără „..”; respinge căi din afara folderului', () => {
  const withUpload = (value) => {
    const data = clone('spaces-page', 'spaces', 'ro');
    delete data.hero.image.asset;
    data.hero.image.upload = value;
    return issuesOf('spaces-page', data).join('\n');
  };
  assert.deepEqual(withUpload('../../assets/uploads/fatada.jpg').match(/upload/), null);
  for (const bad of ['../../../package.json', '/etc/passwd', '../../assets/uploads/../x.png', '../../assets/uploads/', '../../assets/uploads/a/./b.png', '../../assets/uploads/a\\..\\b.png', 'assets/uploads/x.png']) {
    assert.match(withUpload(bad), /upload/, `trebuie respinsă: ${bad}`);
  }
  assert.equal(uploadPathProblem('../../assets/uploads/x.png'), undefined);
  // Cazuri care pică DOAR din cauza prefixului (după prefixul de 21 de caractere nu rămâne nimic suspect).
  for (const bad of ['../../assets/other/fisier-valid.png', '../../assets/renders/hub-exterior.jpg', 'xxxxxxxxxxxxxxxxxxxxx/fisier-valid.png']) {
    assert.match(uploadPathProblem(bad) ?? '', /assets\/uploads/, `trebuie respinsă din cauza prefixului: ${bad}`);
    assert.match(withUpload(bad), /upload/, `schema trebuie să respingă: ${bad}`);
  }
});

test('schema Spații: exact trei niveluri în ordine; galerie 1–5; liste cu limite', () => {
  const sp = clone('spaces-page', 'spaces', 'ro');
  [sp.levels[0], sp.levels[1]] = [sp.levels[1], sp.levels[0]];
  assert.match(issuesOf('spaces-page', sp).join('\n'), /nivelurile trebuie să fie, în ordine: parter, supanta, mansarda/);
  const empty = clone('spaces-page', 'spaces', 'ro');
  empty.levels[0].gallery = [];
  assert.match(issuesOf('spaces-page', empty).join('\n'), /levels\.0\.gallery/);
  const six = clone('spaces-page', 'spaces', 'ro');
  six.levels[2].gallery = Array.from({ length: 6 }, () => structuredClone(six.levels[2].gallery[0]));
  assert.match(issuesOf('spaces-page', six).join('\n'), /levels\.2\.gallery/);
  const faq = clone('spaces-page', 'spaces', 'ro');
  faq.faq.items = faq.faq.items.slice(0, 2);
  assert.match(issuesOf('spaces-page', faq).join('\n'), /faq\.items/);
  const wp = clone('incubation-page', 'incubation', 'ro');
  wp.workplaces.items[1].level = 'mansarda';
  assert.match(issuesOf('incubation-page', wp).join('\n'), /fiecare nivel apare cel mult o dată/);
  assert.deepEqual([...LINK_HASHES], ['aplica', 'parter', 'supanta', 'mansarda']);
  assert.deepEqual([...LINK_QUERIES], ['subiect=vizita']);
});

test('EN: fără ortografie britanică în fișierele noi', () => {
  const british = /\b(?:colour|behaviour|favour|neighbour|centre|metre|theatre|programme|catalogue|licence|organis\w+|recognis\w+|whilst|grey)\w*/i;
  for (const [collection, key] of PAGES) {
    for (const [path, text] of strings(load(collection, key, 'en').data)) assert.ok(!british.test(text), `${collection}/${key}.en.md ${path}: ${text}`);
  }
});
