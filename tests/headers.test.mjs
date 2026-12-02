// Garda pentru public/_headers: blocul `/*` (paginile publice) ramane neschimbat, iar editorul CMS (/admin/*)
// primeste propriul CSP + COOP, fara unsafe-eval si fara joker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const TEXT = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');

/** Blocuri: { path, rules: [[nume, valoare]] }, in ordinea din fisier; `! Nume` => [nume, null] (detasare). */
function parse(text) {
  const blocks = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!line.startsWith(' ')) {
      blocks.push({ path: line.trim(), rules: [] });
      continue;
    }
    const rule = line.trim();
    if (rule.startsWith('!')) blocks.at(-1).rules.push([rule.slice(1).trim(), null]);
    else blocks.at(-1).rules.push([rule.slice(0, rule.indexOf(':')), rule.slice(rule.indexOf(':') + 1).trim()]);
  }
  return blocks;
}
const blocks = parse(TEXT);
const block = (path) => blocks.find((b) => b.path === path);
const values = (b, name) => b.rules.filter(([n, v]) => n === name && v !== null).map(([, v]) => v);

// Valoarea de dinaintea editorului CMS, hardcodata ca garda de regresie.
const PUBLIC_RULES = [
  ['X-Frame-Options', 'DENY'],
  ['X-Content-Type-Options', 'nosniff'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
  ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  [
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; img-src 'self' data:; font-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'; upgrade-insecure-requests",
  ],
];

test('blocul /* ramane exact cel de pana acum', () => {
  assert.deepEqual(block('/*').rules, PUBLIC_RULES);
});

test('/_astro/* ramane cache imutabil', () => {
  assert.deepEqual(block('/_astro/*').rules, [['Cache-Control', 'public, max-age=31536000, immutable']]);
});

test('ordinea: /* inaintea lui /admin/* (detasarea cere sa vina dupa)', () => {
  const paths = blocks.map((b) => b.path);
  assert.ok(paths.indexOf('/*') >= 0 && paths.indexOf('/*') < paths.indexOf('/admin/*'));
  assert.deepEqual(paths, ['/*', '/_astro/*', '/admin/*', '/api/cms/*']);
});

test('/admin/*: detaseaza CSP si COOP, apoi COOP allow-popups si CSP-ul editorului', () => {
  const rules = block('/admin/*').rules;
  assert.deepEqual(rules.slice(0, 2), [['Content-Security-Policy', null], ['Cross-Origin-Opener-Policy', null]]);
  assert.deepEqual(values(block('/admin/*'), 'Cross-Origin-Opener-Policy'), ['same-origin-allow-popups']);
  assert.equal(values(block('/admin/*'), 'Content-Security-Policy').length, 1);
  assert.ok(!rules.some(([n]) => n === 'X-Frame-Options'), 'X-Frame-Options ramane DENY din /*');
});

test("/admin/*: CSP strict — 'unsafe-inline' doar la style-src, fara unsafe-eval, fara *, fara localhost", () => {
  const csp = values(block('/admin/*'), 'Content-Security-Policy')[0];
  const directives = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...rest]) => [name, rest.join(' ')]));
  assert.equal(directives['default-src'], "'none'");
  assert.equal(directives['script-src'], "'self'");
  assert.equal(directives['style-src'], "'self' 'unsafe-inline'");
  assert.equal(directives['connect-src'], "'self' https://api.github.com");
  assert.equal(directives['frame-ancestors'], "'none'");
  assert.equal(directives['object-src'], "'none'");
  for (const [name, value] of Object.entries(directives)) {
    if (name !== 'style-src') assert.ok(!value.includes('unsafe-inline'), `${name}: unsafe-inline`);
  }
  assert.ok(!csp.includes('unsafe-eval'));
  assert.ok(!/(^|\s)\*(\s|;|$)/.test(csp), 'joker');
  assert.ok(!/localhost|127\.0\.0\.1|8081/.test(csp));
  assert.ok(!/http:\/\//.test(csp));
});

test('avatarul GitHub: in img-src din /admin/*, nu in CSP-ul public', () => {
  const img = (csp) => csp.split(';').map((d) => d.trim().split(/\s+/)).find(([name]) => name === 'img-src').slice(1);
  const admin = img(values(block('/admin/*'), 'Content-Security-Policy')[0]);
  assert.deepEqual(admin, ["'self'", 'data:', 'blob:', 'https://avatars.githubusercontent.com']);
  // Fara substring pe URL: se compara surse intregi (split pe spatii) din toate directivele.
  const AVATAR_HOST = 'avatars.githubusercontent.com';
  for (const b of blocks.filter((x) => x.path !== '/admin/*')) {
    for (const csp of values(b, 'Content-Security-Policy')) {
      const sources = csp.split(/[;\s]+/).filter(Boolean);
      for (const source of sources) {
        let hostname = null;
        try {
          hostname = new URL(source).hostname;
        } catch {
          // 'self', data:, *, nume de directive: nu sunt URL-uri
        }
        assert.notEqual(hostname, AVATAR_HOST, `${b.path}: ${source}`);
      }
    }
  }
});

test('/api/cms/*: no-store', () => {
  assert.deepEqual(block('/api/cms/*').rules, [['Cache-Control', 'no-store']]);
});
