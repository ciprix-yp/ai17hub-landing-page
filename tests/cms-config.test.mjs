// Teste statice pentru editorul CMS din cms/admin/: config.yml, index.html, widgets.js.
// Fara biblioteca YAML (nu e dependenta directa): config.yml are o forma simpla, parsata pe linii.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'astro/zod';
import { makeSchemas, SLUG_PATTERN } from '../src/lib/content-schemas.ts';

const read = (name) => readFileSync(new URL(`../cms/admin/${name}`, import.meta.url), 'utf8');
const CONFIG = read('config.yml');
/** Liniile active (fara comentarii intregi si goale). */
const ACTIVE = CONFIG.split('\n').filter((l) => l.trim() !== '' && !l.trimStart().startsWith('#'));
const ACTIVE_TEXT = ACTIVE.join('\n');

/** Valoarea unei chei la nivelul dat de indentare (ghilimelele de capat se scot); undefined daca lipseste. */
function scalar(key, indent = 0, lines = ACTIVE) {
  const prefix = `${' '.repeat(indent)}${key}:`;
  const line = lines.find((l) => l.startsWith(prefix) && !l.startsWith(`${prefix}:`));
  return line === undefined ? undefined : line.slice(prefix.length).trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
}

/** Blocul indentat de sub o cheie de pe linia `header` (linii cu indentare mai mare). */
function block(header) {
  const start = ACTIVE.indexOf(header);
  assert.ok(start >= 0, `lipseste ${header}`);
  const indent = header.length - header.trimStart().length;
  const out = [];
  for (const line of ACTIVE.slice(start + 1)) {
    if (line.length - line.trimStart().length <= indent) break;
    out.push(line);
  }
  return out;
}

/** Campurile colectiei `pages`: { name -> { required, widget, i18n, ... } } (itemii `      - label:`). */
function pagesFields() {
  const items = [];
  for (const line of block('    fields:')) {
    if (line.startsWith('      - ')) items.push([line.replace('      - ', '        ')]);
    else items[items.length - 1].push(line);
  }
  return Object.fromEntries(items.map((lines) => [scalar('name', 8, lines), { lines, widget: scalar('widget', 8, lines), required: scalar('required', 8, lines) !== 'false' }]));
}

test('backend: GitHub App prin proxy, repo/branch/base_url/auth_endpoint exacte', () => {
  const backend = block('backend:');
  assert.equal(scalar('name', 2, backend), 'github');
  assert.equal(scalar('repo', 2, backend), 'ciprix-yp/ai17hub-landing-page');
  assert.equal(scalar('branch', 2, backend), 'cms-sandbox');
  const base = scalar('base_url', 2, backend);
  assert.equal(base, 'https://ai17hub-cms.pages.dev');
  // Decap compune base_url + '/' + auth_endpoint (fara slash-uri de capat).
  const endpoint = scalar('auth_endpoint', 2, backend);
  assert.equal(endpoint, 'api/cms/auth');
  assert.equal(`${base}/${endpoint}`, 'https://ai17hub-cms.pages.dev/api/cms/auth');
});

test('setari globale: editorial_workflow, ro, site_url/display_url, media, i18n', () => {
  assert.equal(scalar('publish_mode'), 'editorial_workflow');
  assert.equal(scalar('locale'), 'ro');
  assert.equal(scalar('site_url'), 'https://ai17hub-cms.pages.dev');
  assert.equal(scalar('display_url'), 'https://ai17hub-cms.pages.dev');
  assert.equal(scalar('display_url'), scalar('site_url'));
  assert.equal(scalar('media_folder'), 'src/assets/uploads');
  assert.equal(scalar('public_folder'), '../../assets/uploads');
  const i18n = block('i18n:');
  assert.equal(scalar('structure', 2, i18n), 'multiple_files');
  assert.equal(scalar('locales', 2, i18n), '[ro, en]');
  assert.equal(scalar('default_locale', 2, i18n), 'ro');
});

test('fara local_backend activ, fara auth_scope activ, fara secrete', () => {
  assert.ok(!/local_backend/.test(ACTIVE_TEXT), 'local_backend nu apare in config-ul activ');
  assert.ok(!/auth_scope/.test(ACTIVE_TEXT), 'auth_scope apare doar ca fallback comentat');
  assert.match(CONFIG, /#\s+fallback pentru OAuth App[^\n]*auth_scope: public_repo/);
  assert.ok(!/client_secret|client_id|secret|token|ghp_|github_pat_|-----BEGIN/i.test(ACTIVE_TEXT), 'niciun secret/token in config-ul activ');
});

test('colectia pages: legata de src/content/pages, fisiere <cheie>.<limba>.md, fara `key` in frontmatter', () => {
  assert.ok(ACTIVE.includes('  - name: pages'));
  assert.equal(scalar('folder', 4), 'src/content/pages');
  assert.equal(scalar('extension', 4), 'md');
  assert.equal(scalar('format', 4), 'frontmatter');
  assert.equal(scalar('i18n', 4), 'true');
  // Cheia = numele fisierului = slug-ul din limba implicita; nu exista camp `key` (README: cheia nu sta in frontmatter).
  assert.equal(scalar('slug', 4), '{{slug}}');
  assert.equal(scalar('identifier_field', 4), 'slug');
  assert.ok(!('key' in pagesFields()), 'campul key nu apare');
});

test('coerenta config <-> schema `pages`: aceleasi campuri (+ body), aceeasi obligativitate', () => {
  const schema = makeSchemas(() => z.string()).pages;
  const shape = schema.shape;
  const fields = pagesFields();
  assert.deepEqual(Object.keys(fields).sort(), [...Object.keys(shape), 'body'].sort());
  for (const name of Object.keys(shape)) {
    const requiredInSchema = !shape[name].safeParse(undefined).success;
    assert.equal(fields[name].required, requiredInSchema, `campul ${name}: required in config != schema`);
  }
  assert.equal(fields.body.required, true);
  assert.equal(fields.image.widget, 'image');
  assert.equal(fields.noindex.widget, 'boolean');
  assert.equal(fields.description.widget, 'ai-text');
  // `noindex`: default false, ca in schema.
  assert.ok(fields.noindex.lines.some((l) => /^\s+default: false$/.test(l)));
});

test('limitele din schema sunt reflectate in config (slug pattern, description max 300)', () => {
  const { slug, description } = pagesFields();
  const patternOf = (field) => {
    const line = field.lines.find((l) => /^\s+pattern: \[/.test(l));
    assert.ok(line, 'pattern lipseste');
    return /\['((?:[^']|'')*)'/.exec(line)[1];
  };
  assert.equal(patternOf(slug), SLUG_PATTERN.source);
  const re = new RegExp(patternOf(description));
  assert.ok(re.test('a'.repeat(300)));
  assert.ok(!re.test('a'.repeat(301)));
  assert.ok(!re.test(''));
  assert.ok(re.test('rand 1\nrand 2'), 'permite linii multiple');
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
