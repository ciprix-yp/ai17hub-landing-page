// Garda "doar continut": un PR al unui non-mentenant (sau de pe un branch `cms/*` ori `cms-sandbox`) poate atinge
// DOAR continutul (src/content/**/*.md si imaginile din src/assets/uploads/, fiecare imagine noua sau modificata
// de cel mult 5 MB). Orice altceva => esec. Inlocuieste CODEOWNERS (autorul unic nu se poate auto-aproba).
// Ruleaza din .github/workflows/content-guard.yml, cu `node` simplu.
//
// `cms-sandbox` (nume exact, case-insensitive; `cms-sandbox-x` NU) e restrictionat chiar si pentru mentenant: PR-ul
// de sincronizare cms-sandbox -> main trebuie sa contina doar continut. Un PR din fork cu head `cms-sandbox` are in
// `head.ref` doar numele branch-ului din fork (nu al repo-ului de baza): cade oricum pe regula de non-mentenant si
// e restrictionat, deci nu exista o cale de ocolire prin nume.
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
const BLOB_SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
/** Limita pe imagine (octeti): exact la limita e permis, +1 octet e refuz. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const SANDBOX_BRANCH = 'cms-sandbox';

/** @param {string} login */
export const isMaintainer = (login) => MAINTAINERS.includes(String(login).toLowerCase());

/**
 * Restrictionat = autorul nu e mentenant SAU branch-ul incepe cu `cms/` SAU e exact `cms-sandbox`
 * (toate case-insensitive).
 * @param {string} author @param {string} headRef
 */
export const isRestricted = (author, headRef) => {
  const ref = String(headRef).toLowerCase();
  return !isMaintainer(author) || ref.startsWith('cms/') || ref === SANDBOX_BRANCH;
};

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
 * @returns {{ newMode: string, newSha: string, status: string, path: string }[]}
 */
export function parseRawDiff(output) {
  const parts = output.split('\0');
  if (parts.at(-1) === '') parts.pop();
  const records = [];
  for (let i = 0; i < parts.length; i += 2) {
    const meta = /^:(\d{6}) (\d{6}) ([0-9a-f]{4,64}) ([0-9a-f]{4,64}) ([A-Z])$/.exec(parts[i]);
    if (meta === null || i + 1 >= parts.length) throw new Error('iesire git diff neasteptata');
    records.push({ newMode: meta[2], newSha: meta[4], status: meta[5], path: parts[i + 1] });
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
 * Imaginile (nu .md) noi sau modificate, deja validate de `violations`; cele sterse nu se masoara.
 * Redenumirea apare ca D + A (`--no-renames`), deci imaginea noua se masoara ca once alta adaugare.
 * @param {{ newMode: string, newSha: string, status: string, path: string }[]} records
 */
export function imagesToMeasure(records) {
  return records.filter(({ status, path }) => status !== 'D' && path.startsWith(UPLOADS_PREFIX));
}

/**
 * Imaginile peste limita; `null` daca marimea unei imagini nu se poate determina (fail-closed).
 * @param {{ newSha: string, path: string }[]} images
 * @param {(args: string[], cwd?: string) => string} git @param {string | undefined} cwd
 * @returns {string[] | null}
 */
function oversizedImages(images, git, cwd) {
  const big = [];
  for (const { newSha, path } of images) {
    if (!BLOB_SHA_RE.test(newSha)) return null;
    let size;
    try {
      const out = git(['cat-file', '-s', newSha], cwd).trim();
      if (!/^\d{1,15}$/.test(out)) return null;
      size = Number(out);
    } catch {
      return null;
    }
    if (size > MAX_IMAGE_BYTES) big.push(path);
  }
  return big;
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
    return { code: 0, lines: ['content-guard: autor mentenant pe branch obisnuit (nici cms/*, nici cms-sandbox); nicio restrictie.'] };
  }
  if (!SHA_RE.test(baseSha) || !SHA_RE.test(headSha)) {
    return fail('::error::content-guard: GUARD_BASE_SHA / GUARD_HEAD_SHA nu sunt SHA-uri de 40 de caractere hex.');
  }
  let records;
  try {
    records = parseRawDiff(git(['diff', '--raw', '-z', '--no-renames', '--no-abbrev', '--no-ext-diff', '--no-textconv', `${baseSha}...${headSha}`], cwd));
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
  const big = oversizedImages(imagesToMeasure(records), git, cwd);
  if (big === null) {
    return fail('::error::content-guard: nu s-a putut determina marimea unei imagini (fail-closed).');
  }
  if (big.length > 0) {
    const listed = big.slice(0, MAX_LISTED).map((p) => `  - ${JSON.stringify(p)}`);
    const more = big.length > MAX_LISTED ? [`  ... si inca ${big.length - MAX_LISTED}`] : [];
    return fail(
      `content-guard: imagini mai mari de ${MAX_IMAGE_BYTES} octeti (5 MB):`,
      ...listed,
      ...more,
      '::error::content-guard: PR-ul adauga o imagine mai mare de 5 MB.',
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
