// Teste suplimentare (verificare independenta) pentru scripts/content-guard.mjs: scenarii pe care testele autorului
// nu le acopera: PR cu commit de merge din baza, autori asemanatori cu un mentenant, head ref cu caractere speciale.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isMaintainer, isRestricted, runGuard } from '../scripts/content-guard.mjs';

// Git izolat de configul global/sistem (si pentru functia testata, care mosteneste mediul).
const GIT_ENV = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
Object.assign(process.env, GIT_ENV);

const git = (dir, ...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
const put = (dir, path, content = 'x\n') => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
};

/** Repo temporar cu un commit de baza pe `main`; apelantul sterge `dir`. */
function baseRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'content-guard-qa-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'T');
  git(dir, 'config', 'user.email', 't@example.invalid');
  put(dir, 'src/content/pages/a.md', 'a\n');
  put(dir, 'package.json', '{}\n');
  put(dir, '.github/workflows/ci.yml', 'name: ci\n');
  put(dir, 'scripts/b.js', 'export {};\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  return dir;
}
const commitAll = (dir, message) => {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
};
const guardEnv = (base, head, author = 'alt-om', ref = 'feat/x') => ({ GUARD_AUTHOR: author, GUARD_HEAD_REF: ref, GUARD_BASE_SHA: base, GUARD_HEAD_SHA: head });

test('PR care a adus main in branch (commit de merge): se verifica doar diff-ul PR-ului, nu codul din main', () => {
  const dir = baseRepo();
  try {
    git(dir, 'switch', '-q', '-c', 'pr');
    put(dir, 'src/content/pages/n.md');
    commitAll(dir, 'content');
    git(dir, 'switch', '-q', 'main');
    put(dir, 'package.json', '{"nou":1}\n');
    put(dir, '.github/workflows/ci.yml', 'name: ci2\n');
    const mainTip = commitAll(dir, 'main: cod nou');
    git(dir, 'switch', '-q', 'pr');
    git(dir, 'merge', '-q', '--no-edit', 'main');
    const head = git(dir, 'rev-parse', 'HEAD');
    const r = runGuard(guardEnv(mainTip, head), { cwd: dir });
    assert.equal(r.code, 0, r.lines.join('\n'));
    assert.match(r.lines.join('\n'), /1 fisiere verificate/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('commit de merge care modifica cod in plus fata de ambii parinti pica', () => {
  const dir = baseRepo();
  try {
    git(dir, 'switch', '-q', '-c', 'pr');
    put(dir, 'src/content/pages/n.md');
    commitAll(dir, 'content');
    git(dir, 'switch', '-q', 'main');
    put(dir, 'src/content/m.md');
    const mainTip = commitAll(dir, 'main');
    git(dir, 'switch', '-q', 'pr');
    git(dir, 'merge', '-q', '--no-commit', '--no-ff', 'main');
    put(dir, 'scripts/b.js', 'evil();\n');
    const head = commitAll(dir, 'merge cu cod ascuns');
    const r = runGuard(guardEnv(mainTip, head), { cwd: dir });
    assert.equal(r.code, 1);
    assert.match(r.lines.join('\n'), /scripts\/b\.js/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('autori asemanatori cu un mentenant (cratima unicode, spatii, chirilic, latime completa, [bot]) raman restrictionati', () => {
  const lookalikes = ['ciprix‐yp', 'ciprix-yp ', ' ciprix-yp', 'ciprix-yp\n', 'сiprix-yp', 'ｃiprix-yp', 'CIPRİX-YP', 'ciprix-yp[bot]', 'dependabot', 'dependabot[bot] ', 'ciprix--yp', ''];
  for (const author of lookalikes) {
    assert.equal(isMaintainer(author), false, JSON.stringify(author));
    assert.equal(isRestricted(author, 'feat/x'), true, JSON.stringify(author));
  }
  const dir = baseRepo();
  try {
    git(dir, 'switch', '-q', '-c', 'pr');
    const base = git(dir, 'rev-parse', 'main');
    put(dir, 'package.json', '{"x":1}\n');
    const head = commitAll(dir, 'cod');
    // Un autor cu nume asemanator trebuie sa pice cand atinge cod (autorul gol cade pe fail-closed, tot cod 1).
    for (const author of lookalikes.filter((a) => a !== '')) {
      assert.equal(runGuard(guardEnv(base, head, author), { cwd: dir }).code, 1, JSON.stringify(author));
    }
    // Majusculele reale ale unui mentenant trec (logarea GitHub nu face diferenta intre litere mari si mici).
    assert.equal(runGuard(guardEnv(base, head, 'Ciprix-YP'), { cwd: dir }).code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('head ref cu caractere speciale nu e interpretat; un mentenant pe cms/<special> ramane restrictionat', () => {
  const dir = baseRepo();
  try {
    git(dir, 'switch', '-q', '-c', 'pr');
    const base = git(dir, 'rev-parse', 'main');
    put(dir, 'package.json', '{"x":1}\n');
    const head = commitAll(dir, 'cod');
    for (const ref of ['cms/$(id)', 'cms/;`id`', 'cms/"; echo pwned', 'cms/%s%n', 'cms/ x']) {
      const r = runGuard(guardEnv(base, head, 'ciprix-yp', ref), { cwd: dir });
      assert.equal(r.code, 1, JSON.stringify(ref));
      assert.ok(!r.lines.join('\n').includes('pwned'), 'refului nu apare in iesire');
    }
    // Pe un branch obisnuit cu caractere speciale, mentenantul trece.
    assert.equal(runGuard(guardEnv(base, head, 'ciprix-yp', 'feat/$(id)'), { cwd: dir }).code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GUARD_BASE_SHA / GUARD_HEAD_SHA cu forma de optiune git sau revizie sunt refuzate inainte de a rula git', () => {
  const calls = [];
  const git2 = (args) => {
    calls.push(args);
    return '';
  };
  for (const bad of ['--output=/tmp/x', 'HEAD', 'main', `${'a'.repeat(40)}\n`, 'A'.repeat(40), `${'a'.repeat(39)}`, `${'a'.repeat(41)}`]) {
    const r = runGuard(guardEnv(bad, 'b'.repeat(40)), { git: git2 });
    assert.equal(r.code, 1, JSON.stringify(bad));
    const r2 = runGuard(guardEnv('a'.repeat(40), bad), { git: git2 });
    assert.equal(r2.code, 1, JSON.stringify(bad));
  }
  assert.equal(calls.length, 0, 'git nu e apelat pentru SHA invalide');
});
