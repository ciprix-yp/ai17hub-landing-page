// Garda de deploy: verifica ARTEFACTUL din dist/, nu doar variabila de mediu.
// Build-ul incorporeaza PUBLIC_TURNSTILE_SITE_KEY in JS-ul din dist/_astro; un dist construit cu cheia de test
// (sau fara cheie) ar face formularul sa esueze in productie, chiar daca env-ul curent arata bine.
//
// Ordinea: build cu cheia reala -> pnpm check:deploy (cu aceeasi cheie in env) -> deploy.
//   secret run ai17hub-site -- pnpm build
//   secret run ai17hub-site -- pnpm check:deploy
// Opreste si artefactul cu campuri {{FIRMA_...}} necompletate (textele legale) sau construit cu override-uri de test
// (AI17_FIRM_TEST, FIRM_*): garda din firm() cade doar in CF_PAGES=1 pe main, iar la deploy manual CF_PAGES lipseste.
// Cere si dist/en/index.html (ALLOW_NO_EN=1, dat constient la rulare, accepta un build fara engleza) si
// functions/api/lead.js in directorul curent (ruleaza din radacina repo-ului).
// Nu afiseaza valori de chei. DIST_DIR (optional) schimba folderul verificat (folosit de teste).
// Opreste si artefactul cu urme ale editorului CMS (dist/admin, marcaje decap-cms, /api/cms, ai-text, cms/admin,
// fisier config.yml) si mediul in care etapa rezolvata (resolveStage: PUBLIC_SITE_STAGE sau CF_PAGES_BRANCH=cms-sandbox)
// nu e production: CMS-ul traieste doar pe stage `preview`. Functiile functions/api/cms/ NU se verifica aici (se
// gardeaza la runtime, pe originea cererii si pe credentialele OAuth).
// Fisierul `_headers` nu e scanat dupa marcajele CMS (nu are extensie din lista), deci regulile `/admin/*` si
// `/api/cms/*` din el nu dau fals pozitiv; `/admin` in `_headers` este acceptat doar acolo. Separat, o linie de antet
// `X-Robots-Tag` in `_headers` (marca sandbox-ului noindex) opreste artefactul; comentariile nu conteaza.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { emptyFirmFields, firmFileValues, FIRMA_SEDIU_EN } from '../src/lib/firm.js';
import { resolveStage, resolveDraftPages } from '../src/lib/site-stage.js';
import { ROUTES, ROUTE_KEYS, ROUTE_LANGS, isDynamicRoute } from '../src/i18n/routes.ts';
import { placeholderProblems } from '../src/lib/placeholders.js';

// Paginile `preview` (rute cu starea `preview`, build cu „drafts”) nu au voie in artefactul de productie: opreste si
// un mediu cu AI17_DRAFT_PAGES setat (orice valoare nevida), o ruta statica ne-`live` generata in dist/, marcajul
// `ai17-route-status` (meta-ul pe care il pun paginile `preview`) si marcajele „de completat” din HTML/JS.
const PLACEHOLDER = /\{\{[A-Z_]+\}\}/g;
const ROUTE_STATUS_MARKER = '<meta name="ai17-route-status"';

const TEST_SITE_KEY = '1x00000000000000000000AA';
const key = (process.env.PUBLIC_TURNSTILE_SITE_KEY ?? '').trim();
const distDir = process.env.DIST_DIR || 'dist';
const assetsDir = join(distDir, '_astro');

const fail = (message) => {
  console.error(`check:deploy: ${message}`);
  process.exit(1);
};

const testOverrides = Object.keys(process.env).filter((name) => name === 'AI17_FIRM_TEST' || name.startsWith('FIRM_'));
if (testOverrides.length > 0) {
  fail(`in mediu sunt setate override-uri de test pentru datele firmei (${testOverrides.join(', ')}); scoate-le si reconstruieste.`);
}
// Etapa: doar production merge in productie. `preview` (PUBLIC_SITE_STAGE=preview sau CF_PAGES_BRANCH=cms-sandbox in
// mediu) e zona de test cu editorul CMS; o valoare necunoscuta e tratata la fel (fail-closed). Nu afiseaza valori.
let stage;
try {
  stage = resolveStage(process.env);
} catch {
  fail('PUBLIC_SITE_STAGE are o valoare necunoscuta; un artefact de productie se construieste fara variabila sau cu production.');
}
if (stage !== 'production') {
  fail('etapa rezolvata din mediu nu e production (PUBLIC_SITE_STAGE=preview sau CF_PAGES_BRANCH pe branch-ul de sandbox CMS); un artefact de productie se construieste fara ele.');
}
// Paginile `preview` (drafts): variabila setata (orice valoare nevida) sau dedusa din mediu => artefactul poate avea pagini nepublicabile.
if ((process.env.AI17_DRAFT_PAGES ?? '') !== '') {
  fail('in mediu este setat AI17_DRAFT_PAGES; un artefact de productie se construieste fara ea.');
}
let draftPages;
try {
  draftPages = resolveDraftPages(process.env);
} catch {
  fail('AI17_DRAFT_PAGES are o valoare nepermisa; un artefact de productie se construieste fara ea.');
}
if (draftPages) {
  fail('mediul activeaza paginile `preview` (branch de preview sau etapa preview); un artefact de productie se construieste fara ele.');
}
if (key === '') fail('PUBLIC_TURNSTILE_SITE_KEY lipseste din mediu.');
if (key === TEST_SITE_KEY) fail('PUBLIC_TURNSTILE_SITE_KEY este cheia de test Cloudflare; foloseste cheia reala.');
if (!existsSync(assetsDir)) fail(`nu exista ${assetsDir}; ruleaza intai pnpm build.`);

// Editorul CMS nu are voie in productie: nici dist/admin, nici marcajele lui in fisierele publicate.
if (existsSync(join(distDir, 'admin'))) {
  fail(`exista ${join(distDir, 'admin')}: editorul CMS e doar pentru stage preview (etapa vine din PUBLIC_SITE_STAGE sau din CF_PAGES_BRANCH=cms-sandbox); reconstruieste fara PUBLIC_SITE_STAGE si nu pe branch-ul cms-sandbox.`);
}
// `ai-text` (widgetul) cu margini, ca sa nu prinda cuvinte care il contin (ex. "mai-text").
const CMS_MARKERS = [
  { name: 'decap-cms', re: /decap-cms/ },
  { name: '/api/cms', re: /\/api\/cms/ },
  { name: 'ai-text', re: /(?<![\w-])ai-text(?![\w-])/ },
  { name: 'cms/admin', re: /cms\/admin/ },
];
/** @param {string} dir @returns {string[]} toate fisierele, recursiv */
function allFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? allFiles(full) : [full];
  });
}
const cmsTraces = [];
for (const file of allFiles(distDir)) {
  if (/(^|[\\/])config\.ya?ml$/.test(file)) cmsTraces.push(`${file}: fisier ${basename(file)}`);
  if (!/\.(html|js|mjs|css|yml|yaml|json|txt|xml|svg|webmanifest)$/.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  const hit = CMS_MARKERS.filter(({ re }) => re.test(text)).map(({ name }) => name);
  if (hit.length > 0) cmsTraces.push(`${file}: ${hit.join(' ')}`);
}
if (cmsTraces.length > 0) {
  fail(`dist/ contine urme ale editorului CMS (doar pentru stage preview, care vine din PUBLIC_SITE_STAGE sau din CF_PAGES_BRANCH=cms-sandbox); reconstruieste fara PUBLIC_SITE_STAGE si nu pe branch-ul cms-sandbox:\n  ${cmsTraces.join('\n  ')}`);
}

// Sandbox-ul (etapa preview) se publica `noindex`: o LINIE de antet `X-Robots-Tag` in dist/_headers (nu un comentariu)
// nu are voie in productie, altfel ai17hub.ro ar iesi din index. robots.txt nu se verifica (sandbox-ul nu il schimba).
if (existsSync(join(distDir, '_headers')) && /^\s*x-robots-tag\s*:/im.test(readFileSync(join(distDir, '_headers'), 'utf8'))) {
  fail('dist/_headers contine o linie X-Robots-Tag: dist-ul e construit pentru sandbox (noindex); reconstruieste fara PUBLIC_SITE_STAGE si nu pe branch-ul cms-sandbox.');
}

// Nicio ruta statica ne-`live` (preview sau planned) nu are voie sa fi generat pagina in dist/. (Dupa verificarile CMS:
// un dist de sandbox, care are si paginile preview, pica mai intai pe urmele editorului.)
const strayRoutes = [];
for (const key of ROUTE_KEYS) {
  if (isDynamicRoute(key)) continue;
  for (const lang of ROUTE_LANGS) {
    const { path, status } = ROUTES[key][lang];
    if (status === 'live') continue;
    const page = join(distDir, ...path.split('/').filter(Boolean), 'index.html');
    if (existsSync(page)) strayRoutes.push(`${page} (${key}/${lang}, ${status})`);
  }
}
if (strayRoutes.length > 0) {
  fail(`dist/ contine pagini ale unor rute care nu sunt live (build cu paginile preview?); reconstruieste fara AI17_DRAFT_PAGES si nu pe un branch de preview:\n  ${strayRoutes.join('\n  ')}`);
}

// Functia /api/lead se publica din radacina repo-ului (wrangler pages deploy ia functions/ din directorul curent);
// un deploy din alt director ar publica site-ul fara formular.
if (!existsSync(join('functions', 'api', 'lead.js'))) {
  fail('nu exista functions/api/lead.js in directorul curent; ruleaza din radacina repo-ului (altfel Functions nu se publica).');
}
// Engleza se cere implicit. Se renunta la ea doar printr-un flag dat constient la rularea lui check:deploy
// (ALLOW_NO_EN=1), nu printr-un PUBLIC_EN_ENABLED=0 ramas din greseala in mediul de build.
const allowNoEn = process.env.ALLOW_NO_EN === '1';
if (!allowNoEn && !existsSync(join(distDir, 'en', 'index.html'))) {
  fail('lipseste en/index.html din dist/: engleza e inchisa (PUBLIC_EN_ENABLED=0?) sau build-ul e incomplet. Daca inchiderea e intentionata, ruleaza cu ALLOW_NO_EN=1.');
}

const files = readdirSync(assetsDir).filter((name) => name.endsWith('.js'));
if (files.length === 0) fail(`nu exista fisiere .js in ${assetsDir}.`);

let hasTestKey = false;
let hasRealKey = false;
for (const name of files) {
  const text = readFileSync(join(assetsDir, name), 'utf8');
  if (text.includes(TEST_SITE_KEY)) hasTestKey = true;
  if (text.includes(key)) hasRealKey = true;
}

if (hasTestKey) fail('dist/ contine cheia de test Cloudflare: reconstruieste cu cheia reala (pnpm build).');
if (!hasRealKey) fail('dist/ nu contine cheia din PUBLIC_TURNSTILE_SITE_KEY: dist-ul e vechi sau construit cu alta cheie; reconstruieste (pnpm build).');
// Toate fisierele .html si .js din dist/ (nu doar cateva pagini): numeste fisierul si campul, nu alte valori.
/** @param {string} dir @returns {string[]} */
function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return /\.(html|js)$/.test(entry.name) ? [full] : [];
  });
}
const unfilled = [];
const markedPreview = [];
const todoTexts = [];
for (const file of listFiles(distDir)) {
  const text = readFileSync(file, 'utf8');
  const found = new Set(text.match(PLACEHOLDER) ?? []);
  if (found.size > 0) unfilled.push(`${file}: ${[...found].join(' ')}`);
  if (text.includes(ROUTE_STATUS_MARKER)) markedPreview.push(file);
  const todo = placeholderProblems(text);
  if (todo.length > 0) todoTexts.push(`${file}: ${todo.join(' ')}`);
}
if (markedPreview.length > 0) {
  fail(`dist/ contine marcajul ai17-route-status (pagina preview scapata in artefact); reconstruieste fara AI17_DRAFT_PAGES:\n  ${markedPreview.join('\n  ')}`);
}
if (todoTexts.length > 0) {
  fail(`dist/ contine texte de completat; completeaza-le in continut si reconstruieste:\n  ${todoTexts.join('\n  ')}`);
}
if (unfilled.length > 0) {
  fail(`dist/ contine campuri necompletate ale firmei; completeaza-le (src/lib/firm.js) si reconstruieste:\n  ${unfilled.join('\n  ')}`);
}
// Campurile din src/lib/firm.js (valorile din fisier, fara override din mediu) trebuie sa fie completate: un dist
// construit cu override-uri, urmat de check:deploy din alt shell, ar trece altfel de verificarea de mai sus.
const emptyFields = emptyFirmFields();
if (emptyFields.length > 0) {
  fail(`campuri goale in src/lib/firm.js: ${emptyFields.join(', ')}; completeaza-le si reconstruieste.`);
}
// Valorile din src/lib/firm.js trebuie sa apara efectiv in dist (RO si EN: subsol si politica de confidentialitate):
// un dist construit cu override-uri de test (AI17_FIRM_TEST/FIRM_* intr-un alt shell) are alte valori si nu trece.
// Textul din HTML e escapat de Astro (& < > " '), deci se accepta forma bruta sau cea escapata. Nu afiseaza valori.
// Nu e sanitizare de input: doar forma pe care o produce Astro, ca să căutăm valoarea din fișier în HTML-ul generat.
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {string} text */
const escapeHtml = (text) => text.replace(/[&<>"']/g, (ch) => ENTITIES[ch]);
const FOOTER_FIELDS = ['FIRMA_DENUMIRE', 'FIRMA_SEDIU', 'FIRMA_RC', 'FIRMA_CUI', 'FIRMA_CAPITAL'];
const PAGES_CHECKED = [
  { page: 'index.html', fields: FOOTER_FIELDS },
  { page: 'legal/confidentialitate/index.html', fields: [...FOOTER_FIELDS, 'ZOHO_ENTITATE'] },
];
if (!allowNoEn || existsSync(join(distDir, 'en'))) {
  PAGES_CHECKED.push(
    { page: 'en/index.html', fields: FOOTER_FIELDS },
    { page: 'en/legal/privacy/index.html', fields: [...FOOTER_FIELDS, 'ZOHO_ENTITATE'] },
  );
}
const fileValues = firmFileValues();
const missingValues = [];
for (const { page, fields } of PAGES_CHECKED) {
  const pagePath = join(distDir, page);
  if (!existsSync(pagePath)) {
    missingValues.push(`${page}: lipseste din dist`);
    continue;
  }
  const html = readFileSync(pagePath, 'utf8');
  // Paginile EN afisează sediul în forma EN (FIRMA_SEDIU_EN), nu pe cea RO.
  const expected = (name) => (name === 'FIRMA_SEDIU' && page.startsWith('en/') ? FIRMA_SEDIU_EN : fileValues[name]);
  const absent = fields.filter((name) => !html.includes(expected(name)) && !html.includes(escapeHtml(expected(name))));
  if (absent.length > 0) missingValues.push(`${page}: ${absent.join(' ')}`);
}
if (missingValues.length > 0) {
  fail(`dist/ nu contine valorile din src/lib/firm.js (build cu override-uri de test sau cu alte valori?); reconstruieste fara FIRM_*:\n  ${missingValues.join('\n  ')}`);
}
console.log('check:deploy: ok');
