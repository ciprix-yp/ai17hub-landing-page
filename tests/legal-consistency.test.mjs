import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONSENT_VERSION } from '../server/lead.js';
import { DATA_PUBLICARII } from '../src/lib/firm.js';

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
const D1_ACTIVE = /^[ \t]*\[\[d1_databases\]\]/m;
const LEGAL_CLAIMS_NO_D1 = [/nu salvează datele într-o bază de date/, /nu salvăm adresa IP/, /nu trimitem automat un email de confirmare/];
const d1ConflictsWithPolicy = (wrangler, policy) => D1_ACTIVE.test(wrangler) && LEGAL_CLAIMS_NO_D1.some((claim) => claim.test(policy));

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
