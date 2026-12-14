// Validarea din editor (cms/admin/validare.js): rulata in node:vm cu un `CMS` simulat (fara Decap, fara browser), plus
// paritatea regulilor cu config.yml si cu schema zod `pages`. Contextul: Decap nu valideaza limba non-implicita (decap-cms #5112).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { z } from 'astro/zod';
import { makeSchemas } from '../src/lib/content-schemas.ts';

const read = (name) => readFileSync(new URL(`../cms/admin/${name}`, import.meta.url), 'utf8');
const SOURCE = read('validare.js');

/** Incarca validare.js; intoarce { listeners } (ce s-a inregistrat prin CMS.registerEventListener). */
function load() {
  const listeners = [];
  const window = { CMS: { registerEventListener: (listener) => listeners.push(listener) } };
  runInNewContext(SOURCE, { window, Error, String, RegExp, Object, Array, Map });
  return { listeners };
}

/** Handlerul `preSave`, apelat ca in Decap: `handler({ entry, author })`; intoarce { saved } sau { error }. */
function preSave(entryJs) {
  const { listeners } = load();
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].name, 'preSave');
  // Decap pasa un Map Immutable; simulam doar `toJS()`.
  const entry = { toJS: () => entryJs };
  try {
    return { saved: listeners[0].handler({ entry, author: { login: 'x', name: 'x' } }) };
  } catch (error) {
    return { error };
  }
}

const RO = { slug: 'despre-noi', title: 'Despre noi', description: 'Cine suntem.', body: 'Text.' };
const EN = { slug: 'about-us', title: 'About us', description: 'Who we are.', body: 'Text.' };
const entryOf = (ro = RO, en = EN, extra = {}) => ({ collection: 'pages', slug: 'despre-noi', data: ro, i18n: { en: { data: en } }, ...extra });

test('se inregistreaza un singur listener `preSave`', () => {
  const { listeners } = load();
  assert.deepEqual(listeners.map((l) => l.name), ['preSave']);
  assert.equal(typeof listeners[0].handler, 'function');
});

test('ambele limbi complete: salvarea trece (handlerul nu arunca si nu schimba intrarea)', () => {
  const r = preSave(entryOf());
  assert.equal(r.error, undefined);
  assert.equal(r.saved, undefined);
});

test('EN fara `description`: salvarea e blocata, cu mesajul exact in romana', () => {
  const { description: _d, ...enFara } = EN;
  const r = preSave(entryOf(RO, enFara));
  assert.ok(r.error instanceof Error);
  assert.equal(r.error.message, 'Descriere (SEO) — EN: câmp obligatoriu');
  assert.equal(String(r.error), 'Descriere (SEO) — EN: câmp obligatoriu', 'fara prefixul „Error: ” in notificare');
});

test('orice camp obligatoriu lipsa sau gol, in ro SAU en, e numit cu eticheta si limba', () => {
  const fields = { slug: 'Adresa paginii (slug)', title: 'Titlu', description: 'Descriere (SEO)', body: 'Conținut' };
  for (const [locale, label] of [['ro', 'RO'], ['en', 'EN']]) {
    for (const [name, eticheta] of Object.entries(fields)) {
      for (const gol of [undefined, null, '', '   \n']) {
        const ro = { ...RO };
        const en = { ...EN };
        (locale === 'ro' ? ro : en)[name] = gol;
        const r = preSave(entryOf(ro, en));
        assert.equal(r.error?.message, `${eticheta} — ${label}: câmp obligatoriu`, `${locale}.${name}=${JSON.stringify(gol)}`);
      }
    }
  }
});

test('EN absent cu totul (editorul nu a deschis limba): toate cele 4 campuri obligatorii sunt raportate', () => {
  for (const intrare of [{ collection: 'pages', data: RO }, { collection: 'pages', data: RO, i18n: {} }, { collection: 'pages', data: RO, i18n: { en: {} } }]) {
    const r = preSave(intrare);
    assert.equal(
      r.error?.message,
      'Adresa paginii (slug) — EN: câmp obligatoriu; Titlu — EN: câmp obligatoriu; Descriere (SEO) — EN: câmp obligatoriu; Conținut — EN: câmp obligatoriu',
    );
  }
});

test('mai multe probleme in ambele limbi: toate in acelasi mesaj, ordonate ro apoi en', () => {
  const r = preSave(entryOf({ ...RO, title: '' }, { ...EN, description: '' }));
  assert.equal(r.error?.message, 'Titlu — RO: câmp obligatoriu; Descriere (SEO) — EN: câmp obligatoriu');
});

test('`pattern`: slug invalid si descriere peste 300 de caractere, in oricare limba', () => {
  const lungime = preSave(entryOf(RO, { ...EN, description: 'a'.repeat(301) }));
  assert.equal(lungime.error?.message, 'Descriere (SEO) — EN: între 1 și 300 de caractere');
  assert.equal(preSave(entryOf(RO, { ...EN, description: 'a'.repeat(300) })).error, undefined);
  const slug = preSave(entryOf({ ...RO, slug: 'Despre Noi' }, { ...EN, slug: 'despre-nói' }));
  assert.equal(
    slug.error?.message,
    'Adresa paginii (slug) — RO: doar litere mici, cifre și cratimă între cuvinte, fără diacritice; Adresa paginii (slug) — EN: doar litere mici, cifre și cratimă între cuvinte, fără diacritice',
  );
});

test('`image` si `noindex` raman optionale; alte colectii nu sunt atinse', () => {
  assert.equal(preSave(entryOf(RO, EN, { data: { ...RO, noindex: false } })).error, undefined);
  assert.equal(preSave({ collection: 'altceva', data: {} }).error, undefined);
  assert.equal(preSave({}).error, undefined);
});

test('validare.js: fara innerHTML / eval / new Function / fetch', () => {
  for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'fetch(']) assert.ok(!SOURCE.includes(bad), bad);
  assert.ok(!/\beval\s*\(/.test(SOURCE), 'eval');
  assert.ok(!/new\s+Function\b/.test(SOURCE), 'new Function');
});

// --- paritate ---------------------------------------------------------------------------------------------------------

const CONFIG = read('config.yml');

/** Campurile colectiei `pages` din config.yml: { name, label, required, i18n, pattern, patternMessage } (linii `      - label:`). */
function configFields() {
  const lines = CONFIG.split('\n');
  const start = lines.findIndex((l) => l === '    fields:');
  assert.ok(start >= 0, 'lipseste `fields:`');
  const blocks = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('  - name:')) break; // urmatoarea colectie
    if (line.startsWith('      - ')) blocks.push([line.replace('      - ', '        ')]);
    else if (blocks.length > 0 && line.trim() !== '' && !line.trimStart().startsWith('#')) blocks.at(-1).push(line);
  }
  const scalar = (block, key) => {
    const line = block.find((l) => l.startsWith(`        ${key}:`));
    return line?.slice(`        ${key}:`.length).trim();
  };
  return blocks.map((block) => {
    const pattern = block.find((l) => /^\s+pattern: \[/.test(l));
    const m = pattern === undefined ? null : /\['((?:[^']|'')*)', '((?:[^']|'')*)'\]/.exec(pattern);
    return {
      name: scalar(block, 'name'),
      label: scalar(block, 'label'),
      required: scalar(block, 'required') !== 'false',
      i18n: scalar(block, 'i18n'),
      pattern: m?.[1].replaceAll("''", "'"),
      patternMessage: m?.[2].replaceAll("''", "'"),
    };
  });
}

/** Regulile din validare.js, scoase din sursa (fara a le duplica in test): RULES.pages. */
function rules() {
  const context = { window: { CMS: { registerEventListener: () => {} } } };
  runInNewContext(`${SOURCE}\nwindow.__rules = RULES.get('pages');`, context);
  return context.window.__rules;
}

test('paritate config.yml: campurile obligatorii traduse au regula, cu aceeasi eticheta, pattern si mesaj', () => {
  const required = configFields().filter((f) => f.required && f.i18n === 'true');
  assert.deepEqual(required.map((f) => f.name), ['slug', 'title', 'description', 'body']);
  const byName = Object.fromEntries(rules().map((r) => [r.name, r]));
  assert.deepEqual(Object.keys(byName), required.map((f) => f.name), 'regulile = campurile obligatorii din config, in ordine');
  for (const field of required) {
    const rule = byName[field.name];
    assert.equal(rule.label, field.label, `${field.name}: eticheta`);
    assert.equal(rule.pattern?.source, field.pattern, `${field.name}: pattern`);
    assert.equal(rule.patternMessage, field.patternMessage, `${field.name}: mesajul pattern`);
  }
  // Campurile optionale nu au regula.
  for (const field of configFields().filter((f) => !f.required)) assert.ok(!byName[field.name], `${field.name} optional`);
});

test('paritate schema zod `pages`: aceleasi campuri obligatorii, aceleasi verdicte pe valori-limita', () => {
  const shape = makeSchemas(() => z.string()).pages.shape;
  const requiredInZod = Object.keys(shape).filter((name) => !shape[name].safeParse(undefined).success);
  assert.deepEqual(Array.from(rules(), (r) => r.name), [...requiredInZod, 'body'], 'campurile obligatorii din zod (+ body, care nu e in schema)');

  const samples = {
    slug: ['', 'a', 'despre-noi', 'about-us-2', 'Despre', 'despre noi', 'despre--noi', '-x', 'x-', 'spațiu', 'a_b'],
    title: ['', 'x', 'Titlu', 'a'.repeat(500)],
    description: ['', 'x', 'a'.repeat(300), 'a'.repeat(301), 'rand 1\nrand 2'],
  };
  const baza = { slug: 'despre-noi', title: 'Titlu', description: 'Descriere.', body: 'Text.' };
  for (const [name, values] of Object.entries(samples)) {
    for (const value of values) {
      const zodOk = makeSchemas(() => z.string()).pages.safeParse({ ...baza, [name]: value }).success;
      const editorOk = preSave(entryOf({ ...baza, [name]: value }, { ...baza, [name]: value })).error === undefined;
      assert.equal(editorOk, zodOk, `${name}=${JSON.stringify(value.slice(0, 20))}: editorul=${editorOk}, zod=${zodOk}`);
    }
  }
});

test('abatere intenționată: o valoare doar din spații e respinsă de editor, deși zod o acceptă (editorul e mai strict)', () => {
  const schema = makeSchemas(() => z.string()).pages;
  const baza = { slug: 'despre-noi', title: 'Titlu', description: 'Descriere.', body: 'Text.' };
  for (const name of ['title', 'description']) {
    const gol = { ...baza, [name]: '   ' };
    assert.equal(preSave(entryOf(gol, EN)).error?.message.endsWith('RO: câmp obligatoriu'), true, name);
  }
  assert.equal(schema.safeParse({ ...baza, title: '   ' }).success, true, 'zod acceptă un titlu din spații');
  assert.equal(schema.safeParse({ ...baza, description: '   ' }).success, true, 'zod acceptă o descriere din spații');
});

test('înregistrarea eșuată (API Decap dispărut) se anunță cu console.error, fără a arunca', () => {
  const erori = [];
  const console = { error: (...args) => erori.push(args) };
  for (const window of [{ CMS: {} }, { CMS: { registerEventListener: () => { throw new Error('nu mai există'); } } }, {}]) {
    erori.length = 0;
    runInNewContext(SOURCE, { window, console, Error, String, RegExp, Object, Array, Map });
    assert.equal(erori.length, 1);
    assert.match(String(erori[0][0]), /preSave/);
  }
});

// --- contract cu bundle-ul REAL Decap: pică zgomotos dacă mecanismul `preSave` dispare la un upgrade ----------------------
/** Textul bundle-ului real, citit leneș (ca `scripts/cms-admin-integration.mjs`: calea vine din rezolvarea Node, nu din .pnpm). */
function bundle() {
  const pkg = createRequire(import.meta.url).resolve('decap-cms/package.json');
  return readFileSync(join(dirname(pkg), 'dist', 'decap-cms.js'), 'utf8');
}
const LA_UPGRADE = 'La upgrade de Decap se reverifică mecanismul preSave (decap-cms/dist/decap-cms.js); vezi docs/cms.md, „Validarea din editor”.';
/** `invokeEvent`: handlerul e `await`-uit direct în bucla `for`, fără try/catch, deci excepția lui se propagă. */
const INVOKE_EVENT = /\{name:[\w$]+,data:[\w$]+\}\)\{[\w$]+\([\w$]+\);const [\w$]+=[\w$]+\.eventHandlers\[[\w$]+\];let [\w$]+=\{\.\.\.[\w$]+\};for\(const\{handler:[\w$]+,options:[\w$]+\}of [\w$]+\)\{const [\w$]+=await [\w$]+\(/;

test('bundle Decap: `preSave` e în lista evenimentelor permise', () => {
  assert.match(bundle(), /\["prePublish","postPublish","preUnpublish","postUnpublish","preSave","postSave"\]/, LA_UPGRADE);
});

test('bundle Decap: `persistEntry` rulează `invokePreSaveEvent` înaintea oricărei scrieri, iar acesta invocă „preSave”', () => {
  assert.match(bundle(), /async persistEntry\(\{[^}]*\}\)\{const [\w$]+=await this\.invokePreSaveEvent\(/, LA_UPGRADE);
  assert.match(bundle(), /async invokePreSaveEvent\([\w$]+\)\{return await this\.invokeEventWithEntry\("preSave",[\w$]+\)\}/, LA_UPGRADE);
});

test('bundle Decap: excepția unui handler se propagă din `invokeEvent` (fără try/catch în jurul `await handler`)', () => {
  assert.match(bundle(), INVOKE_EVENT, LA_UPGRADE);
});

test('mutație pe o COPIE a bundle-ului: un `try{` înaintea `await handler` face contractul să pice', () => {
  const original = bundle();
  const mutat = original.replace(/(for\(const\{handler:[\w$]+,options:[\w$]+\}of [\w$]+\)\{)(const [\w$]+=await [\w$]+\()/, '$1try{$2');
  assert.notEqual(mutat, original, 'mutația nu s-a aplicat: forma bundle-ului s-a schimbat');
  assert.doesNotMatch(mutat, INVOKE_EVENT);
});

test('paginile Incubare și Spații: title și description cerute în ambele limbi, cu limitele din schemă', () => {
  const ok = { title: 'T'.repeat(40), description: 'D'.repeat(100) };
  for (const collection of ['incubation-page', 'spaces-page']) {
    assert.equal(preSave(entryOf(ok, ok, { collection })).error, undefined, collection);
    const enFaraDescriere = preSave(entryOf(ok, { title: ok.title }, { collection }));
    assert.match(enFaraDescriere.error?.message ?? '', /Descrierea paginii \(SEO\) — EN: câmp obligatoriu/, collection);
    const scurt = preSave(entryOf({ ...ok, title: 'prea scurt' }, ok, { collection }));
    assert.match(scurt.error?.message ?? '', /Titlul paginii \(SEO\) — RO: între 30 și 70 de caractere/, collection);
  }
});
