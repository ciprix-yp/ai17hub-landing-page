import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLead } from '../server/lead.js';
import { FIELD_CODES } from '../src/lib/lead-form.js';

// Contractul dintre server/lead.js si scriptul din CaptureForm.astro, plus cazurile limita ale variantei fara
// cheie Turnstile. Fara browser: sursa componentei se citeste ca text. Testele care ruleaza build-ul real sunt in
// capture-form.test.mjs: doua build-uri paralele (fisiere de test diferite) se calca pe cache-ul Astro.
const MARKUP = readFileSync(new URL('../src/components/CaptureForm.astro', import.meta.url), 'utf8');
const SCRIPT = readFileSync(new URL('../src/components/CaptureFormScript.astro', import.meta.url), 'utf8');
const LIB = readFileSync(new URL('../src/lib/lead-form.js', import.meta.url), 'utf8');
// Markup + script impreuna, pentru verificarile care nu depind de fisier.
const SOURCE = `${MARKUP}\n${SCRIPT}`;

/** Cheile obiectului `const <name>: Record<string, string> = { ... }` din scriptul componentei. */
function recordKeys(name) {
  const patterns = {
    FIELD_MESSAGES: /const FIELD_MESSAGES[^=]*=\s*\{([^}]*)\}/,
    FIELD_IDS: /const FIELD_IDS[^=]*=\s*\{([^}]*)\}/,
  };
  const m = SOURCE.match(patterns[name]);
  assert.ok(m, `${name} lipseste din CaptureForm.astro`);
  return [...m[1].matchAll(/(\w+)\s*:\s*'/g)].map((x) => x[1]);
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
  assert.deepEqual(ids.sort(), ['email', 'gdpr', 'name']);
  assert.match(SOURCE, /code === 'interest'[\s\S]{0,120}input\[name="interest"\]/);
  // Fiecare id folosit pentru focus exista in markup.
  for (const id of ['field-name', 'field-email', 'field-gdpr']) assert.ok(SOURCE.includes(`id="${id}"`), id);
});

test('a11y si scroll: aria-invalid pe radiogroup (nu pe radio), scroll-margin pe #form-error, un singur <script> Turnstile', () => {
  assert.match(MARKUP, /role="radiogroup" aria-labelledby="interest-legend"/);
  assert.match(MARKUP, /id="interest-legend"/);
  assert.ok(!/role="group"/.test(MARKUP), 'radio-urile sunt in radiogroup');
  assert.match(SCRIPT, /field\.closest\('\[role="radiogroup"\]'\) \?\? field/);
  assert.match(MARKUP, /id="form-error"[^>]*scroll-margin-top: 96px/);
  // La esec/timeout scriptul vechi se scoate inainte de reincercare, cu handlerele anulate.
  assert.match(SCRIPT, /script\.onload = null;\s*script\.onerror = null;\s*script\.remove\(\);\s*turnstileLoading = null/);
});

test('butonul de trimitere: fara aria-label, etichetele de stare cu caracterul … (U+2026)', () => {
  const button = SOURCE.match(/<button\s[^>]*id="submit-btn"[^>]*>/);
  assert.ok(button, 'butonul #submit-btn lipseste');
  assert.ok(!/aria-label/.test(button[0]), 'aria-label ar putea diferi de textul vizibil');
  assert.match(SOURCE, /SUBMITTING_LABEL = 'Trimitere…'/);
  assert.ok(!/Trimitere\.\.\./.test(SOURCE), 'trei puncte in loc de …');
  // Eticheta de repaus din script e identica cu textul din markup (se restaureaza dupa eroare).
  const label = SOURCE.match(/SUBMIT_LABEL = '([^']+)'/)[1];
  assert.ok(SOURCE.includes(`>\n          ${label}\n        </button>`), 'textul din buton difera de SUBMIT_LABEL');
});

test('mesajele de eroare se construiesc fara innerHTML; emailul vine dintr-o singura sursa (frontmatter)', () => {
  const code = SOURCE.replace(/\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(code), 'DOM construit prin createElement/textContent');
  const mails = [...SOURCE.matchAll(/const (?:EMAIL|MAIL) = '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(mails, ['office@ai17hub.ro'], 'adresa oficiala e definita o singura data');
  assert.match(SCRIPT, /const MAIL = errorDiv\.dataset\.mail/);
});

test('codurile de camp din modul coincid cu mesajele din componenta; 429 „rate” are mesaj propriu cu mailto', () => {
  assert.deepEqual([...FIELD_CODES].sort(), recordKeys('FIELD_MESSAGES').sort());
  assert.match(SCRIPT, /case 'rate':\s*showError\(RATE_ERROR\)/);
  assert.match(SCRIPT, /RATE_ERROR[^]*?\{ mail: MAIL \}/);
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
  assert.match(SCRIPT, /previewNothingSent: 'TEST: nimic nu a fost trimis\.'/);
  assert.match(LIB, /allowSimulated = false/);
});

test('fetch spre /api/lead are redirect: "error" si semnal de timeout (un 301/302 pe POST nu devine succes)', () => {
  const call = LIB.match(/fetchFn\('\/api\/lead',\s*\{[\s\S]*?body: JSON\.stringify/);
  assert.ok(call, 'apelul fetch lipseste');
  assert.match(call[0], /redirect: 'error'/);
  assert.match(call[0], /signal: controller\.signal/);
});

test('starea de succes nu promite un email de confirmare catre vizitator', () => {
  const block = SOURCE.match(/<div id="form-success"[\s\S]*?<\/div>\s*<CaptureFormScript \/>/);
  assert.ok(block, 'starea de succes lipseste');
  const text = block[0].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  assert.match(text, /Am primit datele tale\. Te contactăm în maxim 48 de ore, de la office@ai17hub\.ro\./);
  assert.ok(!/(ți-am trimis|am trimis|vei primi|primești) (un )?(email|mesaj|confirmare)/i.test(text), text);
});

test('eroarea tehnica are mailto, tel: si WhatsApp (valorile vin din frontmatter, prin data-*)', () => {
  const tech = SOURCE.match(/const TECHNICAL_ERROR: Message = \[([\s\S]*?)\];/);
  assert.ok(tech, 'TECHNICAL_ERROR lipseste');
  assert.match(tech[1], /\{ mail: MAIL \}/);
  assert.match(tech[1], /href: `tel:\$\{PHONE_TEL\}`/);
  assert.match(tech[1], /href: WA_URL/);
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
  assert.ok(!/challenges\.cloudflare\.com/.test(MARKUP), 'nicio referință în markup (script src/preload)');
});

test('stare de așteptare: regiune role="status" aria-live="polite" în markup; textele noi grupate în TEXT', () => {
  assert.match(MARKUP, /<p id="form-status"[^>]*role="status"[^>]*aria-live="polite"/);
  const text = SCRIPT.match(/const TEXT = \{([\s\S]*?)\};/);
  assert.ok(text, 'obiectul TEXT lipsește');
  assert.match(text[1], /antiSpamChecking: 'Verificare anti-spam…'/);
  assert.match(text[1], /Verificarea anti-spam nu s-a putut încărca\. Scrie-ne la /);
  assert.match(SCRIPT, /case 'captcha_unavailable':[\s\S]{0,160}showError\(CAPTCHA_UNAVAILABLE\)/);
  const msg = SCRIPT.match(/const CAPTCHA_UNAVAILABLE: Message = \[([\s\S]*?)\];/);
  assert.ok(msg, 'CAPTCHA_UNAVAILABLE lipsește');
  assert.match(msg[1], /\{ mail: MAIL \}/);
  assert.match(msg[1], /href: `tel:\$\{PHONE_TEL\}`/);
  assert.match(msg[1], /href: WA_URL/);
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
  const link = MARKUP.match(/<a href="\/legal\/confidentialitate"[^>]*>/);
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
