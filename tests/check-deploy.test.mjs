import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/check-deploy.mjs', import.meta.url));
const TEST_KEY = '1x00000000000000000000AA';
const REAL_KEY = '0x4AAAAAAAfake-site-key-for-tests';

// Fiecare rulare primeste un sandbox: scripts/check-deploy.mjs (copie) + src/lib/firm.js (fixture) + dist/.
// Scriptul isi importa firm.js relativ la propria locatie, deci fixture-ul decide ce campuri sunt completate.
// Valori cu caractere care se escapeaza in HTML (&, ghilimele, apostrof, <>) si cu diacritice.
const VALUES = {
  FIRMA_DENUMIRE: 'Ana "Șoșea" & Fiul O\'Neil <SRL>',
  FIRMA_SEDIU: 'Str. Țării nr. 1, Constanța',
  FIRMA_RC: 'J13/123/2020',
  FIRMA_CUI: 'RO1234567',
  FIRMA_CAPITAL: '200 lei',
  ZOHO_ENTITATE: 'Zoho Test Ltd.',
};
// Aceleasi valori, in forma in care le scrie Astro in HTML.
const ESCAPED = { ...VALUES, FIRMA_DENUMIRE: 'Ana &quot;Șoșea&quot; &amp; Fiul O&#39;Neil &lt;SRL&gt;' };
// Fixture-ul firm.js e cod CONSTANT (fără interpolare de date în cod); datele stau într-un JSON alăturat, citit la import.
const FIRM_MODULE = `import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(new URL('./firm-fixture.json', import.meta.url), 'utf8'));
export const emptyFirmFields = () => data.empty;
export const firmFileValues = () => data.values;
export const FIRMA_SEDIU_EN = data.sediuEn;
`;
const SEDIU_EN = 'Str. Țării nr. 1, Constanța, Constanța County, Romania';
const firmSource = (empty, values = VALUES) => ({ empty, values, sediuEn: SEDIU_EN });
const FIRM_FILLED = firmSource([]);
const FIRM_EMPTY = firmSource(['FIRMA_DENUMIRE', 'FIRMA_CUI']);
const FOOTER = ['FIRMA_DENUMIRE', 'FIRMA_SEDIU', 'FIRMA_RC', 'FIRMA_CUI', 'FIRMA_CAPITAL'];
/** Cele 4 pagini pe care scriptul le verifica, cu valorile (escapate ca in Astro) in subsol/politica. */
function goodPages(escaped = ESCAPED) {
  const row = FOOTER.map((f) => escaped[f]).join(' · ');
  const policy = `${row} ${escaped.ZOHO_ENTITATE}`;
  // Paginile EN au sediul in forma EN, nu pe cea RO.
  const rowEn = FOOTER.map((f) => (f === 'FIRMA_SEDIU' ? SEDIU_EN : escaped[f])).join(' · ');
  const policyEn = `${rowEn} ${escaped.ZOHO_ENTITATE}`;
  return {
    'index.html': `<footer>${row}</footer>`,
    'legal/confidentialitate/index.html': `<main>${policy}</main>`,
    'en/index.html': `<footer>${rowEn}</footer>`,
    'en/legal/privacy/index.html': `<main>${policyEn}</main>`,
  };
}
const SCRIPT_SRC = readFileSync(SCRIPT, 'utf8');
const STAGE_SRC = readFileSync(fileURLToPath(new URL('../src/lib/site-stage.js', import.meta.url)), 'utf8');

const ROUTES_SRC = readFileSync(fileURLToPath(new URL('../src/i18n/routes.ts', import.meta.url)), 'utf8');
const PLACEHOLDERS_SRC = readFileSync(fileURLToPath(new URL('../src/lib/placeholders.js', import.meta.url)), 'utf8');

function sandbox(root, script, firmSource) {
  mkdirSync(join(root, 'scripts'), { recursive: true });
  mkdirSync(join(root, 'src', 'lib'), { recursive: true });
  mkdirSync(join(root, 'src', 'i18n'), { recursive: true });
  // Harta de rute si lista de marcaje „de completat” reale: garda le importa relativ la propria locatie.
  writeFileSync(join(root, 'src', 'i18n', 'routes.ts'), ROUTES_SRC);
  writeFileSync(join(root, 'src', 'lib', 'placeholders.js'), PLACEHOLDERS_SRC);
  writeFileSync(join(root, 'scripts', 'check-deploy.mjs'), script);
  writeFileSync(join(root, 'src', 'lib', 'firm.js'), FIRM_MODULE);
  writeFileSync(join(root, 'src', 'lib', 'firm-fixture.json'), JSON.stringify(firmSource));
  // site-stage.js e modulul real (fara dependente): check:deploy trebuie sa foloseasca aceeasi logica de etapa.
  writeFileSync(join(root, 'src', 'lib', 'site-stage.js'), STAGE_SRC);
  return join(root, 'scripts', 'check-deploy.mjs');
}

function run(files, env, extra = {}, { firmSource = FIRM_FILLED, script = SCRIPT_SRC, pages = goodPages(), lead = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'check-deploy-'));
  const dir = join(root, 'dist');
  try {
    const scriptPath = sandbox(root, script, firmSource);
    mkdirSync(dir);
    // Radacina sandbox-ului joaca rolul radacinii repo-ului (cwd): functions/api/lead.js trebuie sa existe acolo.
    if (lead) {
      mkdirSync(join(root, 'functions', 'api'), { recursive: true });
      writeFileSync(join(root, 'functions', 'api', 'lead.js'), '// fixture\n');
    }
    if (files) {
      mkdirSync(join(dir, '_astro'));
      for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, '_astro', name), content);
    }
    for (const [name, content] of Object.entries({ ...pages, ...extra })) {
      mkdirSync(join(dir, name, '..'), { recursive: true });
      writeFileSync(join(dir, name), content);
    }
    const result = spawnSync(process.execPath, [scriptPath], {
      cwd: root,
      env: { PATH: process.env.PATH, DIST_DIR: dir, ...env },
      encoding: 'utf8',
    });
    return { code: result.status, out: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('dist cu cheia reala din env: ok', () => {
  const r = run({ 'a.js': `const k="${REAL_KEY}";` }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY });
  assert.equal(r.code, 0);
  assert.match(r.out, /ok/);
});

test('lipsa cheii in env => esec', () => {
  assert.equal(run({ 'a.js': 'x' }, {}).code, 1);
});

test('cheia de test in env => esec', () => {
  assert.equal(run({ 'a.js': TEST_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: TEST_KEY }).code, 1);
});

test('env corect dar dist construit cu cheia de test => esec', () => {
  const r = run({ 'a.js': `x="${TEST_KEY}"`, 'b.js': `y="${REAL_KEY}"` }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY });
  assert.equal(r.code, 1);
  assert.match(r.out, /cheia de test/);
});

test('env corect dar cheia nu apare in dist => esec', () => {
  const r = run({ 'a.js': 'nimic' }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY });
  assert.equal(r.code, 1);
});

test('fara dist/_astro => esec', () => {
  assert.equal(run(null, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }).code, 1);
});

test('nu afiseaza valori de chei', () => {
  for (const [files, env] of [
    [{ 'a.js': TEST_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }],
    [{ 'a.js': 'x' }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }],
    [{ 'a.js': 'x' }, { PUBLIC_TURNSTILE_SITE_KEY: TEST_KEY }],
  ]) {
    const r = run(files, env);
    assert.ok(!r.out.includes(REAL_KEY) && !r.out.includes(TEST_KEY));
  }
});

test('pagina cu {{FIRMA_CUI}} => esec, numeste fisierul si campul', () => {
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, { 'legal/termeni/index.html': '<p>CUI {{FIRMA_CUI}}</p>' });
  assert.equal(r.code, 1);
  assert.match(r.out, /termeni/);
  assert.match(r.out, /\{\{FIRMA_CUI\}\}/);
});

test('{{...}} intr-un .js din dist => esec', () => {
  const r = run({ 'a.js': `${REAL_KEY} "{{FIRMA_SEDIU}}"` }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY });
  assert.equal(r.code, 1);
  assert.match(r.out, /FIRMA_SEDIU/);
});

test('dist curat (html + js fara {{...}}) => ok', () => {
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, { 'legal/cookies/index.html': '{ nu e camp }', 'legal/termeni/index.html': '<p>CUI RO123</p>' });
  assert.equal(r.code, 0);
});

test('AI17_FIRM_TEST sau FIRM_* in mediu => esec', () => {
  for (const env of [{ AI17_FIRM_TEST: '1' }, { FIRM_FIRMA_DENUMIRE: 'x' }]) {
    const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY, ...env });
    assert.equal(r.code, 1, JSON.stringify(Object.keys(env)));
    assert.match(r.out, /override-uri de test/);
    assert.ok(!r.out.includes('x\n'));
  }
});

test('mutatie: fara scanarea {{...}} testele de mai sus pica', () => {
  const mutant = SCRIPT_SRC.replace('unfilled.length > 0', 'false');
  assert.notEqual(mutant, SCRIPT_SRC);
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, { 'legal/termeni/index.html': '{{FIRMA_CUI}}' }, { script: mutant });
  assert.equal(r.code, 0, 'mutantul (fara scanare) trece => testele reale detecteaza lipsa scanarii');
});

test('firm.js cu campuri goale => esec, numeste campurile goale', () => {
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, {}, { firmSource: FIRM_EMPTY });
  assert.equal(r.code, 1);
  assert.match(r.out, /firm\.js/);
  assert.match(r.out, /FIRMA_DENUMIRE, FIRMA_CUI/);
});

test('firm.js completat => ok', () => {
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, {}, { firmSource: FIRM_FILLED });
  assert.equal(r.code, 0);
});

test('mutatie: fara verificarea firm.js, fixture-ul gol trece (testul real o detecteaza)', () => {
  const mutant = SCRIPT_SRC.replace('emptyFields.length > 0', 'false');
  assert.notEqual(mutant, SCRIPT_SRC);
  const r = run({ 'a.js': REAL_KEY }, { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY }, {}, { firmSource: FIRM_EMPTY, script: mutant });
  assert.equal(r.code, 0);
});

const PAGES_OK = { PUBLIC_TURNSTILE_SITE_KEY: REAL_KEY };

test('valorile din firm.js apar in dist, cu escaping HTML: ok si cu forma bruta (fara caractere speciale)', () => {
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, {}).code, 0);
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, {}, { pages: goodPages(VALUES) }).code, 0, 'forma bruta e acceptata');
});

test('dist construit cu alte valori decat cele din firm.js => esec, numeste pagina si campul, fara valori', () => {
  const other = { ...ESCAPED, FIRMA_CUI: 'RO9999999', FIRMA_CAPITAL: '1 leu' };
  const r = run({ 'a.js': REAL_KEY }, PAGES_OK, {}, { pages: goodPages(other) });
  assert.equal(r.code, 1);
  assert.match(r.out, /index\.html: FIRMA_CUI FIRMA_CAPITAL/);
  assert.match(r.out, /en\/legal\/privacy\/index\.html: FIRMA_CUI FIRMA_CAPITAL/);
  for (const v of ['RO9999999', 'RO1234567', '1 leu']) assert.ok(!r.out.includes(v), 'fara valori in mesaj');
});

test('valoarea din subsol lipseste doar pe EN sau doar din politica => esec pe pagina respectiva', () => {
  const good = goodPages();
  const noEnFooter = run({ 'a.js': REAL_KEY }, PAGES_OK, { 'en/index.html': '<footer>nimic</footer>' });
  assert.equal(noEnFooter.code, 1);
  assert.match(noEnFooter.out, /en\/index\.html: FIRMA_DENUMIRE/);
  const noZoho = run({ 'a.js': REAL_KEY }, PAGES_OK, { 'legal/confidentialitate/index.html': good['legal/confidentialitate/index.html'].replace(ESCAPED.ZOHO_ENTITATE, 'x') });
  assert.equal(noZoho.code, 1);
  assert.match(noZoho.out, /legal\/confidentialitate\/index\.html: ZOHO_ENTITATE/);
});

test('pagina EN cu sediul in forma RO (fara "Constanta County, Romania") => esec pe FIRMA_SEDIU', () => {
  const good = goodPages();
  const en = run({ 'a.js': REAL_KEY }, PAGES_OK, { 'en/index.html': good['en/index.html'].replace(SEDIU_EN, VALUES.FIRMA_SEDIU) });
  assert.equal(en.code, 1);
  assert.match(en.out, /en\/index\.html: FIRMA_SEDIU/);
});

test('pagina cu o singura valoare partiala (FIRMA_DENUMIRE trunchiata) => esec; fara pagini => esec', () => {
  const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { 'index.html': '<footer>Ana "Șoșea" & Fiul</footer>' });
  assert.equal(r.code, 1);
  assert.match(r.out, /index\.html: FIRMA_DENUMIRE/);
  const missing = run({ 'a.js': REAL_KEY }, { ...PAGES_OK, ALLOW_NO_EN: '1' }, {}, { pages: {} });
  assert.equal(missing.code, 1);
  assert.match(missing.out, /index\.html: lipseste din dist/);
});

test('fara dist/en/index.html => esec, chiar si cu PUBLIC_EN_ENABLED=0 in mediu; doar ALLOW_NO_EN=1 il accepta', () => {
  const { 'en/index.html': _a, 'en/legal/privacy/index.html': _b, ...roOnly } = goodPages();
  const noFlag = run({ 'a.js': REAL_KEY }, PAGES_OK, {}, { pages: roOnly });
  assert.equal(noFlag.code, 1);
  assert.match(noFlag.out, /en\/index\.html/);
  const strayEnv = run({ 'a.js': REAL_KEY }, { ...PAGES_OK, PUBLIC_EN_ENABLED: '0' }, {}, { pages: roOnly });
  assert.equal(strayEnv.code, 1, 'PUBLIC_EN_ENABLED=0 nu e un flag de check:deploy');
  for (const value of ['0', 'true', 'yes', '']) {
    assert.equal(run({ 'a.js': REAL_KEY }, { ...PAGES_OK, ALLOW_NO_EN: value }, {}, { pages: roOnly }).code, 1, `ALLOW_NO_EN=${value}`);
  }
  assert.equal(run({ 'a.js': REAL_KEY }, { ...PAGES_OK, ALLOW_NO_EN: '1' }, {}, { pages: roOnly }).code, 0);
});

test('ALLOW_NO_EN=1 nu scuteste paginile EN care exista totusi in dist cu valori gresite', () => {
  const other = goodPages({ ...ESCAPED, FIRMA_CUI: 'altceva' });
  const r = run({ 'a.js': REAL_KEY }, { ...PAGES_OK, ALLOW_NO_EN: '1' }, {}, { pages: other });
  assert.equal(r.code, 1);
});

test('fara functions/api/lead.js in directorul curent => esec', () => {
  const r = run({ 'a.js': REAL_KEY }, PAGES_OK, {}, { lead: false });
  assert.equal(r.code, 1);
  assert.match(r.out, /functions\/api\/lead\.js/);
});

test('mutatie: fara cerinta EN, un dist fara engleza trece', () => {
  const mutant = SCRIPT_SRC.replace("!allowNoEn && !existsSync(join(distDir, 'en', 'index.html'))", 'false');
  assert.notEqual(mutant, SCRIPT_SRC);
  const { 'en/index.html': _a, 'en/legal/privacy/index.html': _b, ...roOnly } = goodPages();
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, {}, { script: mutant, pages: roOnly }).code, 1, 'mutantul mai pica pe verificarea paginilor EN');
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, {}, { script: mutant.replace('!allowNoEn || ', ''), pages: roOnly }).code, 0, 'fara ambele verificari trece');
});

test('mutatie: fara verificarea lead.js, un deploy din alt director trece', () => {
  const mutant = SCRIPT_SRC.replace("!existsSync(join('functions', 'api', 'lead.js'))", 'false');
  assert.notEqual(mutant, SCRIPT_SRC);
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, {}, { script: mutant, lead: false }).code, 0);
});

test('mutatie: fara verificarea valorilor, un dist cu alte valori trece (testele de mai sus o detecteaza)', () => {
  const mutant = SCRIPT_SRC.replace('missingValues.length > 0', 'false');
  assert.notEqual(mutant, SCRIPT_SRC);
  const r = run({ 'a.js': REAL_KEY }, PAGES_OK, {}, { script: mutant, pages: goodPages({ ...ESCAPED, FIRMA_CUI: 'altceva' }) });
  assert.equal(r.code, 0);
});

test('firm.js real: emptyFirmFields numeste exact campurile care raman goale in build fara override', async () => {
  const { emptyFirmFields, FIRM_FIELDS, firm } = await import('../src/lib/firm.js');
  const KEYS = ['CF_PAGES', 'CF_PAGES_BRANCH', 'AI17_FIRM_TEST', ...FIRM_FIELDS.map((f) => `FIRM_${f}`)];
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  try {
    for (const k of KEYS) delete process.env[k];
    // Adevarul din fisier, obtinut pe alta cale: un camp gol apare in firm() ca {{NUME}}.
    const expected = FIRM_FIELDS.filter((f) => firm(f) === `{{${f}}}`);
    assert.deepEqual(emptyFirmFields(), expected);
    // Ignora suprascrierile din mediu, chiar si cu toate campurile completate prin override.
    process.env.AI17_FIRM_TEST = '1';
    for (const f of FIRM_FIELDS) process.env[`FIRM_${f}`] = `v-${f}`;
    assert.deepEqual(emptyFirmFields(), expected);
  } finally {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

test('emptyFirmFields pe valori sintetice (independent de continutul real): gol, spatii, lipsa => gol; completat => nu', async () => {
  const { emptyFirmFields, FIRM_FIELDS } = await import('../src/lib/firm.js');
  const all = Object.fromEntries(FIRM_FIELDS.map((f) => [f, 'x']));
  assert.deepEqual(emptyFirmFields(all), []);
  assert.deepEqual(emptyFirmFields({ ...all, FIRMA_CUI: '' }), ['FIRMA_CUI']);
  assert.deepEqual(emptyFirmFields({ ...all, FIRMA_RC: '   \t', ZOHO_ENTITATE: '' }), ['FIRMA_RC', 'ZOHO_ENTITATE']);
  const { FIRMA_SEDIU: _omitted, ...withoutOne } = all;
  assert.deepEqual(emptyFirmFields(withoutOne), ['FIRMA_SEDIU']);
  assert.deepEqual(emptyFirmFields({}), [...FIRM_FIELDS]);
  // Suprascrierile din mediu nu intra in calcul.
  process.env.AI17_FIRM_TEST = '1';
  for (const f of FIRM_FIELDS) process.env[`FIRM_${f}`] = 'v';
  try {
    assert.deepEqual(emptyFirmFields({}), [...FIRM_FIELDS]);
  } finally {
    delete process.env.AI17_FIRM_TEST;
    for (const f of FIRM_FIELDS) delete process.env[`FIRM_${f}`];
  }
});

// Editorul CMS (stage preview) nu are voie in artefactul de productie.
test('PUBLIC_SITE_STAGE=preview (sau valoare necunoscuta) in mediu => esec; production/gol => ok', () => {
  for (const stage of ['preview', 'weird']) {
    const r = run({ 'a.js': REAL_KEY }, { ...PAGES_OK, PUBLIC_SITE_STAGE: stage });
    assert.equal(r.code, 1, stage);
    assert.match(r.out, /PUBLIC_SITE_STAGE/);
    assert.ok(!r.out.includes('weird'), 'nu afiseaza valoarea');
  }
  for (const stage of ['production', '']) {
    assert.equal(run({ 'a.js': REAL_KEY }, { ...PAGES_OK, PUBLIC_SITE_STAGE: stage }).code, 0, `stage=${JSON.stringify(stage)}`);
  }
});

test('matrice etapa: PUBLIC_SITE_STAGE x CF_PAGES_BRANCH; trece doar daca etapa rezolvata e production', () => {
  const stages = ['production', 'preview', '', undefined, 'weird'];
  const branches = ['cms-sandbox', 'main', 'feat/x', undefined, 'cms-sandbox-2', 'CMS-SANDBOX'];
  for (const stage of stages) {
    for (const branch of branches) {
      const env = { ...PAGES_OK };
      if (stage !== undefined) env.PUBLIC_SITE_STAGE = stage;
      if (branch !== undefined) env.CF_PAGES_BRANCH = branch;
      const production = stage === 'production' || ((stage === '' || stage === undefined) && branch !== 'cms-sandbox');
      const r = run({ 'a.js': REAL_KEY }, env);
      const label = `${JSON.stringify(stage)} x ${JSON.stringify(branch)}`;
      assert.equal(r.code, production ? 0 : 1, label);
      if (!production) assert.match(r.out, /etapa|PUBLIC_SITE_STAGE/, label);
      assert.ok(!r.out.includes('weird') && !r.out.includes(REAL_KEY), label);
    }
  }
});

test('CF_PAGES_BRANCH=cms-sandbox in mediu (fara PUBLIC_SITE_STAGE) => esec cu mesaj clar', () => {
  const r = run({ 'a.js': REAL_KEY }, { ...PAGES_OK, CF_PAGES_BRANCH: 'cms-sandbox' });
  assert.equal(r.code, 1);
  assert.match(r.out, /etapa rezolvata/);
});

test('dist/admin prezent (orice fisier) => esec, numeste calea', () => {
  const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { 'admin/index.html': '<p>x</p>' });
  assert.equal(r.code, 1);
  assert.match(r.out, /admin/);
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, { 'admin/x.bin': 'x' }).code, 1);
});

test('marcaj CMS in js/html/json/txt/yml din dist => esec, numeste fisierul', () => {
  for (const marker of ['decap-cms', '/api/cms', 'ai-text', 'cms/admin']) {
    const inJs = run({ 'a.js': REAL_KEY, 'cms.js': `var w="${marker}";` }, PAGES_OK);
    assert.equal(inJs.code, 1, `js: ${marker}`);
    assert.match(inJs.out, /cms\.js/);
    assert.ok(inJs.out.includes(marker), `numeste marcajul ${marker}`);
    for (const file of ['p/index.html', 'm.json', 'n.txt', 'c.yml']) {
      const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { [file]: `x ${marker} y` });
      assert.equal(r.code, 1, `${file}: ${marker}`);
      assert.ok(r.out.includes(file), `numeste ${file}`);
    }
  }
});

test('marcaj CMS si in mjs/css/yaml/xml/svg/webmanifest => esec, numeste fisierul', () => {
  for (const file of ['m.mjs', 's.css', 'c.yaml', 'sitemap.xml', 'i.svg', 'site.webmanifest']) {
    const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { [file]: 'x decap-cms y' });
    assert.equal(r.code, 1, file);
    assert.ok(r.out.includes(file), `numeste ${file}`);
  }
});

test('fisier config.yaml (nu doar config.yml) oriunde in dist => esec', () => {
  const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { 'x/config.yaml': '' });
  assert.equal(r.code, 1);
  assert.match(r.out, /x[\\/]config\.yaml/);
  assert.ok(r.out.includes('fisier config.yaml'), 'mesajul numeste numele real al fisierului');
  assert.ok(!r.out.includes('config.yml'), 'nu pretinde config.yml');
});

test('mutatie: fara config\\.ya?ml si fara extensiile noi, un dist cu ele trece', () => {
  const mutant = SCRIPT_SRC.replace('config\\.ya?ml$', 'config\\.yml$').replace('|mjs|css|yml|yaml|json|txt|xml|svg|webmanifest', '|js|yml|json|txt');
  assert.notEqual(mutant, SCRIPT_SRC);
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, { 'x/config.yaml': '', 'm.mjs': 'decap-cms' }, { script: mutant }).code, 0);
});

test('fisier config.yml oriunde in dist => esec (chiar si gol)', () => {
  const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { 'x/config.yml': '' });
  assert.equal(r.code, 1);
  assert.match(r.out, /x[\\/]config\.yml/);
});

test('fara fals pozitiv: cuvinte apropiate de marcaje nu opresc deploy-ul', () => {
  const r = run(
    { 'a.js': `${REAL_KEY} mai-text; ai-texts; ai-text-x; decap cms; api/cms` },
    PAGES_OK,
    { 'p/index.html': '<p class="mai-text">cms admin, /api/lead</p>', 'e/config.yaml.txt': 'x' },
  );
  assert.equal(r.code, 0, r.out);
});

test('mutatie: fara verificarea dist/admin si a marcajelor, un dist cu CMS trece', () => {
  const mutant = SCRIPT_SRC.replace("existsSync(join(distDir, 'admin'))", 'false').replace('cmsTraces.length > 0', 'false');
  assert.notEqual(mutant, SCRIPT_SRC);
  const r = run({ 'a.js': `${REAL_KEY} decap-cms` }, PAGES_OK, { 'admin/index.html': 'x' }, { script: mutant });
  assert.equal(r.code, 0);
});

// Sandbox-ul (noindex) nu are voie in productie: conteaza doar o LINIE de antet X-Robots-Tag din _headers.
test('dist cu X-Robots-Tag in _headers (bloc /*) => esec; _headers obisnuit => ok', () => {
  const files = { 'a.js': REAL_KEY };
  const bad = run(files, PAGES_OK, { _headers: '/*\n  X-Frame-Options: DENY\n\n/*\n  X-Robots-Tag: noindex, nofollow\n' });
  assert.equal(bad.code, 1);
  assert.match(bad.out, /X-Robots-Tag/);
  assert.equal(run(files, PAGES_OK, { _headers: '/*\n  X-Frame-Options: DENY\n' }).code, 0);
});

test('noindex: X-Robots-Tag cu litere mici/mari, fara newline final sau cu CRLF in _headers => esec', () => {
  const files = { 'a.js': REAL_KEY };
  for (const body of ['/*\n  X-Frame-Options: DENY\n\n/*\n  x-robots-tag: noindex', '/*\n  X-ROBOTS-TAG: none\n', '/*\r\n  X-Robots-Tag : noindex\r\n']) {
    assert.equal(run(files, PAGES_OK, { _headers: body }).code, 1, JSON.stringify(body));
  }
});

test('noindex: un comentariu care pomeneste X-Robots-Tag nu e fals pozitiv', () => {
  const files = { 'a.js': REAL_KEY };
  // comentariu cu doua puncte: fara ancora `^` regexul ar potrivi `X-Robots-Tag:` din interiorul liniei
  assert.equal(run(files, PAGES_OK, { _headers: '# nu se pune X-Robots-Tag: noindex in productie\n/*\n  X-Frame-Options: DENY\n' }).code, 0);
  assert.equal(run(files, PAGES_OK, { _headers: '# nu se pune X-Robots-Tag in productie\n/*\n  X-Frame-Options: DENY\n' }).code, 0);
});

test('noindex: robots.txt nu se verifica (Disallow: / pentru * nu opreste check:deploy)', () => {
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, { 'robots.txt': 'User-agent: *\nDisallow: /\n' }).code, 0);
});

test('noindex: fara _headers si fara robots.txt in dist => check:deploy nu se plange de noindex', () => {
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK).code, 0);
});

// Paginile `preview` (drafts): nu au voie in artefactul de productie.
test('drafts: dist curat (fara pagini preview, fara marcaje) trece', () => {
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK).code, 0);
});

test('drafts: dist/incubare/index.html (ruta preview) => esec, numeste fisierul', () => {
  for (const page of ['incubare/index.html', 'spatii/index.html', 'en/incubation/index.html', 'en/spaces/index.html']) {
    const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { [page]: '<h1>x</h1>' });
    assert.equal(r.code, 1, page);
    assert.match(r.out, /nu sunt live/);
    assert.ok(r.out.includes(page.split('/')[0]) || r.out.includes('index.html'), page);
  }
});

test('drafts: o ruta planned generata in dist => esec', () => {
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, { 'digital-lab/index.html': '<h1>x</h1>' }).code, 1);
});

test('drafts: marcajul ai17-route-status in HTML => esec', () => {
  const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { 'oarecare/index.html': '<head><meta name="ai17-route-status" content="preview"></head>' });
  assert.equal(r.code, 1);
  assert.match(r.out, /ai17-route-status/);
});

test('drafts: [de completat] / [to be completed] in HTML sau JS => esec; o pagina fara ele trece', () => {
  for (const [name, content] of [
    ['oarecare/index.html', '<p>Pret: [de completat]</p>'],
    ['en/oarecare/index.html', '<p>Price: [to be completed]</p>'],
    ['en/oarecare/index.html', '<p>Price: [To Be Completed]</p>'],
  ]) {
    const r = run({ 'a.js': REAL_KEY }, PAGES_OK, { [name]: content });
    assert.equal(r.code, 1, content);
    assert.match(r.out, /texte de completat/);
  }
  assert.equal(run({ 'a.js': `${REAL_KEY};"[de completat]"` }, PAGES_OK).code, 1, 'in JS');
  assert.equal(run({ 'a.js': REAL_KEY }, PAGES_OK, { 'oarecare/index.html': '<p>Pret: 10 lei</p>' }).code, 0);
});

test('drafts: AI17_DRAFT_PAGES setat (orice valoare nevida) => esec, fara a afisa valoarea', () => {
  for (const value of ['1', '0', 'weird-secret']) {
    const r = run({ 'a.js': REAL_KEY }, { ...PAGES_OK, AI17_DRAFT_PAGES: value });
    assert.equal(r.code, 1, value);
    assert.match(r.out, /AI17_DRAFT_PAGES/);
    assert.ok(!r.out.includes('weird-secret'));
  }
  assert.equal(run({ 'a.js': REAL_KEY }, { ...PAGES_OK, AI17_DRAFT_PAGES: '' }).code, 0, 'gol = nesetat');
});

test('drafts: mediu de preview Pages (CF_PAGES=1, branch feat/x) => esec', () => {
  const r = run({ 'a.js': REAL_KEY }, { ...PAGES_OK, CF_PAGES: '1', CF_PAGES_BRANCH: 'feat/x' });
  assert.equal(r.code, 1);
  assert.match(r.out, /paginile `preview`/);
});
