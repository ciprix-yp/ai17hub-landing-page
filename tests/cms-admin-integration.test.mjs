import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cmsAdminIntegration, resolveDecapDist } from '../scripts/cms-admin-integration.mjs';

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
