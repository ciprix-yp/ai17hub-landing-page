// Validează, FĂRĂ build, frontmatter-ul tuturor fișierelor din `src/content/**` față de schemele zod și `validateContent`.
// Scop: o intrare salvată din editor cu un câmp obligatoriu lipsă (ex. `description` în EN, pe care Decap nu-l validează,
// decap-cms #5112) pică aici, cu fișier + limbă + câmp, nu în zeci de teste care rulează un build.
// Parsarea: `parseFrontmatter` din `astro/markdown` (export public), același parser pe care îl folosește Astro la build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'astro/zod';
import { parseFrontmatter } from 'astro/markdown';
import { COLLECTIONS, makeSchemas } from '../src/lib/content-schemas.ts';
import { entryInfo } from '../src/lib/content-entry.ts';
import { keyFromFilePath, langFromFilePath, PAGE_COLLECTIONS, validateContent } from '../src/lib/content-validate.ts';
import { ROUTES } from '../src/i18n/routes.ts';

/** Starea reală a rutelor (implicit din `ROUTES`); `contentProblems` o primește ca parametru pentru teste cu hartă sintetică. */
const statusOf = (key, lang) => ROUTES[key]?.[lang].status;

const CONTENT_ROOT = fileURLToPath(new URL('../src/content/', import.meta.url));
// `image()` din Astro nu rulează în node --test: înlocuitor care acceptă un string (calea).
const schemas = makeSchemas(() => z.string());
/** Colecțiile gestionate din editor: și corpul (`body`) e obligatoriu, ca în `config.yml`. */
const BODY_REQUIRED = new Set(['pages']);

/** Câmpurile obligatorii ale colecției (cele care nu acceptă `undefined`); `.refine()` poate ascunde `shape` sub `_def.schema`. */
function requiredFields(collection) {
  const schema = schemas[collection];
  const shape = schema.shape ?? schema._def?.schema?.shape ?? schema.def?.in?.shape ?? {};
  return new Set(Object.keys(shape).filter((name) => !shape[name].safeParse(undefined).success));
}

/** Început de etichetă HTML, de comentariu, de declarație sau de instrucțiune (`<a`, `</a`, `<!--`, `<?`). */
const RAW_HTML = /<[a-zA-Z/!?]/;

/** Imaginile din corp se referă doar din `src/assets/uploads/` (cale relativă din `src/content/<colecție>/`). */
const UPLOADS_PREFIX = '../../assets/uploads/';

/**
 * Reguli de scriere pentru corpul markdown (schema de sanitizare le taie oricum, dar un PR cu ele trebuie să pice cu
 * mesaj clar): fără note de subsol, scheme de link cu litere mici, fără `//` la începutul unui link sau al unei imagini,
 * fără titlu `# ` (h1 e al paginii), imagini doar din uploads. Blocurile de cod (``` sau ~~~) nu se verifică.
 * @param {string} body corpul, fără frontmatter
 * @returns {string[]} motivele (listă goală = corect)
 */
function markdownRuleProblems(body) {
  const reasons = [];
  const prose = [];
  let fence = null;
  for (const line of body.split('\n')) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === null && marker) fence = marker[0];
    else if (fence !== null && marker?.[0] === fence) fence = null;
    else if (fence === null) prose.push(line);
  }
  const text = prose.join('\n');
  if (/^# /m.test(text)) reasons.push('titlu `# ` (H1) în corp: începe de la `##`, H1 e titlul paginii');
  if (/\[\^[^\]\s]+\]/.test(text)) reasons.push('notă de subsol `[^x]`: nu e permisă, scrie textul în corp');
  for (const m of text.matchAll(/\]\(\s*<?(https?|mailto|tel):/gi)) {
    if (m[1] !== m[1].toLowerCase()) reasons.push(`schemă de link cu majuscule („${m[1]}:”): scrie schema cu litere mici`);
  }
  for (const m of text.matchAll(/(!?)\[[^\]]*\]\(\s*<?([^)\s>]*)/g)) {
    const isImage = m[1] === '!';
    const url = decodeEntities(m[2]);
    if (url.startsWith('//')) {
      reasons.push(`${isImage ? 'imagine' : 'link'} care începe cu \`//\` („${m[2]}”): scrie ${isImage ? `o cale din src/assets/uploads/ („${UPLOADS_PREFIX}nume.jpg”)` : 'adresa completă (https://) sau o cale care începe cu `/`'}`);
    } else if (isImage && !isUploadsPath(url)) {
      reasons.push(`imagine „${m[2]}”: imaginile se iau doar din src/assets/uploads/ (cale „${UPLOADS_PREFIX}nume.jpg”), fără \`..\` după prefix`);
    }
  }
  return reasons;
}

/** Entitățile HTML numerice și `&sol;` din adresa unui link, ca `&#47;&#47;` să fie citit ca `//` (cum îl vede parserul). */
function decodeEntities(url) {
  return url
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replaceAll('&sol;', '/');
}

/** Calea normalizată rămâne sub `src/assets/uploads/` (respinge `..` după prefix) și arată spre un fișier. */
function isUploadsPath(url) {
  if (!url.startsWith(UPLOADS_PREFIX)) return false;
  const normalized = posix.normalize(url);
  return normalized.startsWith(UPLOADS_PREFIX) && normalized.length > UPLOADS_PREFIX.length;
}

/** Câmpul cu problema dintr-o eroare zod: calea întreagă, cu puncte (ex. `photos.0.alt`); `(obiectul)` la erori pe obiect. */
const fieldOf = (issue) => (issue.path.length > 0 ? issue.path.join('.') : '(obiectul)');

/**
 * Toate problemele conținutului de sub `root`, ca texte `fișier — LIMBĂ — câmp: motiv` (listă goală = valid).
 * @param {string} root directorul `content/` (cu un subdirector pe colecție)
 * @param {(key: string, lang: 'ro' | 'en') => string | undefined} [statusFn] starea rutelor (implicit harta reală)
 */
export function contentProblems(root, statusFn = statusOf) {
  const problems = [];
  const entries = [];
  /** Fișierele cu YAML stricat: lipsesc din `entries`, deci „lipsește perechea” ar dubla mesajul real. */
  const unreadable = [];
  /** Fișierele la care zod a raportat deja `slug`: `validateContent` ar repeta „slug invalid”. */
  const slugReported = [];
  for (const collection of COLLECTIONS) {
    let names;
    try {
      names = readdirSync(join(root, collection));
    } catch {
      continue; // colecție fără director
    }
    for (const name of names.filter((n) => n.endsWith('.md') && n.toLowerCase() !== 'readme.md').sort()) {
      const file = `src/content/${collection}/${name}`;
      let key;
      let lang;
      try {
        key = keyFromFilePath(name);
        lang = langFromFilePath(name);
      } catch (error) {
        problems.push(`${file} — nume de fișier invalid: ${error.message}`);
        continue;
      }
      const LANG = lang.toUpperCase();
      const raw = readFileSync(join(root, collection, name), 'utf8');
      // HTML brut în frontmatter sau în corp: sanitizarea de la randare e a doua linie de apărare, aici se oprește din PR.
      const html = RAW_HTML.exec(raw);
      if (html) {
        problems.push(`${file} — ${LANG} — HTML brut (${JSON.stringify(raw.slice(html.index, html.index + 30))}), interzis în conținut; scrie markdown`);
      }
      let parsed;
      try {
        parsed = parseFrontmatter(raw);
      } catch (error) {
        problems.push(`${file} — ${LANG} — frontmatter YAML invalid: ${String(error.message).split('\n')[0]}`);
        unreadable.push(`${collection}/${name}`);
        continue;
      }
      const data = parsed.frontmatter;
      for (const reason of markdownRuleProblems(parsed.content)) problems.push(`${file} — ${LANG} — ${reason}`);
      const result = schemas[collection].safeParse(data);
      if (!result.success) {
        for (const issue of result.error.issues) {
          const top = issue.path[0];
          const isTopLevel = typeof top === 'string' && issue.path.length === 1;
          const isEmpty = isTopLevel && (data[top] === undefined || data[top] === null || data[top] === '');
          const reason = !isEmpty
            ? issue.message
            : requiredFields(collection).has(top)
              ? 'câmp obligatoriu, lipsește'
              : 'câmp gol (șterge-l dacă e opțional)';
          if (top === 'slug') slugReported.push(`${collection}/${name}`);
          problems.push(`${file} — ${LANG} — câmpul „${fieldOf(issue)}”: ${reason}`);
        }
      }
      if (BODY_REQUIRED.has(collection) && parsed.content.trim() === '') {
        problems.push(`${file} — ${LANG} — câmpul „body”: câmp obligatoriu, lipsește (conținutul paginii e gol)`);
      }
      if (Object.hasOwn(PAGE_COLLECTIONS, collection) && parsed.content.trim() !== '') {
        problems.push(`${file} — ${LANG} — corp markdown interzis: textul paginii stă doar în frontmatter, în câmpuri structurate`);
      }
      entries.push(entryInfo(collection, name, data));
    }
  }
  // Perechea ro/en, slug-uri duplicate, slug-ul din harta de rute, câmpuri identice între limbi (`archive`, paginile din PAGE_COLLECTIONS).
  for (const message of validateContent(entries, statusFn)) {
    const skip =
      unreadable.some((file) => message.startsWith(`${file}:`)) ||
      slugReported.some((file) => message.startsWith(`${file}: slug „`) && message.includes('” invalid'));
    if (!skip) problems.push(`src/content/${message}`);
  }
  return problems;
}

test('src/content/**: toate fișierele respectă schemele zod și validarea încrucișată (fără build)', () => {
  const problems = contentProblems(CONTENT_ROOT);
  assert.deepEqual(problems, [], `Conținut invalid (${problems.length}):\n- ${problems.join('\n- ')}`);
});

// --- dovada că verificarea prinde cazurile reale, pe un director temporar -------------------------------------------------

const PAGE = (extra) => `---\nslug: proba\ntitle: Probă\n${extra}---\nText.\n`;

/** Creează un director de conținut temporar cu fișierele date ({ 'pages/proba.ro.md': text }). */
function withContent(files, run) {
  const root = mkdtempSync(join(tmpdir(), 'ai17-content-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('EN fără `description` (cazul real din editor) e prins, cu fișier, limbă și câmp', () => {
  const problems = withContent(
    { 'pages/proba.ro.md': PAGE('description: Descriere.\n'), 'pages/proba.en.md': PAGE('') },
    contentProblems,
  );
  assert.deepEqual(problems, ['src/content/pages/proba.en.md — EN — câmpul „description”: câmp obligatoriu, lipsește']);
});

test('perechea lipsă, descriere prea lungă, slug invalid și corp gol sunt prinse', () => {
  const problems = withContent(
    {
      'pages/proba.ro.md': `---\nslug: Probă\ntitle: Probă\ndescription: ${'a'.repeat(301)}\n---\n`,
      'pages/doar-ro.ro.md': PAGE('description: Descriere.\n').replace('slug: proba', 'slug: doar-ro'),
    },
    contentProblems,
  );
  const text = problems.join('\n');
  assert.match(text, /pages\/proba\.ro\.md — RO — câmpul „slug”/);
  assert.match(text, /pages\/proba\.ro\.md — RO — câmpul „description”/);
  assert.match(text, /pages\/proba\.ro\.md — RO — câmpul „body”: câmp obligatoriu/);
  assert.match(text, /pages\/proba\.en\.md: lipsește varianta EN/);
  assert.match(text, /pages\/doar-ro\.en\.md: lipsește varianta EN/);
});

test('frontmatter cu liste și obiecte (arhiva) se parsează corect; YAML stricat e raportat pe fișier', () => {
  const ok = `---\nslug: a\ntitle: A\ndescription: D\nkind: event\ndate: 2026-05-24\nplace: Constanța\nsummary: ${'Rezumat suficient de lung pentru schemă. '.repeat(2)}\nphotos:\n  - image: ../../assets/uploads/x.jpg\n    alt: Sala plină de oameni la prezentare\n---\n`;
  const problems = withContent(
    { 'archive/a.ro.md': ok, 'archive/a.en.md': ok, 'archive/b.ro.md': '---\ntitle: [\n---\n', 'archive/b.en.md': ok.replace('slug: a', 'slug: b') },
    contentProblems,
  );
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], /^src\/content\/archive\/b\.ro\.md — RO — frontmatter YAML invalid/);
});

// --- cazuri-limită adăugate la verificarea independentă (QA) ---------------------------------------------------------------

const RO_OK = PAGE('description: Descriere.\n');
const withEn = (en) => withContent({ 'pages/proba.ro.md': RO_OK, 'pages/proba.en.md': en }, contentProblems);

test('QA: descrierea are limita la 300 de caractere (300 trece, 301 pică, cu limba EN)', () => {
  const page = (n) => PAGE(`description: ${'a'.repeat(n)}\n`).replace('slug: proba', 'slug: proba-en');
  assert.deepEqual(withEn(page(300)), []);
  const problems = withEn(page(301));
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], /^src\/content\/pages\/proba\.en\.md — EN — câmpul „description”: /);
});

test('QA: `noindex` care nu e boolean („da”) e prins, cu fișier, limbă și câmp', () => {
  const problems = withEn(PAGE('description: D\nnoindex: "da"\n').replace('slug: proba', 'slug: proba-en'));
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], /^src\/content\/pages\/proba\.en\.md — EN — câmpul „noindex”: /);
  assert.deepEqual(withEn(PAGE('description: D\nnoindex: true\n').replace('slug: proba', 'slug: proba-en')), []);
});

test('QA: fișier fără frontmatter: lipsesc câmpurile obligatorii, numite pe fișier și limbă', () => {
  const text = withEn('Doar text, fără frontmatter.\n').join('\n');
  for (const field of ['slug', 'title', 'description']) {
    assert.match(text, new RegExp(`pages/proba\\.en\\.md — EN — câmpul „${field}”: câmp obligatoriu, lipsește`), field);
  }
});

test('QA: același slug în două pagini diferite, în aceeași limbă, e prins; același slug în ro și en nu', () => {
  const page = (slug) => PAGE('description: D\n').replace('slug: proba', `slug: ${slug}`);
  const duplicat = withContent(
    { 'pages/a.ro.md': page('acelasi'), 'pages/a.en.md': page('a-en'), 'pages/b.ro.md': page('acelasi'), 'pages/b.en.md': page('b-en') },
    contentProblems,
  );
  assert.equal(duplicat.length, 1, duplicat.join('\n'));
  assert.match(duplicat[0], /^src\/content\/pages\/b\.ro\.md: slug „acelasi” duplicat, folosit și de pages\/a\.ro\.md/);
  const cuIntre = withContent({ 'pages/a.ro.md': page('acelasi'), 'pages/a.en.md': page('acelasi') }, contentProblems);
  assert.deepEqual(cuIntre, []);
});

test('`null` sau șir gol la câmp obligatoriu = același mesaj ca la câmp lipsă; slug invalid raportat o singură dată', () => {
  const problems = withContent(
    {
      'pages/a.ro.md': '---\nslug: a\ntitle: A\ndescription: D\n---\nText.\n',
      'pages/a.en.md': '---\nslug: Slug Rău\ntitle: ""\ndescription:\n---\nText.\n',
    },
    contentProblems,
  );
  const en = problems.filter((p) => p.includes('a.en.md'));
  assert.ok(en.includes('src/content/pages/a.en.md — EN — câmpul „description”: câmp obligatoriu, lipsește'), en.join('\n'));
  assert.ok(en.includes('src/content/pages/a.en.md — EN — câmpul „title”: câmp obligatoriu, lipsește'), en.join('\n'));
  assert.equal(problems.filter((p) => p.includes('slug')).length, 1, problems.join('\n'));
});

test('câmp gol: „obligatoriu” doar dacă schema îl cere; la unul opțional, text diferit (inclusiv pe `packages`, cu .refine)', () => {
  assert.ok(requiredFields('packages').has('price'), 'shape-ul din packages e găsit prin .refine');
  assert.ok(!requiredFields('packages').has('priceMax'));
  const unitate = (extra) => `---\nslug: p\ntitle: P\ndescription: D\nunit: month\n${extra}---\n`;
  const problems = withContent(
    {
      'packages/p.ro.md': unitate('price:\n'),
      'packages/p.en.md': unitate('price: 10\npriceMax:\n'),
      'partners/q.ro.md': '---\nslug: q\ntitle: Q\ndescription: D\nname: Q\ncategory: c\nurl: ""\n---\n',
      'partners/q.en.md': '---\nslug: q\ntitle: Q\ndescription: D\nname: Q\ncategory: c\n---\n',
    },
    contentProblems,
  );
  const text = problems.join('\n');
  assert.match(text, /packages\/p\.ro\.md — RO — câmpul „price”: câmp obligatoriu, lipsește/);
  assert.match(text, /packages\/p\.en\.md — EN — câmpul „priceMax”: câmp gol \(șterge-l dacă e opțional\)/);
  assert.match(text, /partners\/q\.ro\.md — RO — câmpul „url”: câmp gol \(șterge-l dacă e opțional\)/);
});

// --- HTML brut în conținut (frontmatter + corp) ------------------------------------------------------------------------------

test('HTML brut în corp sau în frontmatter e prins, cu numele fișierului; markdown-ul obișnuit și `<` izolat trec', () => {
  const ro = (body, extra = '') => `---\nslug: proba\ntitle: Probă\ndescription: D\n${extra}---\n${body}\n`;
  const en = ro('Text.').replace('slug: proba', 'slug: proba-en');
  for (const [nume, body, extra] of [
    ['script', 'Salut <script>alert(1)</script>', ''],
    ['iframe', '<iframe src="x"></iframe>', ''],
    ['atribut on*', '<img src=x onerror=alert(1)>', ''],
    ['comentariu', 'Text <!-- ascuns -->', ''],
    ['instrucțiune', '<?php echo 1 ?>', ''],
    ['etichetă de închidere', 'text </div>', ''],
    ['în frontmatter', 'Text.', 'summary: "<b>gros</b>"\n'],
  ]) {
    const problems = withContent({ 'pages/proba.ro.md': ro(body, extra), 'pages/proba.en.md': en }, contentProblems);
    assert.ok(problems.some((p) => p.startsWith('src/content/pages/proba.ro.md — RO — HTML brut')), `${nume}: ${problems.join('\n')}`);
  }
  const bun = ro('Preț < 100 și > 50; a<3. Un [link](https://exemplu.ro), **bold**, `cod` și autolink-ul <https://exemplu.ro>.');
  const fara = withContent({ 'pages/proba.ro.md': bun.replace('<https://exemplu.ro>.', 'https://exemplu.ro.'), 'pages/proba.en.md': en }, contentProblems);
  assert.deepEqual(fara, []);
});

test('reguli de markdown: H1, note de subsol, scheme cu majuscule, `//`, imagini din afara uploads sunt prinse, cu numele fișierului', () => {
  const ro = (body) => `---\nslug: proba\ntitle: Probă\ndescription: D\n---\n${body}\n`;
  const en = ro('Text.').replace('slug: proba', 'slug: proba-en');
  const verifica = (body) => withContent({ 'pages/proba.ro.md': ro(body), 'pages/proba.en.md': en }, contentProblems);
  for (const [body, mesaj] of [
    ['# Titlu', /H1.*începe de la `##`/],
    ['Text[^1]\n\n[^1]: nota', /notă de subsol/],
    ['[a](HTTP://exemplu.ro)', /scrie schema cu litere mici/],
    ['[a](Https://exemplu.ro)', /scrie schema cu litere mici/],
    ['[a](MAILTO:x@exemplu.ro)', /scrie schema cu litere mici/],
    ['[a](//rau.example/x)', /link care începe cu `\/\/`/],
    ['[a](&#47;&#47;rau.example/x)', /link care începe cu `\/\/`/],
    ['![a](//rau.example/x.png)', /imagine care începe cu `\/\/`/],
    ['![a](&#47;&#47;rau.example/x.png)', /imagine care începe cu `\/\/`/],
    ['![a](&#x2f;&#x2F;rau.example/x.png)', /imagine care începe cu `\/\/`/],
    ['![a](https://exemplu.ro/x.png)', /doar din src\/assets\/uploads/],
    ['![a](/imagini/x.png)', /doar din src\/assets\/uploads/],
    ['![a](../../assets/uploads/../x.png)', /doar din src\/assets\/uploads/],
    ['![a](../../assets/uploads/a/../../../secret.png)', /doar din src\/assets\/uploads/],
    ['![a](../../assets/uploads/)', /doar din src\/assets\/uploads/],
  ]) {
    const problems = verifica(body);
    assert.ok(problems.length > 0 && problems.every((p) => p.startsWith('src/content/pages/proba.ro.md — RO — ')), `${body}: ${problems}`);
    assert.match(problems.join('\n'), mesaj, body);
  }
  assert.deepEqual(
    verifica('## Titlu\n\n[a](https://exemplu.ro) [b](mailto:x@exemplu.ro) [c](tel:+40700000000) [d](/ro/contact)\n\n![ok](../../assets/uploads/x.jpg)\n\n```\n# comentariu în cod\n[^1] ![x](//y)\n```\n'),
    [],
  );
});

// --- colecțiile de pagini (Incubare, Spații): fără corp, cu stare de rută injectabilă ------------------------------------------

test('paginile din PAGE_COLLECTIONS: corpul markdown e interzis, iar câmpurile necunoscute (slug) sunt prinse de schemă', () => {
  const real = (lang) => readFileSync(new URL(`../src/content/incubation-page/incubation.${lang}.md`, import.meta.url), 'utf8');
  const problems = withContent(
    {
      'incubation-page/incubation.ro.md': `${real('ro')}Text în plus.\n`,
      'incubation-page/incubation.en.md': real('en').replace('---\ntitle:', '---\nslug: incubation\ntitle:'),
    },
    contentProblems,
  );
  const text = problems.join('\n');
  assert.match(text, /incubation-page\/incubation\.ro\.md — RO — corp markdown interzis/);
  assert.match(text, /incubation-page\/incubation\.en\.md — EN — câmpul „\(obiectul\)”: .*slug/);
});

test('paginile din PAGE_COLLECTIONS: o rută live cu placeholder-e în conținut e prinsă, cu fișier și limbă', () => {
  const files = Object.fromEntries(
    ['ro', 'en'].map((lang) => [`incubation-page/incubation.${lang}.md`, readFileSync(new URL(`../src/content/incubation-page/incubation.${lang}.md`, import.meta.url), 'utf8')]),
  );
  assert.deepEqual(withContent(files, contentProblems), [], 'harta reală: preview');
  const live = withContent(files, (root) => contentProblems(root, () => 'live'));
  assert.equal(live.length, 2, live.join('\n'));
  assert.match(live.join('\n'), /src\/content\/incubation-page\/incubation\.ro\.md: ruta „incubation” e live în RO/);
  assert.match(live.join('\n'), /src\/content\/incubation-page\/incubation\.en\.md: ruta „incubation” e live în EN/);
});
