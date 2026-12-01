import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONSENT_VERSION } from '../server/lead.js';
import { DATA_PUBLICARII } from '../src/lib/firm.js';
import { PRIVACY_EN } from '../src/i18n/legal.en.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8');

test('CONSENT_VERSION e în pas cu DATA_PUBLICARII din src/lib/firm.js', () => {
  assert.equal(CONSENT_VERSION, `confidentialitate-${DATA_PUBLICARII}`);
});

// Plasa shift-left: serverul nu are voie să scrie date personale în log (Cloudflare păstrează logurile).
// Se verifică textul fiecărui apel console.*: din argumente se scot literalele de text (rămân expresiile
// din ${...} și variabilele) și se caută identificatori de date personale.
const PERSONAL = /(?<![.\w])(name|email|ip|company|phone|body|payload)\b|\b(lead|data|body)\.\w+/;
// Excepții explicite (linie exactă a apelului, fără indentare): `name` de aici e numele erorii Resend, nu al persoanei.
const ALLOWED = new Set([
  "console.error(['lead: Resend', kind, 'a raspuns', response.status, name].filter(Boolean).join(' '));",
]);

function consoleCalls(src) {
  const calls = [];
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!/\bconsole\.(log|info|warn|error|debug)\(/.test(lines[i])) continue;
    // apelul poate continua pe mai multe linii: până la prima linie care se termină cu ');'
    let text = lines[i].trim();
    let j = i;
    while (!/\);\s*$/.test(text) && j < lines.length - 1) text += ' ' + lines[++j].trim();
    calls.push({ line: i + 1, text });
  }
  return calls;
}

function expressionsOnly(call) {
  const inner = call.slice(call.indexOf('(') + 1);
  const exprs = [];
  // conținutul ${...} din template-uri
  for (const m of inner.matchAll(/\$\{([^}]*)\}/g)) exprs.push(m[1]);
  // restul: fără template-uri și fără literale '...'
  const rest = inner
    .replace(/`(?:\\.|[^`\\])*`/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, ' ');
  exprs.push(rest);
  return exprs.join(' ');
}

for (const file of ['server/lead.js', 'functions/api/lead.js']) {
  test(`${file}: niciun console.* cu variabile de date personale`, () => {
    const calls = consoleCalls(read(file));
    for (const c of calls) {
      if (ALLOWED.has(c.text)) continue;
      assert.ok(!PERSONAL.test(expressionsOnly(c.text)), `${file}:${c.line} loghează posibile date personale: ${c.text}`);
    }
  });
}

test('plasa de log: detectează un apel cu date personale (autotest)', () => {
  const bad = consoleCalls("console.log(`lead ${lead.email}`);\nconsole.warn('x', ip);\n");
  assert.equal(bad.length, 2);
  assert.ok(bad.every((c) => PERSONAL.test(expressionsOnly(c.text))));
  const ok = consoleCalls("console.error('lead: Resend a esuat pentru email', err);\n");
  assert.ok(!PERSONAL.test(expressionsOnly(ok[0].text)));
});

// D1 activat = se salveaza date personale (inclusiv cheia IP) si pleaca email de confirmare: textele legale de azi
// spun contrariul. Plasa: nu se poate activa binding-ul fara sa se rescrie politica.
// Orice binding D1 necomentat: [[d1_databases]] de top, [[env.<nume>.d1_databases]] (ex. production) sau forma inline.
const D1_ACTIVE = /^[ \t]*(?:\[\[\s*(?:[\w.-]+\.)?d1_databases\s*\]\]|(?:[\w.-]+\.)?d1_databases\s*=)/m;
// (Emailul de confirmare nu mai e aici: de la 02.12.2026 pleaca si fara D1, iar politica il declara.)
const LEGAL_CLAIMS_NO_D1 = [/nu salvează datele într-o bază de date/, /nu salvăm adresa IP/];
// Aceleași afirmații în politica EN (src/i18n/legal.en.js).
const LEGAL_CLAIMS_NO_D1_EN = [/does not save the data in a database/, /We do not store your IP address/];

test('politica declara emailul de confirmare (RO si EN) si nu mai spune ca nu se trimite', () => {
  const ro = read('src/pages/legal/confidentialitate.astro').replace(/\s+/g, ' ');
  const en = flatten(PRIVACY_EN).replace(/\s+/g, ' ');
  assert.ok(!/nu trimitem automat un email de confirmare/.test(ro));
  assert.ok(!/we do not automatically send a confirmation email/.test(en));
  assert.match(ro, /îți trimitem automat un singur email de confirmare la adresa din formular, tot prin Resend\. Nu îl folosim pentru marketing și trimitem cel mult unul la 24 de ore/);
  assert.match(en, /we automatically send you a single confirmation email at the address in the form, also through Resend\. We do not use it for marketing, and we send at most one every 24 hours/);
  // cheia de idempotenta (hash) pastrata 24 h de Resend e declarata
  assert.match(ro, /cheie derivată din adresa ta \(un cod hash/);
  assert.match(en, /key derived from your address \(a hash/);
});
const flatten = (doc) => doc.sections.flatMap((section) => [section.heading, ...section.blocks.flat()]).join('\n');
const d1ConflictsWithPolicy = (wrangler, policy, claims = LEGAL_CLAIMS_NO_D1) => D1_ACTIVE.test(wrangler) && claims.some((claim) => claim.test(policy));

test('D1 activ în wrangler.toml cât timp politica spune că nu salvăm date / IP / nu confirmăm', () => {
  const wrangler = read('wrangler.toml');
  const policy = read('src/pages/legal/confidentialitate.astro');
  // Frazele-cheie trebuie să existe încă, altfel plasa ar tăcea fără rost.
  for (const claim of LEGAL_CLAIMS_NO_D1) assert.match(policy, claim, `fraza ${claim} nu mai e în politică: actualizează testul`);
  assert.ok(
    !d1ConflictsWithPolicy(wrangler, policy),
    'activarea D1 cere politică nouă și versiune nouă de consimțământ (wrangler.toml are [[d1_databases]] activ, iar confidentialitate.astro spune că datele nu se salvează)',
  );
});

test('detecția D1: blocul comentat nu contează, cel decomentat contra politicii pică', () => {
  const policy = 'Site-ul nu salvează datele într-o bază de date.';
  assert.equal(d1ConflictsWithPolicy('# [[d1_databases]]\n# binding = "X"', policy), false);
  assert.equal(d1ConflictsWithPolicy('name = "x"\n[[d1_databases]]\nbinding = "LEADS_DB"', policy), true);
  assert.equal(d1ConflictsWithPolicy('[[d1_databases]]', 'politică rescrisă, fără frazele vechi'), false);
});

test('D1 activ în wrangler.toml (orice secțiune) cât timp politica EN spune că nu salvăm date / IP / nu confirmăm', () => {
  const wrangler = read('wrangler.toml');
  const policy = flatten(PRIVACY_EN);
  for (const claim of LEGAL_CLAIMS_NO_D1_EN) assert.match(policy, claim, `fraza ${claim} nu mai e în politica EN: actualizează testul`);
  assert.ok(
    !d1ConflictsWithPolicy(wrangler, policy, LEGAL_CLAIMS_NO_D1_EN),
    'activarea D1 cere politică nouă (și EN) și versiune nouă de consimțământ',
  );
});

test('detecția D1: prinde și [[env.production.d1_databases]], forma inline și spațiile; comentariile nu contează', () => {
  const policy = 'Site-ul nu salvează datele într-o bază de date.';
  const policyEn = 'The website does not save the data in a database.';
  for (const toml of ['[[env.production.d1_databases]]\nbinding = "X"', '  [[ d1_databases ]]', 'd1_databases = [{ binding = "X" }]', '[env.production]\n[[env.production.d1_databases]]']) {
    assert.equal(d1ConflictsWithPolicy(toml, policy), true, toml);
    assert.equal(d1ConflictsWithPolicy(toml, policyEn, LEGAL_CLAIMS_NO_D1_EN), true, toml);
  }
  for (const toml of ['# [[env.production.d1_databases]]', '# d1_databases = []', 'name = "d1_databases_doc"']) {
    assert.equal(d1ConflictsWithPolicy(toml, policy), false, toml);
  }
  assert.equal(d1ConflictsWithPolicy('[[d1_databases]]', 'rescrisă', LEGAL_CLAIMS_NO_D1_EN), false);
});
