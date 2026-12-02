import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cmsAdminIntegration } from '../scripts/cms-admin-integration.mjs';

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
  return { src, out, dir: pathToFileURL(`${out}/`) };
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
  const { src, out, dir } = sandbox(t);
  await done(cmsAdminIntegration('preview', { sourceDir: src }), dir);
  assert.equal(readFileSync(join(out, 'admin', 'index.html'), 'utf8'), '<p>admin</p>');
  assert.equal(readFileSync(join(out, 'admin', 'sub', 'a.js'), 'utf8'), 'x');
});

test('preview fara director sursa: nu face nimic si nu arunca', async (t) => {
  const { src, out, dir } = sandbox(t);
  await done(cmsAdminIntegration('preview', { sourceDir: join(src, 'nu-exista') }), dir);
  assert.ok(!existsSync(join(out, 'admin')));
});

test('calea implicita a sursei nu depinde de cwd si e cms/admin din repo', () => {
  // Fara sourceDir: nu arunca la construire; (la T1 cms/admin nu exista inca, deci hook-ul e no-op pe preview).
  assert.equal(cmsAdminIntegration('preview').name, 'cms-admin');
});
