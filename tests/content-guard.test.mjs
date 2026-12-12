// Teste pentru garda "doar continut": scripts/content-guard.mjs + .github/workflows/content-guard.yml.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAllowedPath, isMaintainer, isRestricted, parseRawDiff, runGuard } from '../scripts/content-guard.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/content-guard.mjs', import.meta.url));
const WORKFLOWS = fileURLToPath(new URL('../.github/workflows/', import.meta.url));

// Git izolat de configul global/sistem (si pentru functia testata, care mosteneste mediul).
const GIT_ENV = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
Object.assign(process.env, GIT_ENV);

// ---------- (a) isAllowedPath ----------

test('isAllowedPath: cai permise', () => {
  for (const p of ['src/content/pages/x.ro.md', 'src/content/journal/a b.md', 'src/assets/uploads/a.PNG', 'src/assets/uploads/sub/dir/b.webp', 'src/content/.gitkeep', 'src/content/ăș.md']) {
    assert.equal(isAllowedPath(p), true, p);
  }
});

test('isAllowedPath: cai respinse', () => {
  const bad = [
    '../x.md', 'src/content/../../package.json', 'src/content', 'src/content/', 'src/contentx/a.md', 'src/Content/a.md',
    '.github/workflows/x.yml', 'package.json', 'src/content//a.md', '/src/content/a.md', 'src/content/./a.md',
    'src/content\\a.md', 'src/content/a\\b.md', 'src/content/a\0.md', 'src/assets/renders/x.jpg', 'functions/api/x.js',
    'wrangler.toml', 'public/_headers', '.pre-commit-config.yaml', 'src/content/.git/config', 'src/content/.GIT/x.md',
    'src/assets/uploads', 'src/assets/uploads/', 'src/assets/Uploads/a.png', '', undefined, null, 42,
  ];
  for (const p of bad) assert.equal(isAllowedPath(p), false, JSON.stringify(p));
});

// ---------- (b) restrictionat ----------

test('isRestricted: autor x branch', () => {
  assert.equal(isRestricted('ciprix-yp', 'feat/x'), false);
  assert.equal(isRestricted('CIPRIX-YP', 'feat/x'), false, 'majuscule');
  assert.equal(isRestricted('dependabot[bot]', 'dependabot/npm_and_yarn/x'), false);
  assert.equal(isRestricted('Dependabot[Bot]', 'main-x'), false);
  assert.equal(isRestricted('ciprix-yp', 'cms/x'), true, 'cms/ pe mentenant');
  assert.equal(isRestricted('ciprix-yp', 'CMS/x'), true, 'cms/ case-insensitive');
  assert.equal(isRestricted('ciprix-yp', 'cmsx/y'), false);
  assert.equal(isRestricted('ciprix-yp', 'feat/cms/x'), false, 'doar prefixul');
  assert.equal(isRestricted('ciprix-yp', 'cms-sandbox'), true, 'cms-sandbox pe mentenant');
  assert.equal(isRestricted('ciprix-yp', 'CMS-Sandbox'), true, 'cms-sandbox case-insensitive');
  assert.equal(isRestricted('dependabot[bot]', 'cms-sandbox'), true);
  assert.equal(isRestricted('ciprix-yp', 'cms-sandbox-x'), false, 'nume exact, nu prefix');
  assert.equal(isRestricted('ciprix-yp', 'xcms-sandbox'), false);
  assert.equal(isRestricted('ciprix-yp', 'feat/cms-sandbox'), false);
  assert.equal(isRestricted('alt-om', 'cms-sandbox-x'), true, 'non-mentenant ramane restrictionat');
  assert.equal(isRestricted('alt-om', 'feat/x'), true);
  assert.equal(isRestricted('ciprix-yp2', 'feat/x'), true);
  assert.equal(isMaintainer('dependabot'), false);
});

test('parseRawDiff: forma corecta si erori', () => {
  const sha = 'a'.repeat(40);
  const rec = (status, path, mode = '100644') => `:100644 ${mode} ${sha} ${sha} ${status}\0${path}\0`;
  assert.deepEqual(parseRawDiff(rec('M', 'a b') + rec('D', 'c', '000000')), [
    { newMode: '100644', newSha: sha, status: 'M', path: 'a b' },
    { newMode: '000000', newSha: sha, status: 'D', path: 'c' },
  ]);
  assert.deepEqual(parseRawDiff(''), []);
  assert.throws(() => parseRawDiff('garbage\0x\0'));
  assert.throws(() => parseRawDiff(`:100644 100644 ${sha} ${sha} M\0`), 'cale lipsa');
  assert.throws(() => parseRawDiff(`:100644 100644 ${sha} ${sha} R100\0a\0b\0`));
});

// ---------- (c) repo-uri git reale ----------

function git(dir, ...args) {
  return execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.quotepath=off', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
}
function put(dir, path, content = 'x\n') {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
}

/** Repo temporar cu un commit de baza; `change(dir)` aplica modificarile PR-ului. Intoarce { dir, env }. */
function pr(change, { author = 'alt-om', ref = 'feat/x', stageAll = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'content-guard-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'T');
  git(dir, 'config', 'user.email', 't@example.invalid');
  put(dir, 'src/content/pages/a.md', 'a\n');
  put(dir, 'src/content/pages/.gitkeep', '');
  put(dir, 'src/assets/uploads/u.png', 'png');
  put(dir, 'src/lib/code.js', 'export {};\n');
  put(dir, '.github/workflows/ci.yml', 'name: ci\n');
  put(dir, 'package.json', '{}\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  const base = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'switch', '-q', '-c', 'pr');
  change(dir);
  if (stageAll) git(dir, 'add', '-A'); // gitlink-ul n-are director in worktree: `add -A` l-ar scoate din index
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'pr');
  const head = git(dir, 'rev-parse', 'HEAD');
  return { dir, env: { GUARD_AUTHOR: author, GUARD_HEAD_REF: ref, GUARD_BASE_SHA: base, GUARD_HEAD_SHA: head } };
}

/** Ruleaza garda pe un PR sintetic si sterge repo-ul. */
function check(change, options) {
  const { dir, env } = pr(change, options);
  try {
    return { ...runGuard(env, { cwd: dir }), dir, env };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('repo real: PR curat, doar continut => trece', () => {
  const r = check((d) => {
    put(d, 'src/content/pages/a.md', 'changed\n');
    put(d, 'src/content/journal/new.md', 'n\n');
    put(d, 'src/assets/uploads/new.JPG', 'jpg');
  });
  assert.equal(r.code, 0, r.lines.join('\n'));
  assert.match(r.lines.join('\n'), /3 fisiere/);
});

test('repo real: diff gol => trece cu 0 fisiere', () => {
  const r = check(() => {});
  assert.equal(r.code, 0);
  assert.match(r.lines.join('\n'), /0 fisiere/);
});

test('repo real: modificarea unui fisier de cod pica si il numeste', () => {
  const r = check((d) => put(d, 'src/lib/code.js', 'evil\n'));
  assert.equal(r.code, 1);
  assert.match(r.lines.join('\n'), /"src\/lib\/code\.js"/);
  assert.ok(r.lines.some((l) => l.startsWith('::error::')));
});

test('repo real: redenumirea unui fisier de cod in src/content/x.md pica (D la calea veche)', () => {
  const r = check((d) => git(d, 'mv', 'src/lib/code.js', 'src/content/x.md'));
  assert.equal(r.code, 1);
  assert.match(r.lines.join('\n'), /"src\/lib\/code\.js"/);
});

test('repo real: redenumirea unui .md din src/content in afara pica (A la calea noua)', () => {
  const r = check((d) => git(d, 'mv', 'src/content/pages/a.md', 'docs-a.md'));
  assert.equal(r.code, 1);
  assert.match(r.lines.join('\n'), /"docs-a\.md"/);
});

test('repo real: mentenant pe head cms-sandbox care atinge cod pica; pe cms-sandbox-x trece', () => {
  const touch = (d) => put(d, 'package.json', '{"x":1}\n');
  for (const ref of ['cms-sandbox', 'CMS-SANDBOX']) {
    const r = check(touch, { author: 'ciprix-yp', ref });
    assert.equal(r.code, 1, ref);
    assert.match(r.lines.join('\n'), /"package\.json"/);
  }
  assert.equal(check(touch, { author: 'ciprix-yp', ref: 'cms-sandbox-x' }).code, 0);
  assert.equal(check(touch, { author: 'ciprix-yp', ref: 'xcms-sandbox' }).code, 0);
  assert.equal(check((d) => put(d, 'src/content/pages/a.md', 'n\n'), { author: 'ciprix-yp', ref: 'cms-sandbox' }).code, 0, 'continut trece');
});

const MB5 = 5 * 1024 * 1024;

test('imagini: exact 5 MB trece, 5 MB + 1 octet pica (adaugare si modificare)', () => {
  assert.equal(check((d) => put(d, 'src/assets/uploads/n.png', 'x'.repeat(MB5))).code, 0);
  const add = check((d) => put(d, 'src/assets/uploads/n.png', 'x'.repeat(MB5 + 1)));
  assert.equal(add.code, 1);
  assert.match(add.lines.join('\n'), /"src\/assets\/uploads\/n\.png"/);
  assert.ok(add.lines.some((l) => l.startsWith('::error::')));
  assert.equal(check((d) => put(d, 'src/assets/uploads/u.png', 'y'.repeat(MB5 + 1))).code, 1, 'modificare');
  assert.equal(check((d) => put(d, 'src/assets/uploads/u.png', 'y'.repeat(MB5))).code, 0);
});

test('imagini: redenumirea unei imagini mari (D + A) pica; stergerea nu se masoara', () => {
  const dir = pr((d) => put(d, 'src/assets/uploads/big.png', 'x'.repeat(MB5 + 1)));
  try {
    // al doilea PR: redenumeste imaginea mare existenta in baza
    git(dir.dir, 'switch', '-q', '-c', 'pr2');
    const base = git(dir.dir, 'rev-parse', 'HEAD');
    git(dir.dir, 'mv', 'src/assets/uploads/big.png', 'src/assets/uploads/renamed.png');
    git(dir.dir, 'commit', '-q', '-m', 'mv');
    const head = git(dir.dir, 'rev-parse', 'HEAD');
    const r = runGuard({ ...dir.env, GUARD_BASE_SHA: base, GUARD_HEAD_SHA: head }, { cwd: dir.dir });
    assert.equal(r.code, 1, r.lines.join('\n'));
    assert.match(r.lines.join('\n'), /"src\/assets\/uploads\/renamed\.png"/);
    // stergerea imaginii mari: trece
    git(dir.dir, 'rm', '-q', 'src/assets/uploads/renamed.png');
    git(dir.dir, 'commit', '-q', '-m', 'rm');
    const head2 = git(dir.dir, 'rev-parse', 'HEAD');
    assert.equal(runGuard({ ...dir.env, GUARD_BASE_SHA: head, GUARD_HEAD_SHA: head2 }, { cwd: dir.dir }).code, 0);
  } finally {
    rmSync(dir.dir, { recursive: true, force: true });
  }
});

test('imagini: fail-closed cand git cat-file esueaza sau intoarce ceva neasteptat; .md nu se masoara', () => {
  const sha = 'a'.repeat(40);
  const env = { GUARD_AUTHOR: 'alt-om', GUARD_HEAD_REF: 'feat/x', GUARD_BASE_SHA: 'b'.repeat(40), GUARD_HEAD_SHA: 'c'.repeat(40) };
  const diff = (path) => `:000000 100644 ${'0'.repeat(40)} ${sha} A\0${path}\0`;
  const fake = (path, catFile) => (args) => {
    if (args[0] === 'diff') return diff(path);
    assert.deepEqual(args.slice(0, 2), ['cat-file', '-s']);
    return catFile();
  };
  const img = 'src/assets/uploads/a.png';
  assert.equal(runGuard(env, { git: fake(img, () => '10\n') }).code, 0);
  assert.equal(runGuard(env, { git: fake(img, () => { throw new Error('x'); }) }).code, 1);
  assert.equal(runGuard(env, { git: fake(img, () => 'abc') }).code, 1);
  assert.equal(runGuard(env, { git: fake(img, () => '') }).code, 1);
  assert.equal(runGuard(env, { git: fake(img, () => String(MB5 + 1)) }).code, 1);
  assert.equal(runGuard(env, { git: fake('src/content/a.md', () => { throw new Error('nu se masoara'); }) }).code, 0);
});

test('imagini: SHA nou abreviat (7 caractere) in diff => refuz, fara apel cat-file', () => {
  const env = { GUARD_AUTHOR: 'alt-om', GUARD_HEAD_REF: 'feat/x', GUARD_BASE_SHA: 'b'.repeat(40), GUARD_HEAD_SHA: 'c'.repeat(40) };
  const catFileCalls = [];
  const git2 = (args) => {
    if (args[0] === 'diff') return `:000000 100644 ${'0'.repeat(7)} ${'a'.repeat(7)} A\0src/assets/uploads/a.png\0`;
    if (args[0] === 'cat-file') catFileCalls.push(args);
    return '10\n';
  };
  assert.equal(runGuard(env, { git: git2 }).code, 1);
  assert.deepEqual(catFileCalls, [], 'cat-file nu trebuie apelat cu un SHA abreviat');
});

test('imagini: git replace (blob mare => mic) nu ocoleste limita', () => {
  const { dir, env } = pr((d) => put(d, 'src/assets/uploads/big.png', 'x'.repeat(MB5 + 1)));
  try {
    const bigSha = git(dir, 'rev-parse', `${env.GUARD_HEAD_SHA}:src/assets/uploads/big.png`);
    const smallSha = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: dir, input: 'small', encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
    git(dir, 'replace', bigSha, smallSha);
    assert.equal(git(dir, 'cat-file', '-s', bigSha), '5', 'replace e activ fara protectie');
    const r = runGuard(env, { cwd: dir });
    assert.equal(r.code, 1, r.lines.join('\n'));
    assert.match(r.lines.join('\n'), /big\.png/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI pornit printr-un symlink, cu env lipsa, iese 1 (nu 0 silentios)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'content-guard-link-'));
  try {
    const link = join(dir, 'guard-link.mjs');
    symlinkSync(SCRIPT, link);
    const r = spawnSync(process.execPath, [link], { cwd: dir, env: { PATH: process.env.PATH }, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /fail-closed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('repo real: redenumire in interiorul continutului trece', () => {
  assert.equal(check((d) => git(d, 'mv', 'src/content/pages/a.md', 'src/content/pages/b.md')).code, 0);
});

test('repo real: stergerea unui fisier din .github/ pica; stergerea .gitkeep din continut trece', () => {
  const r = check((d) => rmSync(join(d, '.github/workflows/ci.yml')));
  assert.equal(r.code, 1);
  assert.match(r.lines.join('\n'), /"\.github\/workflows\/ci\.yml"/);
  assert.equal(check((d) => rmSync(join(d, 'src/content/pages/.gitkeep'))).code, 0);
});

test('repo real: symlink in src/content catre ../../.github pica (si fara extensie)', () => {
  for (const name of ['link.md', 'link']) {
    const r = check((d) => {
      mkdirSync(join(d, 'src/content'), { recursive: true });
      symlinkSync('../../.github', join(d, 'src/content', name));
    });
    assert.equal(r.code, 1, name);
  }
});

test('repo real: gitlink (submodul) in src/content pica', () => {
  const r = check((d) => git(d, 'update-index', '--add', '--cacheinfo', `160000,${'b'.repeat(40)},src/content/sub`), { stageAll: false });
  assert.equal(r.code, 1);
  assert.match(r.lines.join('\n'), /"src\/content\/sub"/);
});

test('repo real: chmod +x pe un .md pica; mod 100755 la fisier nou pica', () => {
  assert.equal(check((d) => { chmodSync(join(d, 'src/content/pages/a.md'), 0o755); }).code, 1);
  assert.equal(check((d) => { put(d, 'src/content/n.md'); chmodSync(join(d, 'src/content/n.md'), 0o755); }).code, 1);
});

test('repo real: nume cu newline, ghilimele, unicode: valid trece, extensie rea pica doar el', () => {
  const ok = check((d) => {
    put(d, 'src/content/pages/a\nb.md');
    put(d, 'src/content/pages/c"d.md');
    put(d, 'src/content/pages/ăș ț.md');
    put(d, 'src/assets/uploads/x\ny.png');
  });
  assert.equal(ok.code, 0, ok.lines.join('\n'));
  assert.match(ok.lines.join('\n'), /4 fisiere/);
  const bad = check((d) => {
    put(d, 'src/content/pages/ok.md');
    put(d, 'src/content/pages/x\n::error::pwned.ts');
  });
  assert.equal(bad.code, 1);
  for (const line of bad.lines) assert.ok(!line.includes('\n') && !/^::error::pwned/.test(line), JSON.stringify(line));
  assert.ok(bad.lines.some((l) => l.includes('\\n::error::pwned.ts')), 'calea apare doar escapata');
  assert.ok(!bad.lines.some((l) => l.includes('ok.md')), 'cele valide nu se listeaza');
});

test('repo real: extensii: .md sub uploads, imagine sub content, svg, .ts sub content pica', () => {
  for (const p of ['src/assets/uploads/a.md', 'src/content/a.png', 'src/assets/uploads/a.svg', 'src/content/a.ts', 'src/content/a', 'src/content/a.mdx']) {
    assert.equal(check((d) => put(d, p)).code, 1, p);
  }
  for (const p of ['src/assets/uploads/a.avif', 'src/assets/uploads/a.gif', 'src/assets/uploads/a.jpeg']) {
    assert.equal(check((d) => put(d, p)).code, 0, p);
  }
});

test('repo real: sters + adaugat (continut) trece', () => {
  assert.equal(check((d) => { rmSync(join(d, 'src/content/pages/a.md')); put(d, 'src/content/pages/z.md'); }).code, 0);
});

test('repo real: mentenant pe branch obisnuit trece cu cod; pe cms/x pica; autor necunoscut pica', () => {
  const code = (d) => put(d, 'src/lib/code.js', 'changed\n');
  assert.equal(check(code, { author: 'ciprix-yp', ref: 'feat/x' }).code, 0);
  assert.equal(check(code, { author: 'dependabot[bot]', ref: 'dependabot/x' }).code, 0);
  assert.equal(check(code, { author: 'ciprix-yp', ref: 'cms/x' }).code, 1);
  assert.equal(check(code, { author: 'necunoscut', ref: 'feat/x' }).code, 1);
  assert.equal(check(code, { author: 'CIPRIX-YP', ref: 'CMS/x' }).code, 1);
  // pe cms/ continutul trece
  assert.equal(check((d) => put(d, 'src/content/pages/a.md', 'z\n'), { author: 'ciprix-yp', ref: 'cms/x' }).code, 0);
});

test('env lipsa/gol => esec (fail-closed), si SHA invalid => esec', () => {
  const { dir, env } = pr((d) => put(d, 'src/content/n.md'));
  try {
    for (const key of Object.keys(env)) {
      for (const value of [undefined, '']) {
        const r = runGuard({ ...env, [key]: value }, { cwd: dir });
        assert.equal(r.code, 1, `${key}=${JSON.stringify(value)}`);
        assert.match(r.lines.join('\n'), /GUARD_/);
      }
    }
    assert.equal(runGuard({ ...env, GUARD_BASE_SHA: 'main' }, { cwd: dir }).code, 1);
    assert.equal(runGuard({ ...env, GUARD_HEAD_SHA: `${env.GUARD_HEAD_SHA}\n--output=x` }, { cwd: dir }).code, 1);
    // SHA valid ca forma, dar inexistent => eroare git => esec
    assert.equal(runGuard({ ...env, GUARD_HEAD_SHA: 'c'.repeat(40) }, { cwd: dir }).code, 1);
    assert.equal(runGuard({}, { cwd: dir }).code, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- (d) CLI end-to-end ----------

test('CLI: cod de iesire si iesire fara textul brut al unei cai cu newline', () => {
  const { dir, env } = pr((d) => put(d, 'src/content/pages/x\n::error::pwned.ts'));
  try {
    const run = (extra) => spawnSync(process.execPath, [SCRIPT], { cwd: dir, env: { PATH: process.env.PATH, ...GIT_ENV, ...env, ...extra }, encoding: 'utf8' });
    const bad = run({});
    assert.equal(bad.status, 1);
    const out = `${bad.stdout}${bad.stderr}`;
    assert.ok(!/^::error::pwned/m.test(out), 'nicio linie falsa de workflow command');
    assert.ok(!out.includes('x\n::error::pwned'), 'fara textul brut');
    assert.match(out, /^::error::content-guard: /m);
    const maintainer = run({ GUARD_AUTHOR: 'ciprix-yp', GUARD_HEAD_REF: 'feat/x' });
    assert.equal(maintainer.status, 0);
    assert.equal(run({ GUARD_AUTHOR: '' }).status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('importul scriptului nu ruleaza CLI-ul (nu iese din proces)', async () => {
  const mod = await import('../scripts/content-guard.mjs');
  assert.equal(typeof mod.runGuard, 'function');
});

// ---------- (e) contract pe workflow ----------

/** Textul fara linii de comentariu. */
const code = (name) =>
  readFileSync(join(WORKFLOWS, name), 'utf8')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');

test('workflow content-guard: pull_request_target, nu pull_request, permisiuni minime, fara secrete', () => {
  const text = code('content-guard.yml');
  assert.match(text, /^name: content-guard$/m);
  assert.match(text, /^on:\n {2}pull_request_target:\n {4}types: \[opened, synchronize, reopened, edited, ready_for_review\]$/m);
  assert.ok(!/^\s*pull_request:/m.test(text), 'nu pull_request');
  assert.match(text, /^permissions:\n {2}contents: read\n\n/m);
  assert.equal((text.match(/^\s*permissions:/gm) ?? []).length, 1, 'o singura sectiune permissions');
  assert.ok(!/secrets\./.test(readFileSync(join(WORKFLOWS, 'content-guard.yml'), 'utf8')), 'nicio referinta la secrets.');
  assert.match(text, /^ {2}content-guard:$/m, 'id-ul jobului');
  assert.match(text, /timeout-minutes: 5/);
  assert.match(text, /fetch-depth: 0/);
  assert.match(text, /node scripts\/content-guard\.mjs/);
  assert.ok(!/^\s*ref:/m.test(text), 'checkout fara ref:');
});

test('workflow content-guard: capul PR-ului se aduce dupa SHA (din env), fara refs/pull si fara checkout al lui', () => {
  const text = code('content-guard.yml');
  assert.match(text, /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(text, /run: git fetch --no-tags origin "\$\{HEAD_SHA\}"$/m);
  assert.ok(!/refs\/pull|refs\/remotes/.test(text));
});

test('workflow content-guard: toate uses: pe SHA de 40 hex', () => {
  const uses = [...code('content-guard.yml').matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
  assert.ok(uses.length >= 1);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, u);
});

test('workflow content-guard: valorile atacatorului doar in env:, niciodata in run:', () => {
  const lines = code('content-guard.yml').split('\n');
  const attacker = /github\.event\.pull_request\.(head\.ref|user\.login)|github\.head_ref|github\.actor|\$\{\{/;
  for (let i = 0; i < lines.length; i += 1) {
    const run = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]);
    if (!run) continue;
    const indent = run[1].length;
    const block = [run[2]];
    for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].search(/\S/) > indent); j += 1) block.push(lines[j]);
    assert.ok(!attacker.test(block.join('\n')), `run: contine interpolare/valoare atacator: ${block.join(' ')}`);
  }
});

// ---------- T4: ci.yml si security.yml pe pull_request fara filtru de branch ----------

test('ci.yml si security.yml: pull_request fara branches/paths (ruleaza si pe PR-uri catre cms-sandbox)', () => {
  for (const name of ['ci.yml', 'security.yml']) {
    const text = code(name);
    const m = /^on:\n((?:(?: {2}.*)?\n)+)/m.exec(text);
    assert.ok(m, `${name}: sectiunea on:`);
    const lines = m[1].split('\n');
    const index = lines.findIndex((l) => /^ {2}pull_request:\s*$/.test(l));
    assert.ok(index >= 0, `${name}: pull_request: lipseste`);
    // cheile de sub pull_request (indentare > 2) pana la urmatorul trigger
    const nested = [];
    for (let i = index + 1; i < lines.length && (lines[i].trim() === '' || /^ {3,}/.test(lines[i])); i += 1) nested.push(lines[i]);
    assert.equal(nested.join('').trim(), '', `${name}: pull_request are filtre (${nested.join(' ').trim()})`);
    assert.ok(!/^ {2}pull_request:[ \t]*\S/m.test(text), `${name}: pull_request inline cu filtre`);
  }
});
