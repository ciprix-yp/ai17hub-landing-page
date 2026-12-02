// Teste de build pentru etapa PUBLIC_SITE_STAGE. NU are sufixul .test.mjs: e importat din capture-form.test.mjs,
// ca toate build-urile `astro build` sa ruleze in serie, in acelasi proces (doua build-uri paralele in acelasi cache
// dau esecuri aleatorii). Se poate rula si singur: `node --test tests/cms-stage-build.mjs`.
//
// Build-ul `preview` copiaza cms/admin/ in dist/admin/ DOAR daca directorul sursa exista (il adauga T2); copierea
// in sine e acoperita cu un director sursa injectat in tests/cms-admin-integration.test.mjs. Aici: productie curata,
// valoare invalida => build pica, preview trece, iar daca exista cms/admin, dist/admin il oglindeste.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, textFiles } from './legal-build.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Build (campuri firmei completate cu valori de test) cu etapa data; apelantul sterge r.dir. */
const stageBuild = (stage) => build({ filled: true, extraEnv: { PUBLIC_SITE_STAGE: stage } });

test('build production (etapa implicita sau explicita): fara dist/admin si fara marcaje CMS', { timeout: 300_000 }, () => {
  for (const stage of ['', 'production']) {
    const r = stageBuild(stage);
    try {
      assert.equal(r.status, 0, r.output);
      assert.ok(!existsSync(join(r.dir, 'admin')), `dist/admin nu trebuie sa existe (stage=${JSON.stringify(stage)})`);
      for (const p of textFiles(r.dir)) {
        const text = readFileSync(p, 'utf8');
        assert.ok(!/decap-cms|\/api\/cms|cms\/admin/.test(text), `${p}: marcaj CMS in productie`);
      }
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  }
});

test('build cu PUBLIC_SITE_STAGE necunoscut pica, fara dist', { timeout: 300_000 }, () => {
  const r = stageBuild('weird');
  try {
    assert.notEqual(r.status, 0, 'build-ul trebuie sa pice');
    assert.match(r.output, /PUBLIC_SITE_STAGE/);
    assert.ok(!r.output.includes('weird'), 'nu afiseaza valoarea');
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('build preview: trece; dist/admin exista daca exista cms/admin (si il oglindeste), altfel nu', { timeout: 300_000 }, () => {
  const r = stageBuild('preview');
  try {
    assert.equal(r.status, 0, r.output);
    const source = join(ROOT, 'cms', 'admin');
    if (existsSync(source)) {
      const names = readdirSync(source).sort();
      assert.ok(names.length > 0, 'cms/admin nu e gol');
      assert.deepEqual(readdirSync(join(r.dir, 'admin')).sort(), names);
    } else {
      assert.ok(!existsSync(join(r.dir, 'admin')), 'fara cms/admin nu apare dist/admin');
    }
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});
