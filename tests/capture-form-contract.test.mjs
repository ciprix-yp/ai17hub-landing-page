import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLead } from '../server/lead.js';

// Contractul dintre server/lead.js si scriptul din CaptureForm.astro, plus cazurile limita ale variantei fara
// cheie Turnstile. Fara browser: sursa componentei se citeste ca text, iar build-ul real se ruleaza ca in
// capture-form.test.mjs (valoarea din mediul procesului, chiar si goala, bate orice .env local).
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ASTRO = join(ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
const SOURCE = readFileSync(new URL('../src/components/CaptureForm.astro', import.meta.url), 'utf8');

function buildHome(key) {
  const out = mkdtempSync(join(tmpdir(), 'ai17-contract-'));
  try {
    const env = { ...process.env, PUBLIC_TURNSTILE_SITE_KEY: key };
    delete env.CF_PAGES;
    delete env.CF_PAGES_BRANCH;
    const r = spawnSync(process.execPath, [ASTRO, 'build', '--outDir', out], { cwd: ROOT, env, encoding: 'utf8' });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    return readFileSync(join(out, 'index.html'), 'utf8');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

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

test('cheie doar din spatii: tratata ca lipsa (fara formular, cu bloc de contact), la fel ca in garda', { timeout: 300_000 }, () => {
  const html = buildHome('   ');
  assert.ok(!html.includes('id="capture-form"'));
  assert.ok(html.includes('id="direct-contact"'));
});

test('varianta fara cheie: linkurile de contact au forma corecta, fara href="#" si fara scriptul Turnstile in markup', { timeout: 300_000 }, () => {
  const html = buildHome('');
  const block = html.slice(html.indexOf('id="direct-contact"'), html.indexOf('</section>', html.indexOf('id="direct-contact"')));
  const hrefs = [...block.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(hrefs.length, 3);
  assert.equal(hrefs[0], 'mailto:office@ai17hub.ro');
  assert.equal(hrefs[1], 'tel:+40746123553');
  assert.match(hrefs[2], /^https:\/\/wa\.me\/40746123553\?text=[^\s"]+$/);
  // linkul WhatsApp se deschide in tab nou, fara window.opener
  assert.match(block, /target="_blank"\s+rel="noopener noreferrer"/);
  assert.ok(!/href="#"/.test(html));
  assert.ok(!html.includes('challenges.cloudflare.com'), 'nicio referinta Turnstile in HTML fara cheie');
  assert.ok(!html.includes('id="turnstile-box"'));
});
