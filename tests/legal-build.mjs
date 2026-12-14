// Teste de build pentru datele firmei și textele legale. NU are sufixul .test.mjs: e importat din
// capture-form.test.mjs, ca toate build-urile `astro build` să ruleze în serie, în același proces
// (două build-uri paralele în același cache dau eșecuri aleatorii).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeEntities, duplicateIds, htmlSecurityProblems, stripElements } from './html-helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ASTRO = join(ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
const TEST_KEY = '1x00000000000000000000AA';

export const FIELDS = ['FIRMA_DENUMIRE', 'FIRMA_SEDIU', 'FIRMA_RC', 'FIRMA_CUI', 'FIRMA_CAPITAL', 'ZOHO_ENTITATE'];
export const FILLED = {
  FIRMA_DENUMIRE: 'Denumire Test SRL',
  FIRMA_SEDIU: 'Str. Test nr. 1, Oras Test',
  FIRMA_RC: 'J00/000/2000',
  FIRMA_CUI: 'RO0000000',
  FIRMA_CAPITAL: '200 lei',
  ZOHO_ENTITATE: 'Zoho Test Ltd.',
};

/** Rulează `astro build` într-un director temporar. Întoarce { status, output, dir }; apelantul șterge dir. */
export function build({ production = false, filled = false, real = false, extraEnv = {}, root = ROOT } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ai17-legal-'));
  const env = { ...process.env, PUBLIC_TURNSTILE_SITE_KEY: TEST_KEY };
  for (const k of Object.keys(env)) if (k.startsWith('FIRM_') || k === 'AI17_FIRM_TEST' || k === 'PUBLIC_EN_ENABLED' || k === 'PUBLIC_SITE_STAGE') delete env[k];
  // Nu se mosteneste nimic din procesul parinte; CF_PAGES* vin doar din `production` sau din extraEnv.
  delete env.CF_PAGES;
  delete env.CF_PAGES_BRANCH;
  Object.assign(env, extraEnv);
  if (production) {
    env.CF_PAGES = '1';
    env.CF_PAGES_BRANCH = 'main';
  }
  // Build-urile de test nu depind de ce e completat în src/lib/firm.js: sau toate câmpurile completate cu FILLED,
  // sau toate goale, prin override-urile de test din firm.js.
  // `real`: fără nicio suprascriere, deci cu valorile reale din src/lib/firm.js.
  if (!real) {
    env.AI17_FIRM_TEST = '1';
    const EMPTY = Object.fromEntries(FIELDS.map((k) => [k, '']));
    for (const [k, v] of Object.entries(filled ? FILLED : EMPTY)) env[`FIRM_${k}`] = v;
  }
  const r = spawnSync(process.execPath, [ASTRO, 'build', '--outDir', dir], { cwd: root, env, encoding: 'utf8' });
  return { status: r.status, output: `${r.stdout}${r.stderr}`, dir };
}

export function read(dir, rel) {
  return readFileSync(join(dir, rel), 'utf8');
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const TEXT_EXT = /\.(html|js|mjs|css|xml|txt|json|webmanifest)$/;
export function textFiles(dir) {
  return walk(dir).filter((p) => TEXT_EXT.test(p));
}

export const PAGES = ['index.html', 'legal/confidentialitate/index.html', 'legal/cookies/index.html', 'legal/termeni/index.html', '404.html'];
export const LEGAL_PAGES = PAGES.filter((p) => p.startsWith('legal/'));
export const EN_PAGES = ['en/index.html', 'en/legal/privacy/index.html', 'en/legal/cookies/index.html', 'en/404.html'];
export const EN_LEGAL_PAGES = EN_PAGES.filter((p) => p.startsWith('en/legal/'));

// Un singur build non-producție (câmpuri goale), refolosit de toate testele care citesc dist.
let openDist;
let filledDist;
after(() => {
  if (openDist) rmSync(openDist.dir, { recursive: true, force: true });
  if (filledDist) rmSync(filledDist.dir, { recursive: true, force: true });
});

/** Un singur build non-producție cu toate câmpurile completate (AI17_FIRM_TEST=1), pentru compararea textelor. */
export function filledBuild() {
  if (!filledDist) {
    filledDist = build({ filled: true });
    assert.equal(filledDist.status, 0, filledDist.output);
  }
  return filledDist.dir;
}

export function openBuild() {
  if (!openDist) {
    openDist = build();
    assert.equal(openDist.status, 0, openDist.output);
  }
  return openDist.dir;
}

test('build de producție cu câmpuri goale pică și numește câmpurile lipsă', { timeout: 300_000 }, () => {
  const r = build({ production: true });
  try {
    assert.notEqual(r.status, 0, 'build-ul de producție trebuie să pice');
    assert.match(r.output, /câmpuri goale/);
    for (const f of FIELDS) assert.ok(r.output.includes(f), `lipsește ${f} din mesaj`);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('build de producție cu toate câmpurile: reușește, fără {{ nicăieri în dist', { timeout: 300_000 }, () => {
  const r = build({ production: true, filled: true });
  try {
    assert.equal(r.status, 0, r.output);
    for (const p of textFiles(r.dir)) {
      assert.ok(!readFileSync(p, 'utf8').includes('{{'), `${p} conține {{`);
    }
    for (const page of PAGES) {
      const html = read(r.dir, page);
      assert.ok(html.includes(FILLED.FIRMA_DENUMIRE), `${page}: denumirea firmei`);
      assert.ok(html.includes(`Sediu: ${FILLED.FIRMA_SEDIU}`), `${page}: sediul`);
      assert.ok(html.includes(`CUI: ${FILLED.FIRMA_CUI}`), `${page}: CUI`);
    }
    assert.ok(read(r.dir, 'index.html').includes(`"name":"${FILLED.FIRMA_DENUMIRE}"`), 'JSON-LD parentOrganization');
    // Engleza e deschisă implicit: și paginile /en/** (inclusiv legalele) au câmpurile completate, fără {{ (verificat mai sus pe tot dist).
    for (const page of EN_PAGES) {
      const html = read(r.dir, page);
      assert.ok(html.includes(FILLED.FIRMA_DENUMIRE), `${page}: denumirea firmei`);
      assert.ok(html.includes(`Registered office: ${FILLED.FIRMA_SEDIU}`), `${page}: sediul`);
      assert.ok(html.includes(`Tax ID (CUI): ${FILLED.FIRMA_CUI}`), `${page}: CUI`);
    }
    for (const page of EN_LEGAL_PAGES) assert.ok(read(r.dir, page).includes(FILLED.ZOHO_ENTITATE) === page.endsWith('privacy/index.html'), `${page}: Zoho doar în confidențialitate`);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('subsolul cu datele firmei: pe toate paginile; varianta compactă pe legal și 404', { timeout: 300_000 }, () => {
  const dir = openBuild();
  const ROW = /Sediu: \{\{FIRMA_SEDIU\}\} · Nr\. Registrul Comerțului: \{\{FIRMA_RC\}\} · CUI: \{\{FIRMA_CUI\}\} · Capital social: \{\{FIRMA_CAPITAL\}\}/;
  for (const page of PAGES) {
    const html = read(dir, page);
    assert.ok(html.includes('id="firm-details"'), `${page}: rândul cu datele firmei`);
    assert.match(html, ROW, `${page}: textul rândului`);
    assert.ok(html.includes('href="mailto:office@ai17hub.ro"') && html.includes('href="tel:+40746123553"'), `${page}: mailto/tel`);
    assert.ok(html.includes('Site by'), `${page}: semnătura`);
  }
  assert.ok(read(dir, 'index.html').includes('href="#poveste"'), 'pe / rămâne footerul complet');
  for (const page of PAGES.filter((p) => p !== 'index.html')) {
    const html = read(dir, page);
    assert.ok(!html.includes('href="#poveste"') && !html.includes('href="#spatii"'), `${page}: fără ancore către secțiuni inexistente`);
    assert.ok(html.includes('href="/legal/confidentialitate/"'), `${page}: linkuri legale`);
  }
});

/**
 * Formele românești interzise în ieșirea EN: „România” și „jud.” (sediul se scrie „Constanța County, Romania”).
 * Excepție îngustă: „România Construiește” e numele propriu al organizatorului premiilor (se scrie la fel în EN, ca
 * `organizer` în arhivă); orice alt „România” rămâne interzis. Întoarce primul fragment interzis sau null.
 */
function enLeaks(content) {
  const m = /România|jud\./.exec(content.replaceAll('România Construiește', ''));
  return m ? m[0] : null;
}

test('ieșirea EN: „România Construiește” (organizator) e permis, „România” în alt context și „jud.” nu', () => {
  assert.equal(enLeaks('Organizer: România Construiește'), null);
  assert.equal(enLeaks('Constanța, jud. Constanța'), 'jud.');
  assert.equal(enLeaks('Sediul: Constanța, România'), 'România');
  assert.equal(enLeaks('România Construiește, apoi România'), 'România');
  assert.equal(enLeaks('România Construcții'), 'România');
});

test('build cu valorile REALE din firm.js (producție): paginile legale și subsolul afișează denumirea, CUI, RC, sediul, capitalul; fără {{', { timeout: 300_000 }, async () => {
  const { firmFileValues, FIRMA_SEDIU_EN } = await import('../src/lib/firm.js');
  const v = firmFileValues();
  const r = build({ production: true, real: true });
  try {
    assert.equal(r.status, 0, r.output);
    for (const p of textFiles(r.dir)) assert.ok(!readFileSync(p, 'utf8').includes('{{'), `${p} conține {{`);
    const pages = [...PAGES, ...EN_PAGES];
    for (const page of pages) {
      const text = squash(decodeEntities(visibleText(read(r.dir, page))));
      for (const f of ['FIRMA_DENUMIRE', 'FIRMA_CUI', 'FIRMA_RC', 'FIRMA_SEDIU', 'FIRMA_CAPITAL']) {
        const expected = f === 'FIRMA_SEDIU' && page.startsWith('en/') ? FIRMA_SEDIU_EN : v[f];
        assert.ok(text.includes(expected), `${page}: lipsește ${f}`);
      }
    }
    // Sediul: RO exact ca înainte, EN cu „Constanța County, Romania”; nicio urmă de „România”/„jud.” în dist/en/**.
    assert.equal(v.FIRMA_SEDIU, 'Str. Theodor Burada nr. 38A, et. 2, Constanța, jud. Constanța, România');
    assert.equal(FIRMA_SEDIU_EN, 'Str. Theodor Burada nr. 38A, et. 2, Constanța, Constanța County, Romania');
    for (const page of EN_PAGES) assert.ok(!squash(decodeEntities(visibleText(read(r.dir, page)))).includes(v.FIRMA_SEDIU), `${page}: sediul în forma RO`);
    for (const p of textFiles(join(r.dir, 'en'))) {
      const content = decodeEntities(readFileSync(p, 'utf8'));
      assert.ok(enLeaks(content) === null, `${p}: „România”/„jud.” în ieșirea EN`);
    }
    for (const page of ['legal/confidentialitate/index.html', 'en/legal/privacy/index.html']) {
      assert.ok(squash(decodeEntities(visibleText(read(r.dir, page)))).includes(v.ZOHO_ENTITATE), `${page}: lipsește ZOHO_ENTITATE`);
    }
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
  }
});

test('JSON-LD: url-ul organizației e identic cu canonical-ul paginii principale (cu slash final), RO și EN', { timeout: 300_000 }, () => {
  const dir = openBuild();
  for (const [page, expected] of [['index.html', 'https://ai17hub.ro/'], ['en/index.html', 'https://ai17hub.ro/en/']]) {
    const html = read(dir, page);
    const open = '<script type="application/ld+json">';
    const start = html.indexOf(open) + open.length;
    assert.ok(start > open.length, `${page}: are JSON-LD`);
    const ld = JSON.parse(html.slice(start, html.indexOf('</script>', start)));
    assert.equal(ld.url, expected, `${page}: JSON-LD url`);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)[1];
    assert.equal(ld.url, canonical, `${page}: JSON-LD url == canonical`);
  }
});

test('bifa din formular: text nou, linkul spre politică sub bifă, în afara etichetei', { timeout: 300_000 }, () => {
  const html = read(openBuild(), 'index.html');
  // Bifa numește operatorul doar prin denumirea legală (brandul nu e persoană juridică); în build cu câmpuri goale, denumirea e {{FIRMA_DENUMIRE}}.
  assert.ok(html.includes('Sunt de acord ca {{FIRMA_DENUMIRE}} să folosească datele din formular ca să mă contacteze despre interesul ales.'));
  const filled = read(filledBuild(), 'index.html');
  assert.ok(filled.includes(`Sunt de acord ca ${FILLED.FIRMA_DENUMIRE} să folosească datele din formular`));
  const enFilled = decodeEntities(read(filledBuild(), 'en/index.html'));
  assert.ok(enFilled.includes(`I agree that ${FILLED.FIRMA_DENUMIRE} may use the data in this form to contact me about my selected interest.`));
  const label = html.slice(html.indexOf('<label class="flex items-start gap-3'), html.indexOf('</label>', html.indexOf('id="field-gdpr"')));
  assert.ok(!label.includes('/legal/confidentialitate'), 'eticheta bifei nu conține linkul');
  assert.ok(label.includes('mailto:office@ai17hub.ro'));
  assert.match(html, /Cum folosim datele:\s*<a href="\/legal\/confidentialitate\/"[^>]*target="_blank"[^>]*rel="noopener"/);
  assert.ok(label.includes('required') || html.includes('aria-required="true"'));
});

test('data din pagina de confidențialitate (dist) corespunde DATA_PUBLICARII și CONSENT_VERSION', { timeout: 300_000 }, async () => {
  const { DATA_PUBLICARII, DATA_PUBLICARII_RO } = await import('../src/lib/firm.js');
  const { CONSENT_VERSION } = await import('../server/lead.js');
  assert.equal(CONSENT_VERSION, `confidentialitate-${DATA_PUBLICARII}`);
  const dir = openBuild();
  for (const page of ['legal/confidentialitate/index.html', 'legal/cookies/index.html', 'legal/termeni/index.html']) {
    assert.match(read(dir, page), new RegExp(`Ultima actualizare: ${DATA_PUBLICARII_RO}`), page);
  }
});

function visibleText(html) {
  return stripElements(html, ['script', 'style']).replace(/<[^>]+>/g, ' ');
}

test('paginile legale: fără marcaje de draft, fără D1/Plausible, fără localStorage activ', { timeout: 300_000 }, () => {
  const dir = openBuild();
  for (const page of LEGAL_PAGES) {
    const html = read(dir, page);
    const text = visibleText(html);
    for (const needle of ['de confirmat', 'de completat', 'D1', 'Plausible', 'DRAFT']) {
      assert.ok(!text.includes(needle), `${page} conține „${needle}”`);
    }
    // Nicio tehnologie de stocare în browser nu e folosită de cod (cookies §6 descrie doar datele rămase de la versiunea veche).
    assert.ok(!/localStorage|sessionStorage/.test(html), `${page}: localStorage/sessionStorage`);
  }
  // Termeni: DOAR §4 e schimbat; restul rămâne.
  const termeni = visibleText(read(dir, 'legal/termeni/index.html'));
  assert.ok(termeni.includes('prin bifarea acordului, consimți să fii contactat de echipa noastră'));
});

test('singurele {{…}} din paginile legale și din index sunt câmpurile cunoscute din firm.js', { timeout: 300_000 }, () => {
  const dir = openBuild();
  for (const page of PAGES) {
    const found = [...read(dir, page).matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1]);
    for (const name of found) assert.ok(FIELDS.includes(name), `${page}: {{${name}}} necunoscut`);
  }
});

test('textele aprobate apar în paginile legale (sondaj pe fraze-cheie)', { timeout: 300_000 }, () => {
  const dir = openBuild();
  const conf = visibleText(read(dir, 'legal/confidentialitate/index.html')).replace(/\s+/g, ' ');
  for (const phrase of [
    'Noi nu salvăm adresa IP și nu o includem în emailuri.',
    'Domeniu de interes selectat Limba în care ai completat formularul Parametri UTM',
    'îți trimitem automat un singur email de confirmare la adresa din formular, tot prin Resend.',
    'Site-ul nu salvează datele într-o bază de date.',
    'Dreptul de opoziție: te poți opune oricând',
    '11. Modificări ale politicii',
  ]) assert.ok(conf.includes(phrase), phrase);
  const cook = visibleText(read(dir, 'legal/cookies/index.html')).replace(/\s+/g, ' ');
  assert.ok(cook.includes('Nu ai nimic de acceptat, de aceea nu afișăm un banner de cookies.'));
  assert.ok(cook.includes('6. Datele rămase în browser'));
  // linkurile externe: nou tab, rel complet
  const html = read(dir, 'legal/confidentialitate/index.html');
  for (const host of ['cloudflare.com/turnstile-privacy-policy', 'whatsapp.com/legal', 'www.dataprotection.ro']) {
    const m = html.match(new RegExp(`<a href="https://[^"]*${host}[^"]*"[^>]*>`));
    assert.ok(m && /target="_blank"/.test(m[0]) && /rel="noopener noreferrer"/.test(m[0]) && /underline/.test(m[0]), host);
  }
});

// ── Paginile legale în engleză ──────────────────────────────────────────────────────────────────────────────────

const squash = (s) => s.replace(/\s+/g, ' ').trim();

/** Textul vizibil din <main>, cu entitățile decodate și spațiile strânse. */
function mainText(html) {
  const main = html.match(/<main[\s\S]*<\/main>/)?.[0];
  assert.ok(main, 'lipsește <main>');
  // Linkurile din text nu adaugă spații (altfel „(Addendum)” ar deveni „( Addendum )”); celelalte etichete, da.
  return squash(decodeEntities(visibleText(main.replace(/<\/?a(?:\s[^>]*)?>/g, ''))));
}

/**
 * Textele aprobate (tests/fixtures/legal-en-approved.txt: doar secțiunile EN din documentul clientului, fără note
 * operaționale), ca text simplu: fără `##`/`###`/`- `, linkurile markdown reduse la text, câmpurile `{{…}}` înlocuite.
 */
function approvedText(docTitle, values) {
  const fixture = readFileSync(new URL('./fixtures/legal-en-approved.txt', import.meta.url), 'utf8');
  const parts = fixture.split(/^## /m).filter(Boolean);
  const part = parts.find((p) => p.startsWith(`${docTitle}\n`));
  assert.ok(part, `fixture: lipsește „${docTitle}”`);
  const body = part
    .slice(docTitle.length)
    .replace(/^### /gm, '')
    .replace(/^- /gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\{\{([A-Z_]+)\}\}/g, (_m, name) => {
      assert.ok(name in values, `fixture: câmp necunoscut {{${name}}}`);
      return values[name];
    });
  return squash(body);
}

test('paginile legale EN: textul randat coincide cuvânt cu cuvânt cu textele aprobate (11 secțiuni la confidențialitate, 7 la cookies)', { timeout: 300_000 }, () => {
  const dir = filledBuild();
  const values = { ...FILLED, DATA: '9 December 2026' };
  for (const [page, title, sections] of [
    ['en/legal/privacy/index.html', 'Privacy policy', 11],
    ['en/legal/cookies/index.html', 'Cookie policy', 7],
  ]) {
    const html = read(dir, page);
    assert.equal([...html.matchAll(/<h2[ >]/g)].length, sections, `${page}: numărul de secțiuni`);
    assert.equal([...html.matchAll(/<h1[ >]/g)].length, 1, `${page}: un singur h1`);
    assert.equal(mainText(html), `LEGAL ${title} ${approvedText(title, values)} ← Back to AI17 HUB`, page);
  }
});

test('paginile legale EN: html lang="en", titlu și descriere în engleză, indexabile ca cele RO, linkuri externe în tab nou, fără set:html', { timeout: 300_000 }, () => {
  const dir = openBuild();
  for (const [page, title] of [
    ['en/legal/privacy/index.html', 'Privacy policy · AI17 HUB'],
    ['en/legal/cookies/index.html', 'Cookie policy · AI17 HUB'],
  ]) {
    const html = read(dir, page);
    assert.match(html, /<html lang="en">/);
    assert.ok(html.includes(`<title>${title}</title>`), `${page}: titlul`);
    assert.ok(!/name="robots"/.test(html), `${page}: ca paginile RO, fără noindex`);
    assert.ok(!/[ăâîșț]/i.test(visibleText(html.match(/<main[\s\S]*<\/main>/)[0]).replace(/Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal/, '')), `${page}: fără text românesc în <main>`);
    for (const a of html.matchAll(/<a href="(https:\/\/[^"]+)"[^>]*>/g)) {
      assert.ok(/target="_blank"/.test(a[0]) && /rel="noopener noreferrer"/.test(a[0]) && /underline/.test(a[0]), `${page}: ${a[1]}`);
    }
    assert.match(html, /href="\/en\/" class="[^"]*underline[^"]*"[^>]*>← Back to AI17 HUB/);
  }
  const priv = read(dir, 'en/legal/privacy/index.html');
  for (const host of ['cloudflare.com/turnstile-privacy-policy', 'whatsapp.com/legal', 'www.dataprotection.ro']) {
    assert.ok(priv.includes(`href="https://`) && new RegExp(`<a href="https://[^"]*${host}`).test(priv), host);
  }
});

test('paginile legale EN: plasa shift-left (fără draft, D1, Plausible, localStorage; doar câmpurile cunoscute în {{…}})', { timeout: 300_000 }, () => {
  const dir = openBuild();
  for (const page of EN_PAGES) {
    const html = read(dir, page);
    for (const name of [...html.matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1])) assert.ok(FIELDS.includes(name), `${page}: {{${name}}} necunoscut`);
  }
  for (const page of EN_LEGAL_PAGES) {
    const html = read(dir, page);
    const text = visibleText(html);
    for (const needle of ['de confirmat', 'de completat', 'D1', 'Plausible', 'DRAFT', 'TODO']) {
      assert.ok(!text.includes(needle), `${page} conține „${needle}”`);
    }
    assert.ok(!/localStorage|sessionStorage/.test(html), `${page}: localStorage/sessionStorage`);
  }
  // Fixture-ul conține doar texte aprobate, fără note interne.
  const fixture = readFileSync(new URL('./fixtures/legal-en-approved.txt', import.meta.url), 'utf8');
  for (const needle of ['D1', 'Plausible', 'MASSTUDIO', 'de confirmat', 'Condiții']) assert.ok(!fixture.includes(needle), `fixture: „${needle}”`);
});

test('„SAS Group” (brand, nu persoană juridică) nu apare în nicio pagină legală din dist, RO și EN, subsol inclus', { timeout: 300_000 }, () => {
  for (const dir of [openBuild(), filledBuild()]) {
    for (const page of [...LEGAL_PAGES, ...EN_LEGAL_PAGES]) {
      const html = decodeEntities(read(dir, page));
      assert.ok(!/SAS\s+Group/i.test(html), `${page}: conține „SAS Group”`);
    }
  }
});

// Scanare de siguranță a paginilor generate (nu dovedește sanitizarea markdown-ului: aceea o dovedesc testele din
// markdown-sanitize.test.mjs; aici se prinde orice script, handler, `javascript:` sau iframe care ar ajunge în dist).
test('dist: nicio pagină HTML nu are <script nepermis, on*=, javascript: sau <iframe, iar id-urile sunt unice pe pagină', { timeout: 300_000 }, () => {
  const dir = openBuild();
  const pages = textFiles(dir).filter((p) => p.endsWith('.html'));
  assert.ok(pages.length >= PAGES.length, `prea puține pagini scanate: ${pages.length}`);
  const problems = pages.flatMap((p) => {
    const html = readFileSync(p, 'utf8');
    const name = p.slice(dir.length + 1);
    return [...htmlSecurityProblems(html, name), ...duplicateIds(html).map((id) => `${name}: id duplicat „${id}”`)];
  });
  assert.deepEqual(problems, [], `Probleme în dist:\n- ${problems.join('\n- ')}`);
});
