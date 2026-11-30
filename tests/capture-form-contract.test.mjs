import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLead } from '../server/lead.js';

// Contractul dintre server/lead.js si scriptul din CaptureForm.astro, plus cazurile limita ale variantei fara
// cheie Turnstile. Fara browser: sursa componentei se citeste ca text. Testele care ruleaza build-ul real sunt in
// capture-form.test.mjs: doua build-uri paralele (fisiere de test diferite) se calca pe cache-ul Astro.
const SOURCE = readFileSync(new URL('../src/components/CaptureForm.astro', import.meta.url), 'utf8');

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

test('mesajele de eroare se construiesc fara innerHTML; mailto doar spre adresa oficiala', () => {
  const code = SOURCE.replace(/\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(code), 'DOM construit prin createElement/textContent');
  const mails = [...SOURCE.matchAll(/const (?:EMAIL|MAIL) = '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(mails, ['office@ai17hub.ro', 'office@ai17hub.ro']);
});

test('429 „rate” are ramura proprie, cu mailto; alt 429 (fara JSON) cade pe mesajul tehnic', () => {
  assert.match(SOURCE, /res\.status === 429 && code === 'rate'/);
  assert.match(SOURCE, /RATE_ERROR[^]*?\{ mail: MAIL \}/);
  // Codul necunoscut nu poate fi mapat prin prototip (Object.hasOwn, nu `in` / acces direct).
  assert.match(SOURCE, /Object\.hasOwn\(FIELD_MESSAGES, code\)/);
});

test('succes doar cu 2xx si corp JSON cu ok === true; un 200 fara ok:true duce la mesajul tehnic', () => {
  const code = SOURCE.replace(/\/\/.*$/gm, '');
  // Corpul se citeste o data, tolerant (fara JSON => null), iar succesul cere ok === true.
  assert.match(code, /res\.json\(\)\.catch\(\(\) => null\)/);
  assert.match(code, /if \(body\?\.ok !== true\) throw new Error/);
  // Ordinea: verificarea ok:true vine inaintea starii de succes (ascunderea formularului).
  const check = code.indexOf('body?.ok !== true');
  const success = code.indexOf("form.style.display = 'none'");
  assert.ok(check > 0 && success > check, 'ok:true trebuie verificat inainte sa se afiseze succesul');
  // Nu exista nicio alta cale spre succes.
  assert.equal(code.split("form.style.display = 'none'").length - 1, 1);
  assert.equal(code.split("successDiv.classList.remove('hidden')").length - 1, 1);
  // throw-ul e in try/catch-ul care afiseaza TECHNICAL_ERROR.
  assert.match(code, /catch \(err\) \{[\s\S]{0,200}showError\(TECHNICAL_ERROR\)/);
});

test('fetch spre /api/lead are redirect: "error" (un 301/302 pe POST nu devine succes)', () => {
  const call = SOURCE.match(/fetch\('\/api\/lead',\s*\{[\s\S]*?body: JSON\.stringify/);
  assert.ok(call, 'apelul fetch lipseste');
  assert.match(call[0], /redirect: 'error'/);
});

test('starea de succes nu promite un email de confirmare catre vizitator', () => {
  const block = SOURCE.match(/<div id="form-success"[\s\S]*?<\/div>\s*<\/Fragment>/);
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
