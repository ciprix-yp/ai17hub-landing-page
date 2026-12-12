// Mediul se decide dupa hostul cererii: productie (ai17hub.ro, www) strict, restul = preview care nu trimite email.
// Fara D1 si fara retea: fetch fals. La orice 403 / 500 de configurare nu exista NICIUN apel extern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleLead, isSameOrigin } from '../server/lead.js';

const NOW = new Date('2026-11-25T10:00:00.000Z');
// Secretul de test Turnstile, construit la rulare (forma `[123]x0+AA`): nicio cheie literala in repo.
const TEST_SECRET = `1x${'0'.repeat(30)}AA`;
const REAL_SECRET = 'secret-real-de-productie';
const PAGES_PREVIEW = 'branch.ai17hub-landing-page.pages.dev';

const body = () => ({ name: 'Ion Popescu', email: 'ion@firmata.ro', interest: 'incubare', gdpr: true, turnstileToken: 'tok' });

const hostOf = (url) => new URL(String(url)).hostname;

function fakeFetch(captcha) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    if (hostOf(url) === 'challenges.cloudflare.com') return new Response(JSON.stringify(captcha), { status: 200 });
    if (hostOf(url) === 'api.resend.com') return new Response('{}', { status: 200 });
    throw new Error(`fetch neasteptat: ${url}`);
  };
  fn.calls = calls;
  return fn;
}

/** Cerere POST spre `base` (ex. https://ai17hub.ro); Origin implicit = originea cererii. */
const req = (base, { origin = base, payload = body() } = {}) => {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' };
  if (origin !== null) headers.Origin = origin;
  return new Request(`${base}/api/lead`, { method: 'POST', headers, body: JSON.stringify(payload) });
};

async function call(request, { env = {}, captcha = { success: true, hostname: 'ai17hub.ro' } } = {}) {
  const fetchFn = fakeFetch(captcha);
  const res = await handleLead(request, { TURNSTILE_SECRET_KEY: REAL_SECRET, RESEND_API_KEY: 'k', ...env }, { fetchFn, now: () => NOW, randomId: () => 'id-1' });
  const json = await res.json();
  const resend = fetchFn.calls.filter((c) => hostOf(c.url) === 'api.resend.com');
  const verify = fetchFn.calls.filter((c) => hostOf(c.url) === 'challenges.cloudflare.com');
  return { res, json, calls: fetchFn.calls, resend, verify };
}

const quiet = async (fn) => {
  const { error, warn, log } = console;
  console.error = console.warn = console.log = () => {};
  try {
    return await fn();
  } finally {
    Object.assign(console, { error, warn, log });
  }
};

const ORIGIN_ERROR = { ok: false, error: 'origin' };

test('productie: ai17hub.ro + secret real + hostname ai17hub.ro => 200 {ok:true} fara simulated, un apel Resend', async () => {
  const r = await quiet(() => call(req('https://ai17hub.ro')));
  assert.equal(r.res.status, 200);
  assert.deepEqual(r.json, { ok: true });
  assert.ok(!('simulated' in r.json));
  assert.equal(r.resend.length, 1);
  assert.equal(r.verify.length, 1);
});

test('productie: www.ai17hub.ro cu hostname www => 200 {ok:true}', async () => {
  const r = await quiet(() => call(req('https://www.ai17hub.ro'), { captcha: { success: true, hostname: 'www.ai17hub.ro' } }));
  assert.equal(r.res.status, 200);
  assert.deepEqual(r.json, { ok: true });
  assert.equal(r.resend.length, 1);
});

test('productie: hostname Turnstile gresit (www pe apex, x.pages.dev, evil, example.com, lipsa) => 403 captcha, fara email', async () => {
  const cases = [
    ['https://ai17hub.ro', 'www.ai17hub.ro'],
    ['https://www.ai17hub.ro', 'ai17hub.ro'],
    ['https://ai17hub.ro', 'x.pages.dev'],
    ['https://ai17hub.ro', 'evil.example'],
    ['https://ai17hub.ro', 'example.com'],
    ['https://ai17hub.ro', undefined],
  ];
  for (const [base, hostname] of cases) {
    const r = await quiet(() => call(req(base), { captcha: { success: true, ...(hostname ? { hostname } : {}) } }));
    assert.equal(r.res.status, 403, `${base} / ${hostname}`);
    assert.deepEqual(r.json, { ok: false, error: 'captcha' });
    assert.equal(r.resend.length, 0);
  }
});

test('productie: secret de test => 500 server, fara siteverify si fara email', async () => {
  for (const secret of [TEST_SECRET, `2x${'0'.repeat(30)}AA`, `3x${'0'.repeat(30)}AA`]) {
    const r = await quiet(() => call(req('https://ai17hub.ro'), { env: { TURNSTILE_SECRET_KEY: secret } }));
    assert.equal(r.res.status, 500);
    assert.deepEqual(r.json, { ok: false, error: 'server' });
    assert.equal(r.calls.length, 0);
  }
});

test('productie: result_with_testing_key => 403 captcha', async () => {
  const r = await quiet(() => call(req('https://ai17hub.ro'), { captcha: { success: true, hostname: 'ai17hub.ro', metadata: { result_with_testing_key: true } } }));
  assert.equal(r.res.status, 403);
  assert.deepEqual(r.json, { ok: false, error: 'captcha' });
  assert.equal(r.resend.length, 0);
});

test('productie fara RESEND_API_KEY (lipsa sau gol) => 500 inainte de siteverify', async () => {
  for (const key of [undefined, '']) {
    const r = await quiet(() => call(req('https://ai17hub.ro'), { env: { RESEND_API_KEY: key } }));
    assert.equal(r.res.status, 500);
    assert.deepEqual(r.json, { ok: false, error: 'server' });
    assert.equal(r.calls.length, 0);
  }
});

test('productie fara secret Turnstile => 500, fara apeluri', async () => {
  const r = await quiet(() => call(req('https://ai17hub.ro'), { env: { TURNSTILE_SECRET_KEY: undefined } }));
  assert.equal(r.res.status, 500);
  assert.equal(r.calls.length, 0);
});

test('hosturi si Origin gresite => 403 origin, zero apeluri externe', async () => {
  const cases = [
    // productie: Origin / host
    [req('https://ai17hub.ro', { origin: 'https://www.evil.ro' })],
    [req('https://ai17hub.ro', { origin: 'http://ai17hub.ro' })],
    [req('https://ai17hub.ro', { origin: null })],
    [req('https://ai17hub.ro', { origin: 'https://ai17hub.ro.' })],
    [req('https://ai17hub.ro:8443', { origin: 'https://ai17hub.ro:8443' })],
    [req('http://ai17hub.ro', { origin: 'http://ai17hub.ro' })],
    [req('https://ai17hub.ro.')],
    // preview: host nepermis
    [req('https://ai17hub-landing-page.pages.dev')],
    [req('https://evil-ai17hub-landing-page.pages.dev')],
    [req('https://x.ai17hub-landing-page.pages.dev.evil.ro')],
    [req('https://a.b.ai17hub-landing-page.pages.dev')],
    [req('https://evil.example')],
    [req('http://branch.ai17hub-landing-page.pages.dev')],
    [req(`https://${PAGES_PREVIEW}:8443`)],
    // preview: Origin diferit de originea cererii
    [req(`https://${PAGES_PREVIEW}`, { origin: 'https://ai17hub.ro' })],
    [req('http://localhost:8788', { origin: 'http://localhost:4321' })],
    [req('http://localhost:8788', { origin: null })],
  ];
  for (const [request] of cases) {
    const r = await quiet(() => call(request, { env: { TURNSTILE_SECRET_KEY: TEST_SECRET } }));
    assert.equal(r.res.status, 403, `${request.url} / ${request.headers.get('Origin')}`);
    assert.deepEqual(r.json, ORIGIN_ERROR);
    assert.equal(r.calls.length, 0);
  }
});

test('preview (pages.dev, localhost, 127.0.0.1, [::1]) + secret de test + example.com => 200 simulated, ZERO Resend chiar cu RESEND_API_KEY', async () => {
  const bases = [`https://${PAGES_PREVIEW}`, 'http://localhost:8788', 'https://localhost:8788', 'http://127.0.0.1:4321', 'http://[::1]:8788'];
  for (const base of bases) {
    const r = await quiet(() =>
      call(req(base), { env: { TURNSTILE_SECRET_KEY: TEST_SECRET, RESEND_API_KEY: 'k' }, captcha: { success: true, hostname: 'example.com', metadata: { result_with_testing_key: true } } }),
    );
    assert.equal(r.res.status, 200, base);
    assert.deepEqual(r.json, { ok: true, simulated: true });
    assert.equal(r.resend.length, 0, base);
    assert.equal(r.verify.length, 1, base);
  }
});

test('preview + secret real => 500 server, fara siteverify (inclusiv <hash>.ai17hub-landing-page.pages.dev cu secrete de productie)', async () => {
  for (const base of [`https://${PAGES_PREVIEW}`, 'https://0a1b2c3d.ai17hub-landing-page.pages.dev', 'http://localhost:8788']) {
    const r = await quiet(() => call(req(base), { env: { TURNSTILE_SECRET_KEY: REAL_SECRET, RESEND_API_KEY: 'k' }, captcha: { success: true, hostname: 'example.com' } }));
    assert.equal(r.res.status, 500, base);
    assert.deepEqual(r.json, { ok: false, error: 'server' });
    assert.equal(r.calls.length, 0, base);
  }
});

test('preview fara secret Turnstile => 500, fara apeluri', async () => {
  const r = await quiet(() => call(req(`https://${PAGES_PREVIEW}`), { env: { TURNSTILE_SECRET_KEY: undefined } }));
  assert.equal(r.res.status, 500);
  assert.equal(r.calls.length, 0);
});

test('preview: hostname Turnstile ai17hub.ro (sau altul decat example.com) => 403 captcha', async () => {
  for (const hostname of ['ai17hub.ro', PAGES_PREVIEW, 'evil.example', undefined]) {
    const r = await quiet(() => call(req(`https://${PAGES_PREVIEW}`), { env: { TURNSTILE_SECRET_KEY: TEST_SECRET }, captcha: { success: true, ...(hostname ? { hostname } : {}) } }));
    assert.equal(r.res.status, 403, String(hostname));
    assert.deepEqual(r.json, { ok: false, error: 'captcha' });
    assert.equal(r.resend.length, 0);
  }
});

test('configuratia se verifica dupa validarea campurilor si dupa forma tokenului, dar inaintea siteverify', async () => {
  // camp invalid => 400 chiar daca configuratia e gresita (nu se ajunge la config)
  const bad = await quiet(() => call(req('https://ai17hub.ro', { payload: { ...body(), email: 'x' } }), { env: { TURNSTILE_SECRET_KEY: TEST_SECRET } }));
  assert.equal(bad.res.status, 400);
  // token lipsa => 403 captcha
  const noToken = await quiet(() => call(req('https://ai17hub.ro', { payload: { ...body(), turnstileToken: '' } }), { env: { TURNSTILE_SECRET_KEY: TEST_SECRET } }));
  assert.equal(noToken.res.status, 403);
  assert.equal(noToken.calls.length, 0);
});

const SOURCE = readFileSync(new URL('../server/lead.js', import.meta.url), 'utf8');

test('text: URL-ul Resend apare o singura data de folosit (in sendEmail) si poarta de mediu e prima instructiune din ea', () => {
  const uses = SOURCE.split('RESEND_URL').length - 1;
  assert.equal(uses, 2, 'declaratia + o singura utilizare');
  const fn = SOURCE.match(/async function sendEmail\([^)]*\) \{\n([\s\S]*?)\n\}\n/);
  assert.ok(fn, 'sendEmail lipseste');
  assert.ok(fn[1].includes('RESEND_URL'), 'apelul Resend sta in sendEmail');
  const firstStatement = fn[1].trimStart().split('\n')[0];
  assert.match(firstStatement, /^if \(environment !== 'production'\) \{$/);
  assert.ok(fn[1].indexOf("environment !== 'production'") < fn[1].indexOf('RESEND_API_KEY'), 'poarta inaintea citirii cheii');
  assert.ok(!SOURCE.includes('[TEST]'));
});

test('originea editorului CMS (ai17hub-cms.pages.dev): Origin respins, deci formularul nu functioneaza acolo; previewul de dezvoltare ramane acceptat', () => {
  const post = (origin) => new Request(`${origin}/api/lead`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(isSameOrigin(post('https://ai17hub-cms.pages.dev')), false);
  assert.equal(isSameOrigin(post('https://cms-sandbox.ai17hub-cms.pages.dev')), false);
  assert.equal(isSameOrigin(post('https://abc.ai17hub-landing-page.pages.dev')), true);
});
