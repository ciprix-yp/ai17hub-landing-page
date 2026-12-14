// Teste statice pentru editorul CMS din cms/admin/: config.yml, index.html, widgets.js.
// config.yml se citeste ca YAML real, cu acelasi parser ca frontmatter-ul (`parseFrontmatter` din `astro/markdown`, fara dependenta noua).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'astro/zod';
import { parseFrontmatter } from 'astro/markdown';
import { makeSchemas, SLUG_PATTERN } from '../src/lib/content-schemas.ts';
import { PARITY_KEYS } from '../src/lib/page-schemas.ts';
import { PAGE_COLLECTIONS } from '../src/lib/content-validate.ts';

const read = (name) => readFileSync(new URL(`../cms/admin/${name}`, import.meta.url), 'utf8');
const CONFIG = read('config.yml');
const CFG = parseFrontmatter(`---\n${CONFIG}\n---\n`).frontmatter;
/** Textul activ (fara comentarii intregi si linii goale), pentru cautari de secrete. */
const ACTIVE_TEXT = CONFIG.split('\n')
  .filter((l) => l.trim() !== '' && !l.trimStart().startsWith('#'))
  .join('\n');
const collectionOf = (name) => CFG.collections.find((c) => c.name === name);
const byName = (fields) => Object.fromEntries(fields.map((f) => [f.name, f]));

test('backend: GitHub App prin proxy, repo/branch/base_url/auth_endpoint exacte', () => {
  const { backend } = CFG;
  assert.equal(backend.name, 'github');
  assert.equal(backend.repo, 'ciprix-yp/ai17hub-landing-page');
  assert.equal(backend.branch, 'cms-sandbox');
  assert.equal(backend.base_url, 'https://ai17hub-cms.pages.dev');
  // Decap compune base_url + '/' + auth_endpoint (fara slash-uri de capat).
  assert.equal(backend.auth_endpoint, 'api/cms/auth');
  assert.equal(`${backend.base_url}/${backend.auth_endpoint}`, 'https://ai17hub-cms.pages.dev/api/cms/auth');
});

test('setari globale: editorial_workflow, ro, site_url/display_url, media, i18n', () => {
  assert.equal(CFG.publish_mode, 'editorial_workflow');
  assert.equal(CFG.locale, 'ro');
  assert.equal(CFG.site_url, 'https://ai17hub-cms.pages.dev');
  assert.equal(CFG.display_url, 'https://ai17hub-cms.pages.dev');
  assert.equal(CFG.display_url, CFG.site_url);
  assert.equal(CFG.media_folder, 'src/assets/uploads');
  assert.equal(CFG.public_folder, '../../assets/uploads');
  assert.equal(CFG.i18n.structure, 'multiple_files');
  assert.deepEqual(CFG.i18n.locales, ['ro', 'en']);
  assert.equal(CFG.i18n.default_locale, 'ro');
});

test('fara local_backend activ, fara auth_scope activ, fara secrete', () => {
  assert.ok(!('local_backend' in CFG), 'local_backend nu apare in config-ul activ');
  assert.ok(!('auth_scope' in CFG.backend) && !/auth_scope/.test(ACTIVE_TEXT), 'auth_scope apare doar ca fallback comentat');
  assert.match(CONFIG, /#\s+fallback pentru OAuth App[^\n]*auth_scope: public_repo/);
  assert.ok(!/client_secret|client_id|secret|token|ghp_|github_pat_|-----BEGIN/i.test(ACTIVE_TEXT), 'niciun secret/token in config-ul activ');
});

test('colectiile sunt exact: pages si paginile din PAGE_COLLECTIONS', () => {
  assert.deepEqual(CFG.collections.map((c) => c.name).sort(), ['pages', ...Object.keys(PAGE_COLLECTIONS)].sort());
});

// --- colectia `pages` ---------------------------------------------------------------------------------------------------------

test('colectia pages: legata de src/content/pages, fisiere <cheie>.<limba>.md, fara `key` in frontmatter', () => {
  const pages = collectionOf('pages');
  assert.equal(pages.folder, 'src/content/pages');
  assert.equal(pages.extension, 'md');
  assert.equal(pages.format, 'frontmatter');
  assert.equal(pages.i18n, true);
  // Cheia = numele fisierului = slug-ul din limba implicita; nu exista camp `key` (README: cheia nu sta in frontmatter).
  assert.equal(pages.slug, '{{slug}}');
  assert.equal(pages.identifier_field, 'slug');
  assert.ok(!('key' in byName(pages.fields)), 'campul key nu apare');
});

test('coerenta config <-> schema `pages`: aceleasi campuri (+ body), aceeasi obligativitate', () => {
  const shape = makeSchemas(() => z.string()).pages.shape;
  const fields = byName(collectionOf('pages').fields);
  assert.deepEqual(Object.keys(fields).sort(), [...Object.keys(shape), 'body'].sort());
  const required = (field) => field.required !== false;
  for (const name of Object.keys(shape)) {
    const requiredInSchema = !shape[name].safeParse(undefined).success;
    assert.equal(required(fields[name]), requiredInSchema, `campul ${name}: required in config != schema`);
  }
  assert.equal(required(fields.body), true);
  assert.equal(fields.image.widget, 'image');
  assert.equal(fields.noindex.widget, 'boolean');
  assert.equal(fields.description.widget, 'ai-text');
  // `noindex`: default false, ca in schema.
  assert.equal(fields.noindex.default, false);
});

test('limitele din schema sunt reflectate in config (slug pattern, description max 300)', () => {
  const { slug, description } = byName(collectionOf('pages').fields);
  assert.equal(slug.pattern[0], SLUG_PATTERN.source);
  const re = new RegExp(description.pattern[0]);
  assert.ok(re.test('a'.repeat(300)));
  assert.ok(!re.test('a'.repeat(301)));
  assert.ok(!re.test(''));
  assert.ok(re.test('rand 1\nrand 2'), 'permite linii multiple');
});

// --- colectiile paginilor Incubare si Spatii ------------------------------------------------------------------------------------

const PAGE_SCHEMAS = makeSchemas(() => z.string());

/** Valoarea unei verificari de lungime (`min_length` / `max_length`) dintr-o schema zod de lista; `undefined` daca lipseste. */
const checkValue = (schema, check, field) => (schema.def.checks ?? []).map((c) => c._zod.def).find((d) => d.check === check)?.[field];

/** Arborele unei scheme zod: obiect/lista/enum/numar/text, cu obligativitate si limite. */
function zodTree(schema) {
  const optional = schema.safeParse(undefined).success;
  let s = schema;
  while (['optional', 'default', 'nullable'].includes(s.def.type)) s = s.def.innerType;
  switch (s.def.type) {
    case 'object':
      return { kind: 'object', optional, fields: Object.fromEntries(Object.entries(s.shape).map(([name, child]) => [name, zodTree(child)])) };
    case 'array':
      return { kind: 'list', optional, min: checkValue(s, 'min_length', 'minimum') ?? 0, max: checkValue(s, 'max_length', 'maximum'), item: zodTree(s.def.element) };
    case 'enum':
      return { kind: 'enum', optional, values: Object.values(s.def.entries) };
    case 'number':
      return { kind: 'number', optional, min: checkValue(s, 'greater_than', 'value') ?? 0 };
    default:
      return { kind: 'string', optional };
  }
}

/** Compara recursiv un camp Decap cu arborele zod; intoarce lista diferentelor (goala = coerent). */
function diffs(path, field, node) {
  const out = [];
  const widget = field.widget;
  const required = field.required !== false;
  if (node.kind === 'object') {
    if (widget !== 'object') return [`${path}: widget ${widget}, asteptat object`];
    if (required === node.optional) out.push(`${path}: required=${required}, schema optional=${node.optional}`);
    out.push(...fieldsDiffs(path, field.fields ?? [], node.fields));
  } else if (node.kind === 'list') {
    if (widget !== 'list') return [`${path}: widget ${widget}, asteptat list`];
    if (required !== node.min > 0) out.push(`${path}: required=${required}, dar min din schema=${node.min}`);
    if ((field.min ?? 0) !== node.min) out.push(`${path}: min=${field.min}, schema ${node.min}`);
    if (field.max !== node.max) out.push(`${path}: max=${field.max}, schema ${node.max}`);
    const fixed = node.min === node.max;
    for (const flag of ['allow_add', 'allow_remove', 'allow_reorder']) {
      if (fixed && field[flag] !== false) out.push(`${path}: lista de lungime fixa cere ${flag}: false`);
      if (!fixed && field[flag] === false) out.push(`${path}: lista cu lungime variabila nu are voie cu ${flag}: false`);
    }
    if (node.item.kind === 'object') {
      if (!field.fields) out.push(`${path}: lista de obiecte cere \`fields\``);
      else out.push(...fieldsDiffs(`${path}[]`, field.fields, node.item.fields));
    } else if (!field.field) out.push(`${path}: lista de texte cere \`field\``);
    else out.push(...diffs(`${path}[]`, field.field, node.item));
  } else if (node.kind === 'enum') {
    if (widget !== 'select') return [`${path}: widget ${widget}, asteptat select`];
    if (required === node.optional) out.push(`${path}: required=${required}, schema optional=${node.optional}`);
    const options = field.options.map((o) => (typeof o === 'string' ? o : o.value));
    if (JSON.stringify(options) !== JSON.stringify(node.values)) out.push(`${path}: optiuni ${JSON.stringify(options)} != enum ${JSON.stringify(node.values)}`);
  } else if (node.kind === 'number') {
    if (widget !== 'number') return [`${path}: widget ${widget}, asteptat number`];
    if (required === node.optional) out.push(`${path}: required=${required}, schema optional=${node.optional}`);
    if (field.value_type !== 'int' || field.min !== node.min) out.push(`${path}: numar intreg (value_type: int, min: ${node.min} ca in schema)`);
  } else {
    const allowed = path.endsWith('.upload') ? ['image'] : ['string', 'text'];
    if (!allowed.includes(widget)) out.push(`${path}: widget ${widget}, asteptat ${allowed.join('/')}`);
    if (required === node.optional) out.push(`${path}: required=${required}, schema optional=${node.optional}`);
  }
  // i18n: structura (id, pret, imagine, tinta linkului) se dubleaza, textele se traduc; fiecare camp imbricat isi are flagul.
  const leaf = node.kind !== 'object' && node.kind !== 'list';
  const name = path.split(/[.[\]]/).filter(Boolean).at(-1);
  const expected = leaf && PARITY_KEYS.has(name) ? 'duplicate' : true;
  if (field.i18n !== expected) out.push(`${path}: i18n=${String(field.i18n)}, asteptat ${String(expected)}`);
  return out;
}

function fieldsDiffs(path, fields, nodes) {
  const names = fields.map((f) => f.name);
  const expected = Object.keys(nodes);
  if (JSON.stringify(names) !== JSON.stringify(expected)) return [`${path}: campuri ${JSON.stringify(names)} != schema ${JSON.stringify(expected)}`];
  return fields.flatMap((f) => diffs(`${path}.${f.name}`, f, nodes[f.name]));
}

for (const [name, keys] of Object.entries(PAGE_COLLECTIONS)) {
  test(`colectia ${name}: folder dedicat, fara create/delete, fara body/slug/noindex, i18n pe fisiere separate`, () => {
    const c = collectionOf(name);
    assert.equal(c.folder, `src/content/${name}`);
    assert.equal(c.extension, 'md');
    assert.equal(c.format, 'frontmatter');
    assert.equal(c.create, false);
    assert.equal(c.delete, false);
    assert.equal(c.i18n, true);
    assert.equal(c.identifier_field, 'title');
    const fields = byName(c.fields);
    for (const forbidden of ['body', 'slug', 'noindex', 'key']) assert.ok(!(forbidden in fields), `campul ${forbidden} nu apare`);
    assert.ok(!('body' in c) && !('noindex' in c));
    assert.ok(keys.length > 0);
  });

  test(`colectia ${name}: cheile Decap = forma zod (recursiv), optiunile select = enum-urile, listele cu lungime fixa blocate`, () => {
    const tree = zodTree(PAGE_SCHEMAS[name]);
    assert.deepEqual(fieldsDiffs(name, collectionOf(name).fields, tree.fields), []);
  });

  test(`colectia ${name}: title (30-70) si description (70-160) au pattern identic cu schema`, () => {
    const fields = byName(collectionOf(name).fields);
    const base = (ok) => ({ title: 'a'.repeat(ok), description: 'b'.repeat(ok) });
    // Fals pozitiv: pattern-ul vine din config.yml din repo (test local, fara input de la utilizator).
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
    const re = (field) => new RegExp(fields[field].pattern[0]);
    assert.ok(re('title').test('a'.repeat(30)) && re('title').test('a'.repeat(70)));
    assert.ok(!re('title').test('a'.repeat(29)) && !re('title').test('a'.repeat(71)));
    assert.ok(re('description').test('a'.repeat(70)) && re('description').test('a'.repeat(160)));
    assert.ok(!re('description').test('a'.repeat(69)) && !re('description').test('a'.repeat(161)));
    // Aceleasi limite in schema: 29/30/70/71 la title, 69/70/160/161 la description.
    const { title, description } = PAGE_SCHEMAS[name].shape;
    assert.ok(title.safeParse(base(30).title).success && !title.safeParse(base(29).title).success);
    assert.ok(title.safeParse(base(70).title).success && !title.safeParse(base(71).title).success);
    assert.ok(description.safeParse(base(70).description).success && !description.safeParse(base(69).description).success);
    assert.ok(description.safeParse(base(160).description).success && !description.safeParse(base(161).description).success);
  });
}

test('verificatorul de coerenta prinde o optiune lipsa, un i18n gresit si o lista fara allow_add: false', () => {
  const tree = zodTree(PAGE_SCHEMAS['incubation-page']);
  const fields = structuredClone(collectionOf('incubation-page').fields);
  assert.deepEqual(fieldsDiffs('x', fields, tree.fields), []);
  const packages = byName(fields).packages.fields;
  const items = byName(packages).items;
  items.allow_add = true;
  const id = byName(items.fields).id;
  id.options = id.options.slice(1);
  byName(items.fields).price.i18n = true;
  const found = fieldsDiffs('x', fields, tree.fields).join('\n');
  assert.match(found, /x\.packages\.items: lista de lungime fixa cere allow_add: false/);
  assert.match(found, /x\.packages\.items\[\]\.id: optiuni/);
  assert.match(found, /x\.packages\.items\[\]\.price: i18n=true, asteptat duplicate/);
});

/**
 * Taguri <script>, fara regex pe taguri: [tag, atribute, continut]. Deschiderea e `<script` (fara litera/cifra dupa),
 * continutul merge pana la urmatorul `</script` (browserele accepta spatii si atribute in tagul de inchidere).
 */
function scriptTags(html) {
  const lower = html.toLowerCase();
  const tags = [];
  let from = 0;
  for (;;) {
    const open = lower.indexOf('<script', from);
    if (open < 0) return tags;
    const next = lower.charAt(open + 7);
    if (/[a-z0-9]/.test(next)) {
      from = open + 7;
      continue;
    }
    const openEnd = html.indexOf('>', open);
    if (openEnd < 0) return tags;
    const close = lower.indexOf('</script', openEnd);
    const contentEnd = close < 0 ? html.length : close;
    tags.push([html.slice(open, openEnd + 1), html.slice(open + 7, openEnd), html.slice(openEnd + 1, contentEnd)]);
    if (close < 0) return tags;
    from = close + 8;
  }
}

test('extractorul de <script> prinde orice tag de inchidere, cu continut inline', () => {
  const html = [
    '<script src="/a.js"></script >',
    '<script>alert(1)</script\t\n>',
    '<SCRIPT>x</SCRIPT >',
    '<script>y</script foo>',
    '<script>z</script\t\n bar>',
    '<scripts>nu e script</scripts>',
  ].join('');
  const tags = scriptTags(html);
  assert.deepEqual(tags.map((m) => m[2].trim()), ['', 'alert(1)', 'x', 'y', 'z']);
  assert.equal(/src="([^"]+)"/.exec(tags[0][1])?.[1], '/a.js');
});

test('index.html: fara script inline, fara handlere on*=, fara style=, cu scripturile externe si noindex', () => {
  const html = read('index.html');
  const scripts = scriptTags(html);
  assert.deepEqual(scripts.map((m) => /src="([^"]+)"/.exec(m[1])?.[1]), ['/admin/decap/decap-cms.js', '/admin/widgets.js', '/admin/validare.js']);
  for (const m of scripts) assert.equal(m[2].trim(), '', 'script inline');
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'handler inline');
  assert.ok(!/\sstyle\s*=/i.test(html), 'stil inline');
  assert.ok(!/<style\b/i.test(html), 'bloc <style>');
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /<link href="\/admin\/config\.yml" type="text\/yaml" rel="cms-config-url">/);
  assert.match(html, /<html lang="ro">/);
});

test('widgets.js: fara innerHTML / dangerouslySetInnerHTML / eval / new Function; endpoint, limite si timeout', () => {
  const js = read('widgets.js');
  for (const bad of ['innerHTML', 'dangerouslySetInnerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
    assert.ok(!js.includes(bad), bad);
  }
  assert.ok(!/\beval\s*\(/.test(js), 'eval');
  assert.ok(!/new\s+Function\b/.test(js), 'new Function');
  assert.match(js, /'\/api\/cms\/rewrite'/);
  assert.match(js, /method: 'POST'/);
  assert.match(js, /MAX_CHARS = 4000/);
  assert.match(js, /TIMEOUT_MS = 10_000/);
  assert.match(js, /AbortController/);
  assert.match(js, /registerWidget\('ai-text'/);
});
