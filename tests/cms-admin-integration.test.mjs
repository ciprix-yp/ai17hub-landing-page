import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cmsAdminIntegration, resolveDecapDist, writeNoindex } from '../scripts/cms-admin-integration.mjs';

/** Sandbox cu un `src` (sursa editorului) si un `out` (outDir al build-ului). */
function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'cms-admin-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, 'src');
  const out = join(root, 'out');
  mkdirSync(join(src, 'sub'), { recursive: true });
  mkdirSync(out);
  writeFileSync(join(src, 'index.html'), '<p>admin</p>');
  writeFileSync(join(src, 'sub', 'a.js'), 'x');
  // Bundle Decap fals: ce se copiaza (intrare, chunk, wasm, licenta) si ce nu (map, duplicatul cms.js, css).
  const decap = join(root, 'decap-dist');
  mkdirSync(decap);
  for (const name of ['decap-cms.js', '103.decap-cms.js', 'abc123.wasm', 'decap-cms.js.LICENSE.txt']) writeFileSync(join(decap, name), name);
  for (const name of ['decap-cms.js.map', '103.decap-cms.js.map', 'cms.js', '103.cms.js', 'cms.css']) writeFileSync(join(decap, name), name);
  return { src, out, decap, dir: pathToFileURL(`${out}/`) };
}
const done = (integration, dir) => integration.hooks['astro:build:done']({ dir });

test('production: nu copiaza nimic, chiar daca exista sursa', async (t) => {
  const { src, out, dir } = sandbox(t);
  await done(cmsAdminIntegration('production', { sourceDir: src }), dir);
  assert.ok(!existsSync(join(out, 'admin')));
});

test('production cu dist/admin pre-existent: arunca', async (t) => {
  const { src, out, dir } = sandbox(t);
  mkdirSync(join(out, 'admin'));
  await assert.rejects(done(cmsAdminIntegration('production', { sourceDir: src }), dir), /dist\/admin/);
});

test('preview: copiaza recursiv sursa in dist/admin', async (t) => {
  const { src, out, decap, dir } = sandbox(t);
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir);
  assert.equal(readFileSync(join(out, 'admin', 'index.html'), 'utf8'), '<p>admin</p>');
  assert.equal(readFileSync(join(out, 'admin', 'sub', 'a.js'), 'utf8'), 'x');
});

test('preview: copiaza in dist/admin/decap doar ce serveste editorul (fara .map, cms.js, css)', async (t) => {
  const { src, out, decap, dir } = sandbox(t);
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir);
  assert.deepEqual(readdirSync(join(out, 'admin', 'decap')).sort(), ['103.decap-cms.js', 'abc123.wasm', 'decap-cms.js', 'decap-cms.js.LICENSE.txt']);
});

test('preview fara director sursa al editorului: arunca, fara a produce dist/admin', async (t) => {
  const { src, out, decap, dir } = sandbox(t);
  await assert.rejects(done(cmsAdminIntegration('preview', { sourceDir: join(src, 'nu-exista'), decapDist: decap }), dir), /cms\/admin/);
  assert.ok(!existsSync(join(out, 'admin')));
});

test('preview: decapDist cu slash final se normalizeaza (se copiaza aceleasi fisiere)', async (t) => {
  const { src, out, decap, dir } = sandbox(t);
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: `${decap}/` }), dir);
  assert.deepEqual(readdirSync(join(out, 'admin', 'decap')).sort(), ['103.decap-cms.js', 'abc123.wasm', 'decap-cms.js', 'decap-cms.js.LICENSE.txt']);
});

test('preview: un fisier din bundle de 25 MiB sau mai mare opreste build-ul', async (t) => {
  const { src, decap, dir } = sandbox(t);
  writeFileSync(join(decap, '103.decap-cms.js'), Buffer.alloc(25 * 1024 * 1024));
  await assert.rejects(done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir), /25 MiB/);
  // chiar sub limita trece
  writeFileSync(join(decap, '103.decap-cms.js'), Buffer.alloc(25 * 1024 * 1024 - 1));
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir);
});

test('preview: bundle fara decap-cms.js (doar chunk-uri) arunca', async (t) => {
  const { src, out, dir } = sandbox(t);
  const empty = join(out, '..', 'bundle-gol');
  mkdirSync(empty);
  writeFileSync(join(empty, '103.decap-cms.js'), 'x');
  await assert.rejects(done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: empty }), dir), /decap-cms\.js/);
});

test('preview cu bundle Decap lipsa: arunca cu mesaj clar', async (t) => {
  const { src, out, dir } = sandbox(t);
  await assert.rejects(done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: join(out, 'nu-exista') }), dir), /decap-cms/);
});

test('resolveDecapDist gaseste pachetul instalat, fara cale .pnpm hardcodata', () => {
  const dist = resolveDecapDist();
  assert.ok(existsSync(join(dist, 'decap-cms.js')), dist);
});

test('calea implicita a sursei nu depinde de cwd', () => {
  assert.equal(cmsAdminIntegration('preview').name, 'cms-admin');
});

const PUBLIC_HEADERS = '/*\n  X-Frame-Options: DENY\n\n/admin/*\n  ! Content-Security-Policy\n  Content-Security-Policy: default-src \'none\'\n';
const PUBLIC_ROBOTS = 'User-agent: *\nAllow: /\n';

test('preview: noindex in dist/_headers (bloc /* la sfarsit, regulile existente intacte); robots.txt ramane neschimbat', async (t) => {
  const { src, out, decap, dir } = sandbox(t);
  writeFileSync(join(out, '_headers'), PUBLIC_HEADERS);
  writeFileSync(join(out, 'robots.txt'), PUBLIC_ROBOTS);
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir);
  const headers = readFileSync(join(out, '_headers'), 'utf8');
  assert.ok(headers.startsWith(PUBLIC_HEADERS), 'regulile existente (inclusiv `! Header` din /admin/*) raman neschimbate');
  assert.match(headers.slice(PUBLIC_HEADERS.length), /^\n# [^\n]+\n\/\*\n {2}X-Robots-Tag: noindex, nofollow\n$/);
  assert.equal(headers.match(/X-Robots-Tag/g).length, 1);
  assert.equal(readFileSync(join(out, 'robots.txt'), 'utf8'), PUBLIC_ROBOTS, 'robots.txt nu se schimba: Disallow ar ascunde antetul de crawler');
});

test('preview: fara _headers existent, fisierul se creeaza cu blocul noindex; fara newline final, blocul ramane separat', async (t) => {
  const { src, out, decap, dir } = sandbox(t);
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir);
  assert.match(readFileSync(join(out, '_headers'), 'utf8'), /^# [^\n]+\n\/\*\n {2}X-Robots-Tag: noindex, nofollow\n$/);
  assert.ok(!existsSync(join(out, 'robots.txt')), 'fara robots.txt creat de integrare');
  rmSync(join(out, '_headers'));
  writeFileSync(join(out, '_headers'), '/*\n  X-Frame-Options: DENY');
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir);
  assert.match(readFileSync(join(out, '_headers'), 'utf8'), /^\/\*\n {2}X-Frame-Options: DENY\n\n# [^\n]+\n\/\*\n {2}X-Robots-Tag: noindex, nofollow\n$/);
});

test('preview: writeNoindex e idempotent (a doua rulare nu mai adauga blocul)', async (t) => {
  const { src, out, decap, dir } = sandbox(t);
  writeFileSync(join(out, '_headers'), PUBLIC_HEADERS);
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir);
  const once = readFileSync(join(out, '_headers'), 'utf8');
  await done(cmsAdminIntegration('preview', { sourceDir: src, decapDist: decap }), dir);
  assert.equal(readFileSync(join(out, '_headers'), 'utf8'), once);
  assert.equal(once.match(/X-Robots-Tag/g).length, 1);
});

test('production: _headers si robots.txt raman neatinse (fara X-Robots-Tag)', async (t) => {
  const { src, out, dir } = sandbox(t);
  writeFileSync(join(out, '_headers'), PUBLIC_HEADERS);
  writeFileSync(join(out, 'robots.txt'), PUBLIC_ROBOTS);
  await done(cmsAdminIntegration('production', { sourceDir: src }), dir);
  assert.equal(readFileSync(join(out, '_headers'), 'utf8'), PUBLIC_HEADERS);
  assert.equal(readFileSync(join(out, 'robots.txt'), 'utf8'), PUBLIC_ROBOTS);
});

test('writeNoindex: _headers care nu se poate citi (director, nu ENOENT) => arunca, fara sa scrie nimic', async (t) => {
  const { out } = sandbox(t);
  mkdirSync(join(out, '_headers'));
  await assert.rejects(writeNoindex(out), (error) => error.code === 'EISDIR');
  assert.deepEqual(readdirSync(join(out, '_headers')), []);
});
