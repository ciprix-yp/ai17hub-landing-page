import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLead } from '../server/lead.js';
import { FIELD_CODES } from '../src/lib/lead-form.js';
import { mentionsHost, stripHtmlComments } from './html-helpers.mjs';

// Contractul dintre server/lead.js si scriptul din CaptureForm.astro, plus cazurile limita ale variantei fara
// cheie Turnstile. Fara browser: sursa componentei se citeste ca text. Testele care ruleaza build-ul real sunt in
// capture-form.test.mjs: doua build-uri paralele (fisiere de test diferite) se calca pe cache-ul Astro.
const MARKUP = readFileSync(new URL('../src/components/CaptureForm.astro', import.meta.url), 'utf8');
const SCRIPT = readFileSync(new URL('../src/components/CaptureFormScript.astro', import.meta.url), 'utf8');
const LIB = readFileSync(new URL('../src/lib/lead-form.js', import.meta.url), 'utf8');
// Markup + script impreuna, pentru verificarile care nu depind de fisier.
const SOURCE = `${MARKUP}\n${SCRIPT}`;
// Textele formularului nu mai sunt in componente: stau in src/i18n/ro.json (aici: varianta RO, cea publicata).
const RO = JSON.parse(readFileSync(new URL('../src/i18n/ro.json', import.meta.url), 'utf8'));
const EN_DICT = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8'));

/** Cheile obiectului `const <name>: Record<string, string> = { ... }` din scriptul componentei. */
function recordKeys(name) {
  const patterns = {
    FIELD_MESSAGES: /const FIELD_MESSAGES[^=]*=\s*\{([^}]*)\}/,
    FIELD_IDS: /const FIELD_IDS[^=]*=\s*\{([^}]*)\}/,
  };
  const m = SOURCE.match(patterns[name]);
  assert.ok(m, `${name} lipseste din CaptureForm.astro`);
  return [...m[1].matchAll(/(\w+)\s*:\s*(?:'|TEXT\.)/g)].map((x) => x[1]);
}

const GOOD = { name: 'Ion Popescu', email: 'ion@firmata.ro', interest: 'incubare', gdpr: true };

// Un payload per cod de eroare pe care serverul il poate intoarce din parseLead.
const BAD_PAYLOADS = {
  name: { ...GOOD, name: '   ' },
  email: { ...GOOD, email: 'ion@' },
  interest: { ...GOOD, interest: 'altceva' },
  gdpr: { ...GOOD, gdpr: false },
  invalid: { ...GOOD, company: 42 },
};

test('fiecare cod de eroare al serverului are mesaj la client (sau cade pe mesajul tehnic, doar „invalid”)', () => {
  const messages = recordKeys('FIELD_MESSAGES');
  for (const [code, payload] of Object.entries(BAD_PAYLOADS)) {
    const result = parseLead(payload);
    assert.equal(result.ok, false, code);
    assert.equal(result.error, code, `payload-ul pentru ${code} trebuie sa produca exact acel cod`);
    if (code !== 'invalid') assert.ok(messages.includes(code), `FIELD_MESSAGES nu are „${code}”`);
  }
  assert.ok(!messages.includes('invalid'), '„invalid” nu e eroare de camp: ramane mesajul tehnic');
});

test('codurile cu camp vizibil primesc focus: name, email, gdpr prin id; interest prin primul radio', () => {
  const ids = recordKeys('FIELD_IDS');
  assert.deepEqual(ids.sort(), ['email', 'gdpr', 'name', 'phone']);
  assert.match(SOURCE, /code === 'interest'[\s\S]{0,120}input\[name="interest"\]/);
  // Fiecare id folosit pentru focus exista in markup.
  for (const id of ['field-name', 'field-email', 'field-phone', 'field-gdpr']) assert.ok(SOURCE.includes(`id="${id}"`), id);
});

test('a11y si scroll: aria-invalid pe radiogroup (nu pe radio), scroll-margin pe #form-error, un singur <script> Turnstile', () => {
  assert.match(MARKUP, /role="radiogroup" aria-labelledby="interest-legend"/);
  assert.match(MARKUP, /id="interest-legend"/);
  assert.ok(!/role="group"/.test(MARKUP), 'radio-urile sunt in radiogroup');
  assert.match(SCRIPT, /field\.closest\('\[role="radiogroup"\]'\) \?\? field/);
  assert.match(MARKUP, /id="form-error"[^>]*scroll-margin-top: calc\(var\(--nav-h\) \+ 12px\)/);
  // La esec/timeout scriptul vechi se scoate inainte de reincercare, cu handlerele anulate.
  assert.match(SCRIPT, /script\.onload = null;\s*script\.onerror = null;\s*script\.remove\(\);\s*turnstileLoading = null/);
});

test('butonul de trimitere: fara aria-label, etichetele de stare cu caracterul … (U+2026)', () => {
  const button = SOURCE.match(/<button\s[^>]*id="submit-btn"[^>]*>/);
  assert.ok(button, 'butonul #submit-btn lipseste');
  assert.ok(!/aria-label/.test(button[0]), 'aria-label ar putea diferi de textul vizibil');
  assert.equal(RO['form.submitting'], 'Trimitere…');
  assert.ok(!/Trimitere\.\.\./.test(JSON.stringify(RO)), 'trei puncte in loc de …');
  // Eticheta de repaus din script e identica cu textul din markup (se restaureaza dupa eroare): aceeasi cheie in ambele.
  assert.match(MARKUP, />\n\s+\{t\(lang, 'form\.submit'\)\}\n\s+<\/button>/, 'textul din buton vine din form.submit');
  assert.match(SCRIPT, /submit: t\(lang, 'form\.submit'\)/);
  assert.match(SCRIPT, /submitting: t\(lang, 'form\.submitting'\)/);
  assert.match(SCRIPT, /createSubmitButton\(submitBtn, \{ label: TEXT\.submit, busyLabel: TEXT\.submitting \}\)/);
});

test('mesajele de eroare se construiesc fara innerHTML; emailul vine dintr-o singura sursa (frontmatter)', () => {
  const code = stripHtmlComments(SOURCE.replace(/\/\/.*$/gm, ''));
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(code), 'DOM construit prin createElement/textContent');
  const mails = [...SOURCE.matchAll(/const (?:EMAIL|MAIL) = '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(mails, ['office@ai17hub.ro'], 'adresa oficiala e definita o singura data');
  assert.match(SCRIPT, /const MAIL = errorDiv\.dataset\.mail/);
});

test('codurile de camp din modul coincid cu mesajele din componenta; 429 „rate” are mesaj propriu cu mailto', () => {
  assert.deepEqual([...FIELD_CODES].sort(), recordKeys('FIELD_MESSAGES').sort());
  assert.match(SCRIPT, /case 'rate':\s*showError\(RATE_ERROR\)/);
  assert.match(SCRIPT, /const RATE_ERROR: Message = messageFrom\(TEXT\.errorRate\)/);
  assert.match(RO['form.errorRate'], /\{mail\}/);
});

test('succesul vine doar din rezultatul „success” al modulului (2xx + ok:true); nu exista alta cale', () => {
  const code = SCRIPT.replace(/\/\/.*$/gm, '');
  assert.match(LIB.replace(/\/\/.*$/gm, ''), /body\?\.ok !== true\) return \{ kind: 'technical'/);
  assert.equal(code.split("form.style.display = 'none'").length - 1, 1);
  assert.equal(code.split("successDiv.classList.remove('hidden')").length - 1, 1);
  assert.match(code, /case 'success':[\s\S]{0,120}form\.style\.display = 'none'/);
  assert.match(code, /default:[\s\S]{0,120}showError\(TECHNICAL_ERROR\)/);
  // La succes focusul trece pe mesaj (formularul e ascuns), care ramane role="status".
  assert.match(code, /successDiv\.focus\(\)/);
  assert.match(MARKUP, /id="form-success"[^>]*role="status"[^>]*tabindex="-1"/);
});

test('allowSimulated se activeaza doar in afara ai17hub.ro / www si afiseaza randul TEST', () => {
  const code = SCRIPT.replace(/\/\/.*$/gm, '');
  assert.match(code, /PRODUCTION_HOSTNAMES = \['ai17hub\.ro', 'www\.ai17hub\.ro'\]/);
  assert.match(code, /allowSimulated = !PRODUCTION_HOSTNAMES\.includes\(window\.location\.hostname\)/);
  assert.match(code, /allowSimulated,\n/);
  assert.equal(RO['form.previewNothingSent'], 'TEST: nimic nu a fost trimis.');
  assert.match(SCRIPT, /previewNothingSent: t\(lang, 'form\.previewNothingSent'\)/);
  assert.match(code, /note\.textContent = TEXT\.previewNothingSent/);
  assert.match(LIB, /allowSimulated = false/);
});

test('fetch spre /api/lead are redirect: "error" si semnal de timeout (un 301/302 pe POST nu devine succes)', () => {
  const call = LIB.match(/fetchFn\('\/api\/lead',\s*\{[\s\S]*?body: JSON\.stringify/);
  assert.ok(call, 'apelul fetch lipseste');
  assert.match(call[0], /redirect: 'error'/);
  assert.match(call[0], /signal: controller\.signal/);
});

test('starea de succes anunta confirmarea pe email (o singura data) si nu promite mai mult', () => {
  const block = SOURCE.match(/<div id="form-success"[\s\S]*?<\/div>\s*<CaptureFormScript lang=\{lang\} \/>/);
  assert.ok(block, 'starea de succes lipseste');
  // Textele stau in ro.json: starea de succes le ia din cheile form.success*.
  for (const key of ['form.successTitle', 'form.successBody', 'form.successFollow']) {
    assert.ok(block[0].includes(`'${key}'`) || block[0].includes(`"${key}"`), `${key} lipseste din starea de succes`);
  }
  const text = [RO['form.successTitle'], RO['form.successBody'], RO['form.successFollow']]
    .join(' ')
    .replace(/\{\/?(?:strong|link)\}/g, '')
    .replace(/\s+/g, ' ');
  assert.match(text, /Am primit datele tale\. Te contactăm în maxim 48 de ore, de la office@ai17hub\.ro\./);
  assert.equal(text.match(/Vei primi și o confirmare pe email\./g)?.length, 1, text);
  assert.ok(!/(ți-am trimis|am trimis|primești) (un )?(email|mesaj|confirmare)/i.test(text), text);
  // EN: aceeasi promisiune, o singura data, pastrand marcajele
  assert.equal(EN_DICT['form.successBody'].match(/You will also receive a confirmation email\./g)?.length, 1);
  for (const dict of [RO, EN_DICT]) assert.equal((dict['form.successBody'].match(/\{strong\}/g) ?? []).length, 1);
});

test('eroarea tehnica are mailto, tel: si WhatsApp (valorile vin din frontmatter, prin data-*)', () => {
  // Sabloanele (ro.json) au cele trei marcaje; scriptul le transforma in linkuri mailto / tel / WhatsApp.
  assert.match(SCRIPT, /const TECHNICAL_ERROR: Message = messageFrom\(TEXT\.errorTechnical\)/);
  for (const marker of ['{mail}', '{tel}', '{wa}']) assert.ok(RO['form.errorTechnical'].includes(marker), marker);
  const mapper = SCRIPT.match(/function messageFrom\(template: string\): Message \{([\s\S]*?)\n    \}/);
  assert.ok(mapper, 'messageFrom lipseste');
  assert.match(mapper[1], /\{ mail: MAIL \}/);
  assert.match(mapper[1], /href: `tel:\$\{PHONE_TEL\}`/);
  assert.match(mapper[1], /href: WA_URL/);
  assert.match(SOURCE, /data-phone-tel=\{PHONE_TEL\}/);
  assert.match(SOURCE, /data-wa-url=\{WA_URL\}/);
  assert.match(SOURCE, /const PHONE_TEL = '\+40746123553'/);
});

test('Turnstile se încarcă doar la trimitere: fără focusin/focus în script; URL-ul apare o singură dată, ca sursă lazy', () => {
  const code = SCRIPT.replace(/(^|[^:])\/\/.*$/gm, '$1'); // fără comentarii, dar nu din „https://”
  assert.ok(!/focusin|focusout|addEventListener\('focus'/.test(code), 'niciun handler de focus nu încarcă Turnstile');
  assert.equal(code.split('challenges.cloudflare.com').length - 1, 1);
  assert.match(code, /script\.src = TURNSTILE_SRC/);
  // loadTurnstile se apelează doar din getTurnstileToken (apelat de submitLead după validarea locală).
  assert.equal(code.split('await loadTurnstile()').length - 1, 1);
  assert.ok(!mentionsHost(MARKUP, 'challenges.cloudflare.com'), 'nicio referință în markup (script src/preload)');
});

test('stare de așteptare: regiune role="status" aria-live="polite" în markup; textele noi grupate în TEXT', () => {
  assert.match(MARKUP, /<p id="form-status"[^>]*role="status"[^>]*aria-live="polite"/);
  // Textele scriptului: JSON generat la build din ro.json (#form-texts), citit in script ca TEXT.
  assert.match(SCRIPT, /<script type="application\/json" id="form-texts" is:inline set:html=\{textsJson\} \/>/);
  assert.match(SCRIPT, /const TEXT = JSON\.parse\(textsEl\.textContent \?\? '\{\}'\) as FormTexts/);
  assert.match(SCRIPT, /antiSpamChecking: t\(lang, 'form\.antiSpamChecking'\)/);
  assert.equal(RO['form.antiSpamChecking'], 'Verificare anti-spam…');
  assert.match(RO['form.errorCaptcha'], /^Verificarea anti-spam nu a reușit\. Încearcă din nou sau scrie-ne la /);
  assert.match(SCRIPT, /case 'captcha_unavailable':[\s\S]{0,160}showError\(CAPTCHA_UNAVAILABLE\)/);
  assert.match(SCRIPT, /const CAPTCHA_UNAVAILABLE: Message = messageFrom\(TEXT\.errorCaptcha\)/);
  for (const marker of ['{mail}', '{tel}', '{wa}']) assert.ok(RO['form.errorCaptcha'].includes(marker), marker);
});

test('legatura script -> submitLead: busy, reenable si resetWidget sunt date, butonul nu se blocheaza de mana', () => {
  const call = SCRIPT.match(/await submitLead\(\{([\s\S]*?)\n      \}\);/);
  assert.ok(call, 'apelul submitLead lipseste din CaptureFormScript.astro');
  assert.match(call[1], /\bbusy:\s*submit\.busy\b/, 'fara busy: butonul nu se blocheaza la trimitere');
  assert.match(call[1], /\breenable:\s*submit\.idle\b/, 'fara reenable: dupa o eroare butonul ramane blocat');
  assert.match(call[1], /\bresetWidget:\s*resetTurnstile\b/, 'fara resetWidget: tokenul Turnstile expirat nu se reseteaza');
  assert.ok(!/submit\.busy\(\)/.test(SCRIPT), 'submit.busy() se apeleaza in submitLead, nu in script (un singur loc)');
});

test('submitLead nu are valori implicite pentru busy/reenable/resetWidget (omisiunea se prinde la tipuri si la rulare)', () => {
  const signature = LIB.slice(LIB.indexOf('export async function submitLead'), LIB.indexOf('}) {', LIB.indexOf('export async function submitLead')));
  for (const name of ['busy', 'reenable', 'resetWidget']) {
    assert.match(signature, new RegExp(`\\b${name},`), `${name} lipseste din parametri`);
    assert.ok(!new RegExp(`\\b${name}\\s*=`).test(signature), `${name} nu are voie sa aiba valoare implicita`);
    assert.match(LIB, new RegExp(`@param \\{\\(\\) => void\\} options\\.${name}\\b`), `JSDoc: ${name} obligatoriu (fara [])`);
  }
});

test('GDPR: eroarea se curata la bifare (script) si linkul politicii are tinta >= 44 px', () => {
  assert.match(SCRIPT, /clearConsentErrorOnCheck\(gdprBox,\s*hideError\)/);
  assert.match(SCRIPT, /getElementById\('field-gdpr'\)/);
  // Linkul vine din legalLink(lang, 'privacy') (RO: /legal/confidentialitate; EN: pagina EN sau cea românească).
  assert.match(MARKUP, /legalLink\(lang, 'privacy'\)/);
  const link = MARKUP.match(/<a href=\{privacy\.href\}[^>]*>/);
  assert.ok(link, 'linkul politicii lipseste');
  assert.match(link[0], /min-h-\[44px\]/);
  assert.match(link[0], /inline-flex items-center/);
});

test('logo-ul din NavBar (elementul LCP pe desktop) are fetchpriority="high" si decoding="async"', () => {
  const nav = readFileSync(new URL('../src/components/NavBar.astro', import.meta.url), 'utf8');
  const img = nav.match(/<img[^>]*src="\/logo\.png"[^>]*>/);
  assert.ok(img);
  assert.match(img[0], /fetchpriority="high"/);
  assert.match(img[0], /decoding="async"/);
  assert.ok(!/loading="lazy"/.test(img[0]));
});

test('limba paginii: lang in corpul trimis la /api/lead si language la turnstile.render; textele vin din JSON, nu din bundle', () => {
  assert.match(SCRIPT, /lang: TEXT\.lang,/);
  assert.match(SCRIPT, /language: TEXT\.lang,/);
  assert.match(SCRIPT, /language: 'ro' \| 'en';/);
  // Bundle-ul nu importa JSON-urile de limba (ar duce ambele limbi in pagina).
  // (importurile din bundle sunt indentate; cel din frontmatter, pentru t(), e la coloana 0)
  const bundleImports = SCRIPT.match(/^ {2}import .*$/gm) ?? [];
  assert.ok(bundleImports.length >= 2, 'importurile din script nu au fost gasite');
  assert.ok(!bundleImports.some((line) => /i18n/.test(line)), 'scriptul din browser nu importa i18n');
  // JSON-ul de texte nu e cod executabil (CSP script-src 'self').
  assert.match(SCRIPT, /type="application\/json" id="form-texts"/);
  assert.match(SCRIPT, /replace\(\/<\/g, '\\\\u003c'\)/);
});

test('focus de tastatura vizibil pe .form-input (contur 2px accent, nu doar linia de jos)', () => {
  const rule = MARKUP.match(/\.form-input:focus-visible\s*\{([^}]*)\}/);
  assert.ok(rule, 'lipseste .form-input:focus-visible');
  assert.match(rule[1], /outline:\s*2px solid #00E676/);
  assert.match(rule[1], /outline-offset:\s*2px/);
  const base = MARKUP.match(/\n  \.form-input\s*\{([^}]*)\}/)[1];
  assert.match(base, /outline:\s*none/, 'aspectul in repaus ramane neschimbat');
});

test('Turnstile error-callback: respinge cu turnstileFailure(code), logheaza doar codul, intoarce true', () => {
  const cb = SCRIPT.match(/'error-callback': \(code\) => \{([\s\S]*?)\n          \},/);
  assert.ok(cb, 'error-callback lipseste');
  assert.match(cb[1], /const failure = turnstileFailure\(code\)/);
  assert.match(cb[1], /console\.error\('Turnstile error code:', failure\.code\)/);
  assert.match(cb[1], /pending\?\.reject\(failure\)/);
  assert.match(cb[1], /return true;/);
  assert.ok(!/new Error\(/.test(cb[1]), 'fara Error simplu (ar ajunge in ramura technical)');
});

test('Turnstile before-interactive-callback: scrollIntoView centrat, auto cu prefers-reduced-motion; statusul e deasupra butonului', () => {
  const cb = SCRIPT.match(/'before-interactive-callback': \(\) => \{([\s\S]*?)\n          \},/);
  assert.ok(cb, 'before-interactive-callback lipseste');
  assert.match(cb[1], /matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches/);
  assert.match(cb[1], /box\.scrollIntoView\(\{ block: 'center', behavior: reduce \? 'auto' : 'smooth' \}\)/);
  assert.ok(MARKUP.indexOf('id="form-status"') < MARKUP.indexOf('id="submit-btn"'), 'statusul trebuie sa fie deasupra butonului');
  assert.ok(MARKUP.indexOf('id="form-status"') > MARKUP.indexOf('id="turnstile-box"'));
  assert.match(MARKUP, /<p id="form-status"[^>]*role="status"[^>]*aria-live="polite"/);
});

test('Turnstile timeout-callback si unsupported-callback: aceeasi cale ca error-callback (captcha_unavailable)', () => {
  for (const [name, reason, returnsTrue] of [['timeout-callback', 'timeout', false], ['unsupported-callback', 'unsupported', true]]) {
    const cb = SCRIPT.match(new RegExp(`'${name}': \\(\\) => \\{([\\s\\S]*?)\\n          \\},`));
    assert.ok(cb, `${name} lipseste`);
    assert.match(cb[1], new RegExp(`pending\\?\\.reject\\(turnstileFailure\\('${reason}'\\)\\)`));
    assert.equal(/return true;/.test(cb[1]), returnsTrue, name);
    assert.ok(!/new Error\(/.test(cb[1]), name);
  }
  assert.match(SCRIPT, /'timeout-callback': \(\) => void;/);
  assert.match(SCRIPT, /'unsupported-callback': \(\) => boolean;/);
});

test('form.errorCaptcha: textele exacte RO si EN (apostrof tipografic), cu {mail} {tel} {wa} in ambele limbi', () => {
  assert.equal(RO['form.errorCaptcha'], 'Verificarea anti-spam nu a reușit. Încearcă din nou sau scrie-ne la {mail} ori sună-ne la {tel} / {wa}.');
  assert.equal(EN_DICT['form.errorCaptcha'], 'The anti-spam check didn’t go through. Please try again, or email us at {mail}, call us at {tel}, or message us on {wa}.');
  for (const dict of [RO, EN_DICT]) {
    for (const marker of ['{mail}', '{tel}', '{wa}']) assert.equal(dict['form.errorCaptcha'].split(marker).length - 1, 1, marker);
  }
});
