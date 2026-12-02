// Garda "doar continut": un PR al unui non-mentenant (sau de pe un branch `cms/*`) poate atinge DOAR continutul
// (src/content/**/*.md si imaginile din src/assets/uploads/). Orice altceva => esec. Inlocuieste CODEOWNERS
// (autorul unic nu se poate auto-aproba). Ruleaza din .github/workflows/content-guard.yml, cu `node` simplu.
//
// JS pur ESM, fara dependente. Intrari prin env (toate obligatorii, fail-closed):
//   GUARD_AUTHOR (login-ul autorului PR), GUARD_HEAD_REF (branch-ul PR), GUARD_BASE_SHA, GUARD_HEAD_SHA.
// Valorile atacatorului (autor, branch, nume de fisiere) nu apar in iesire decat prin JSON.stringify, iar
// mesajele `::error::` sunt text fix.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * Mentenantii: PR-urile lor pe branch-uri obisnuite nu sunt restrictionate. `dependabot[bot]` e inclus ca PR-urile
 * Dependabot (care ating package.json, lockfile, workflow-uri) sa nu fie blocate; doar GitHub poate seta acel login.
 */
export const MAINTAINERS = Object.freeze(['ciprix-yp', 'dependabot[bot]']);

const CONTENT_PREFIX = 'src/content/';
const UPLOADS_PREFIX = 'src/assets/uploads/';
const IMAGE_EXTENSIONS = Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif']); // SVG exclus: poate contine script
const MAX_LISTED = 50;
const SHA_RE = /^[0-9a-f]{40}$/;

/** @param {string} login */
export const isMaintainer = (login) => MAINTAINERS.includes(String(login).toLowerCase());

/**
 * Restrictionat = autorul nu e mentenant SAU branch-ul incepe cu `cms/` (case-insensitive).
 * @param {string} author @param {string} headRef
 */
export const isRestricted = (author, headRef) => !isMaintainer(author) || String(headRef).toLowerCase().startsWith('cms/');

/** Extensia (lowercase, cu punct) a ultimului segment; '' daca nu are. */
function extensionOf(path) {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

/**
 * Calea e permisa daca sta sub src/content/ sau src/assets/uploads/ (prefix exact, case-sensitive), fara segmente
 * goale, `.`, `..` sau `.git`, fara `\` si fara NUL, cu ceva dupa prefix.
 * @param {unknown} path
 */
export function isAllowedPath(path) {
  if (typeof path !== 'string' || path.includes('\0') || path.includes('\\')) return false;
  const prefix = [CONTENT_PREFIX, UPLOADS_PREFIX].find((p) => path.startsWith(p));
  if (prefix === undefined || path.length === prefix.length) return false;
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..' && segment.toLowerCase() !== '.git');
}

/** Extensia permisa pentru calea (deja validata): .md sub src/content/, imagini sub src/assets/uploads/. */
function isAllowedExtension(path) {
  const ext = extensionOf(path);
  return path.startsWith(CONTENT_PREFIX) ? ext === '.md' : IMAGE_EXTENSIONS.includes(ext);
}

/**
 * Parseaza iesirea `git diff --raw -z --no-renames`: `:oldmode newmode oldsha newsha STATUS\0path\0`.
 * Arunca la orice forma neasteptata.
 * @param {string} output
 * @returns {{ newMode: string, status: string, path: string }[]}
 */
export function parseRawDiff(output) {
  const parts = output.split('\0');
  if (parts.at(-1) === '') parts.pop();
  const records = [];
  for (let i = 0; i < parts.length; i += 2) {
    const meta = /^:(\d{6}) (\d{6}) ([0-9a-f]{4,64}) ([0-9a-f]{4,64}) ([A-Z])$/.exec(parts[i]);
    if (meta === null || i + 1 >= parts.length) throw new Error('iesire git diff neasteptata');
    records.push({ newMode: meta[2], status: meta[5], path: parts[i + 1] });
  }
  return records;
}

/**
 * Caile problematice dintr-un diff (aceeasi cale poate aparea o data per inregistrare).
 * @param {{ newMode: string, status: string, path: string }[]} records
 * @returns {string[]}
 */
export function violations(records) {
  const bad = [];
  for (const { newMode, status, path } of records) {
    // Stergere: doar calea conteaza (orice extensie, ca sa se poata sterge si .gitkeep).
    const ok = isAllowedPath(path) && (status === 'D' || (['A', 'M', 'T', 'C', 'R'].includes(status) && newMode === '100644' && isAllowedExtension(path)));
    if (!ok) bad.push(path);
  }
  return bad;
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ cwd?: string, git?: (args: string[], cwd?: string) => string }} [options]
 * @returns {{ code: number, lines: string[] }}
 */
export function runGuard(env, { cwd, git = defaultGit } = {}) {
  const author = env.GUARD_AUTHOR ?? '';
  const headRef = env.GUARD_HEAD_REF ?? '';
  const baseSha = env.GUARD_BASE_SHA ?? '';
  const headSha = env.GUARD_HEAD_SHA ?? '';
  const fail = (...lines) => ({ code: 1, lines });
  if (author === '' || headRef === '' || baseSha === '' || headSha === '') {
    return fail('::error::content-guard: lipsesc GUARD_AUTHOR, GUARD_HEAD_REF, GUARD_BASE_SHA sau GUARD_HEAD_SHA (fail-closed).');
  }
  if (!isRestricted(author, headRef)) {
    return { code: 0, lines: ['content-guard: autor mentenant pe branch obisnuit; nicio restrictie.'] };
  }
  if (!SHA_RE.test(baseSha) || !SHA_RE.test(headSha)) {
    return fail('::error::content-guard: GUARD_BASE_SHA / GUARD_HEAD_SHA nu sunt SHA-uri de 40 de caractere hex.');
  }
  let records;
  try {
    records = parseRawDiff(git(['diff', '--raw', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', `${baseSha}...${headSha}`], cwd));
  } catch {
    return fail('::error::content-guard: nu s-a putut calcula sau interpreta diff-ul (fail-closed).');
  }
  const bad = violations(records);
  if (bad.length > 0) {
    const listed = bad.slice(0, MAX_LISTED).map((p) => `  - ${JSON.stringify(p)}`);
    const more = bad.length > MAX_LISTED ? [`  ... si inca ${bad.length - MAX_LISTED}`] : [];
    return fail(
      'content-guard: PR-ul atinge fisiere in afara continutului permis (src/content/**/*.md, imagini in src/assets/uploads/):',
      ...listed,
      ...more,
      '::error::content-guard: PR-ul atinge fisiere in afara continutului permis.',
    );
  }
  return { code: 0, lines: [`content-guard: ok, ${records.length} fisiere verificate.`] };
}

/** @param {string[]} args @param {string} [cwd] */
function defaultGit(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, lines } = runGuard(process.env);
  for (const line of lines) console.log(line);
  process.exit(code);
}
