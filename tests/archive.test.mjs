import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { z } from 'astro/zod';
import { makeSchemas } from '../src/lib/content-schemas.ts';
import { validateContent } from '../src/lib/content-validate.ts';
import { awardsForJsonLd, formatArchiveDate, photoSizes, isGenericAlt, isIsoDate, isPlaceholderText, sortArchive, splitArchive } from '../src/lib/archive.ts';

// `image()` din Astro nu rulează în node --test: înlocuitor care acceptă un string (calea).
const { archive } = makeSchemas(() => z.string());

const ok = {
  slug: 'eveniment-test',
  title: 'Eveniment de test',
  description: 'Descriere de test pentru arhivă.',
  kind: 'event',
  date: '2026-05-24',
  place: 'Constanța',
  summary: 'Rezumat de test suficient de lung ca să treacă limita minimă a schemei.',
};
const photo = { image: 'x.jpg', alt: 'Scena sălii pline în timpul discursului' };
const accepts = (data) => archive.safeParse(data).success;

// --- Schema --------------------------------------------------------------------------------------

// Verificare pe conținutul real fără parsare YAML în test: scriptul de build (check-content) validează fișierele din
// src/content (perechi RO/EN, slug-uri, kind/date/foto identice). Suita nu depinde de ce conține arhiva.
test('src/content trece check-content (cod 0)', () => {
  const script = fileURLToPath(new URL('../scripts/check-content.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('kind: event, award și nomination trec; alt kind pică', () => {
  for (const kind of ['event', 'award', 'nomination']) assert.ok(accepts({ ...ok, kind }), kind);
  assert.equal(accepts({ ...ok, kind: 'concert' }), false);
  assert.equal(accepts({ ...ok, kind: undefined }), false);
});

test('câmpul won e respins (award = câștigat, nomination = doar nominalizare)', () => {
  assert.equal(accepts({ ...ok, kind: 'award', won: true }), false);
  assert.equal(accepts({ ...ok, kind: 'award', won: false }), false);
  assert.equal(accepts({ ...ok, kind: 'nomination', won: true }), false);
  assert.ok(accepts({ ...ok, kind: 'award', won: undefined }));
});

test('data: ISO real, fără oră; Date din YAML devine șir ISO', () => {
  for (const bad of ['24.05.2026', '2026-5-24', '2026-02-30', '2026-13-01', '2026-05-24T10:00:00Z', '', 'mâine']) {
    assert.equal(accepts({ ...ok, date: bad }), false, bad);
  }
  const r = archive.safeParse({ ...ok, date: new Date(Date.UTC(2026, 4, 24)) });
  assert.ok(r.success);
  assert.equal(r.data.date, '2026-05-24');
});

test('garda de conținut gol: placeholdere și texte goale în title, place, summary, organizer, description', () => {
  const bads = ['', '   ', '-', '---', '...', '…', 'TBD', 'tbd', 'TODO', 'în curând', 'In curand', 'coming soon', 'Coming Soon!', 'lorem ipsum dolor', 'placeholder', 'De completat', 'Titlu de completat'];
  for (const field of ['title', 'place', 'summary', 'organizer', 'description']) {
    for (const bad of bads) assert.equal(accepts({ ...ok, [field]: bad }), false, `${field}=${JSON.stringify(bad)}`);
  }
  // summary valid, dar cu placeholder în interior
  assert.equal(accepts({ ...ok, summary: 'Un rezumat destul de lung, dar cu detalii TBD în mijlocul textului.' }), false);
});

test('garda nu produce fals pozitiv pe cuvinte obișnuite', () => {
  assert.equal(isPlaceholderText('Constanța cu fața spre mare'), false);
  assert.equal(isPlaceholderText('Discuții care continuă curând după eveniment'), false);
  assert.equal(isPlaceholderText('Ne vedem contin curând'), false);
  assert.equal(isPlaceholderText('Premiul Național pentru Arhitectură'), false);
});

test('organizer și url sunt opționale; url cere https', () => {
  assert.ok(accepts(ok));
  assert.ok(accepts({ ...ok, organizer: 'Organizator Real', url: 'https://example.com/x' }));
  assert.equal(accepts({ ...ok, url: 'http://example.com' }), false);
  assert.equal(accepts({ ...ok, url: 'javascript:alert(1)' }), false);
  assert.equal(accepts({ ...ok, url: 'example.com' }), false);
});

test('photos: implicit gol, maxim 5, alt obligatoriu, minim 10 caractere, nu generic', () => {
  assert.deepEqual(archive.parse(ok).photos, []);
  assert.ok(accepts({ ...ok, photos: Array.from({ length: 5 }, () => photo) }));
  assert.equal(accepts({ ...ok, photos: Array.from({ length: 6 }, () => photo) }), false);
  assert.equal(accepts({ ...ok, photos: [{ image: 'x.jpg' }] }), false);
  assert.equal(accepts({ ...ok, photos: [{ alt: 'Scena sălii pline în timpul discursului' }] }), false);
  for (const alt of ['', '  ', 'foto', 'imagine', 'scurt', 'Fotografie 1', 'image', 'IMG_20260524_1.jpg', 'poza-eveniment.png', 'TBD', 'de completat']) {
    assert.equal(accepts({ ...ok, photos: [{ image: 'x.jpg', alt }] }), false, JSON.stringify(alt));
  }
});

test('slug invalid sau lipsă title/description pică', () => {
  assert.equal(accepts({ ...ok, slug: 'Slug Rău' }), false);
  const { title: _t, ...noTitle } = ok;
  const { description: _d, ...noDesc } = ok;
  assert.equal(accepts(noTitle), false);
  assert.equal(accepts(noDesc), false);
});

test('helperii de gardă: isGenericAlt, isIsoDate', () => {
  assert.ok(isGenericAlt('imagine 2') && isGenericAlt('DSC001.JPG') && !isGenericAlt('Mihai Stebingăr pe scenă'));
  assert.ok(isIsoDate('2024-02-29') && !isIsoDate('2026-02-29') && !isIsoDate('2026-2-9'));
});

// --- Validarea încrucișată RO/EN -----------------------------------------------------------------

test('arhiva intră în validarea încrucișată: perechea de limbă lipsă e eroare', () => {
  const entry = (key, lang) => ({ collection: 'archive', key, lang, slug: `${key}-${lang}` });
  assert.deepEqual(validateContent([entry('fomo-2026', 'ro'), entry('fomo-2026', 'en')]), []);
  const errs = validateContent([entry('fomo-2026', 'ro')]);
  assert.equal(errs.length, 1);
  assert.match(errs[0], /archive\/fomo-2026\.en\.md/);
  assert.match(errs[0], /lipsește/);
});

// --- Funcții pure --------------------------------------------------------------------------------

const e = (kind, date, title, organizer) => ({ kind, date, title, ...(organizer ? { organizer } : {}) });

test('sortArchive: descrescător, stabil la date egale, fără mutarea listei originale', () => {
  const input = [e('event', '2025-03-01', 'a'), e('event', '2026-05-24', 'b'), e('award', '2025-03-01', 'c'), e('event', '2026-05-24', 'd'), e('event', '2024-12-31', 'f')];
  const copy = [...input];
  assert.deepEqual(sortArchive(input).map((x) => x.title), ['b', 'd', 'c', 'a', 'f']);
  assert.deepEqual(input, copy);
  assert.deepEqual(sortArchive([]), []);
});

test('splitArchive: premii și nominalizări vs evenimente, fiecare sortat', () => {
  const input = [e('event', '2026-05-24', 'ev-nou'), e('nomination', '2025-01-10', 'nom'), e('award', '2026-02-01', 'prem'), e('event', '2024-01-01', 'ev-vechi')];
  const { honors, events } = splitArchive(input);
  assert.deepEqual(honors.map((x) => x.title), ['prem', 'nom']);
  assert.deepEqual(events.map((x) => x.title), ['ev-nou', 'ev-vechi']);
  assert.deepEqual(splitArchive([]), { honors: [], events: [] });
});

test('awardsForJsonLd: doar award, nominalizarea și evenimentul nu intră', () => {
  const input = [
    e('award', '2025-06-01', 'Premiu de test A', 'Organizator Test'),
    e('nomination', '2026-03-01', 'Nominalizare de test'),
    e('event', '2026-05-24', 'Eveniment de test'),
    e('award', '2026-09-10', 'Premiu de test B'),
  ];
  assert.deepEqual(awardsForJsonLd(input), ['Premiu de test B (2026)', 'Premiu de test A (Organizator Test, 2025)']);
  assert.deepEqual(awardsForJsonLd([e('nomination', '2026-03-01', 'x')]), []);
  assert.deepEqual(awardsForJsonLd([]), []);
});

test('formatArchiveDate: RO „24 mai 2026”, EN „May 24, 2026”', () => {
  assert.equal(formatArchiveDate('2026-05-24', 'ro'), '24 mai 2026');
  assert.equal(formatArchiveDate('2026-05-24', 'en'), 'May 24, 2026');
  assert.equal(formatArchiveDate('2026-01-01', 'ro'), '1 ianuarie 2026');
  assert.equal(formatArchiveDate('2026-12-31', 'en'), 'December 31, 2026');
  assert.throws(() => formatArchiveDate('2026-02-30', 'ro'), /invalidă/);
  assert.throws(() => formatArchiveDate('24 mai 2026', 'ro'), /invalidă/);
});

test('formatArchiveDate: ziua nu se mută, indiferent de fusul orar al procesului', () => {
  const src = `
    import { formatArchiveDate } from ${JSON.stringify(new URL('../src/lib/archive.ts', import.meta.url).href)};
    console.log(formatArchiveDate('2026-05-24','ro') + '|' + formatArchiveDate('2026-05-24','en'));`;
  for (const tz of ['UTC', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Europe/Bucharest']) {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', src], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    assert.equal(r.stdout.trim(), '24 mai 2026|May 24, 2026', `${tz}: ${r.stderr}`);
  }
});

test('sortArchive: la aceeași dată, premiu înaintea nominalizării, apoi după cheie; data din viitor nu e respinsă', () => {
  const k = (kind, key, date = '2026-10-01') => ({ kind, key, date, title: key });
  const input = [k('nomination', 'b-nom'), k('award', 'z-premiu'), k('nomination', 'a-nom'), k('award', 'a-premiu'), k('event', 'ev')];
  const expected = ['a-premiu', 'z-premiu', 'a-nom', 'b-nom', 'ev'];
  assert.deepEqual(sortArchive(input).map((x) => x.key), expected);
  assert.deepEqual(sortArchive([...input].reverse()).map((x) => x.key), expected, 'independent de ordinea de intrare');
  assert.deepEqual(splitArchive(input).honors.map((x) => x.key), expected.slice(0, 4));
  assert.ok(archive.safeParse({ ...ok, date: '2099-01-01' }).success, 'fără gardă de dată în viitor');
  assert.deepEqual(awardsForJsonLd([k('award', 'b'), k('award', 'a')]).length, 2);
});

test('photoSizes: câte un șir pentru 1–5 poze, în pași cu grila (2 coloane pe telefon; 3/4 de la 768 px)', () => {
  assert.equal(photoSizes(1), '(min-width: 640px) 448px, calc(100vw - 96px)');
  assert.match(photoSizes(2), /^\(min-width: 1200px\) 538px, /);
  assert.match(photoSizes(4), /^\(min-width: 1200px\) 263px, /);
  assert.equal(photoSizes(3), photoSizes(5));
  assert.equal(new Set([1, 2, 3, 4].map(photoSizes)).size, 4);
  // lățimile din sizes nu depășesc cel mai mare `widths` (960 px)
  for (const n of [1, 2, 3, 4, 5]) for (const m of photoSizes(n).matchAll(/\) (\d+)px/g)) assert.ok(Number(m[1]) <= 960);
});

test('validateContent: kind, date, article și fotografiile trebuie să coincidă în RO și EN la archive', () => {
  const info = (lang, parity) => ({ collection: 'archive', key: 'x', lang, slug: `x-${lang}`, parity });
  const same = { kind: 'award', date: '2026-05-24', photos: 'a.jpg | b.jpg', article: 'art' };
  assert.deepEqual(validateContent([info('ro', same), info('en', { ...same })]), []);
  for (const [field, other] of [['kind', 'nomination'], ['date', '2026-05-25'], ['photos', 'a.jpg'], ['article', '']]) {
    const errs = validateContent([info('ro', same), info('en', { ...same, [field]: other })]);
    assert.equal(errs.length, 1, field);
    assert.match(errs[0], new RegExp(`archive/x\\.en\\.md: câmpul „${field}” diferă între RO`), field);
  }
  // colecțiile fără `parity` nu sunt afectate
  assert.deepEqual(validateContent([{ collection: 'journal', key: 'j', lang: 'ro', slug: 'a' }, { collection: 'journal', key: 'j', lang: 'en', slug: 'b' }]), []);
});

test('archive.article: slug kebab-case opțional; majusculele și textul liber pică', () => {
  assert.ok(accepts({ ...ok, article: 'avram-iancu-17-hub-castigator-share-architecture-awards-2026' }));
  assert.ok(accepts(ok), 'fără article trece');
  for (const bad of ['Articol Mare', 'un articol', '/jurnal/x/', '']) assert.equal(accepts({ ...ok, article: bad }), false, bad);
});

test('validateContent: archive.article trebuie să existe în journal, în aceeași limbă', () => {
  const art = (lang, article) => ({ collection: 'archive', key: 'x', lang, slug: 'x', article, parity: { article } });
  const post = (lang, slug) => ({ collection: 'journal', key: slug, lang, slug });
  const good = [art('ro', 'a-1'), art('en', 'a-1'), post('ro', 'a-1'), post('en', 'a-1')];
  assert.deepEqual(validateContent(good), []);
  // slug inexistent în ambele limbi
  const missing = validateContent([art('ro', 'lipsa'), art('en', 'lipsa'), post('ro', 'a-1'), post('en', 'a-1')]);
  assert.equal(missing.length, 2);
  assert.match(missing[0], /archive\/x\.ro\.md: câmpul „article” trimite la „lipsa”/);
  // articolul există doar în RO: EN pică
  const onlyRo = validateContent([art('ro', 'a-1'), art('en', 'a-1'), post('ro', 'a-1'), post('en', 'a-2')]);
  assert.ok(onlyRo.some((m) => m.startsWith('archive/x.en.md: câmpul „article”')), onlyRo.join('\n'));
  // fără article: nicio verificare
  assert.deepEqual(validateContent([{ collection: 'archive', key: 'y', lang: 'ro', slug: 'y' }, { collection: 'archive', key: 'y', lang: 'en', slug: 'y' }]), []);
});
