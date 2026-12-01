// Drumul de productie FARA D1 (LEADS_DB ramane comentat in wrangler.toml la lansare):
// validare -> Turnstile -> notificare sincrona prin Resend catre office@ -> 200.
// La orice esec raspunsul nu e 200 (formularul arata eroarea cu adresa de email), niciodata succes fals.
// Fara rate limit in aplicatie. Setup-ul de aici opreste confirmarea (LEAD_CONFIRM=off); confirmarea e in
// tests/lead-confirm.test.mjs. Testele nu depind de D1 (nici de node:sqlite).
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleLead } from '../server/lead.js';

const ORIGIN = 'https://ai17hub.ro';
const NOW = new Date('2026-11-25T10:00:00.000Z');

const validBody = () => ({
  name: 'Ion Popescu',
  email: 'ion@firmata.ro',
  interest: 'incubare',
  company: 'MASSTUDIO SRL',
  gdpr: true,
  turnstileToken: 'tok',
  hp_x7: '',
});

const makeRequest = (body = validBody(), { raw } = {}) =>
  new Request(`${ORIGIN}/api/lead`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': '203.0.113.7' },
    body: raw ?? JSON.stringify(body),
  });

const hostOf = (url) => new URL(String(url)).hostname;

/**
 * fetch fals. `captcha`: raspunsul siteverify (obiect), sau o functie care intoarce un Response / arunca.
 * `resend`: functia care raspunde la api.resend.com (implicit 200).
 */
function fakeFetch({ captcha = { success: true, hostname: 'ai17hub.ro' }, resend = () => new Response('{}', { status: 200 }) } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    if (hostOf(url) === 'challenges.cloudflare.com') {
      return typeof captcha === 'function' ? captcha() : new Response(JSON.stringify(captcha), { status: 200 });
    }
    if (hostOf(url) === 'api.resend.com') return resend();
    throw new Error(`fetch neasteptat: ${url}`);
  };
  fn.calls = calls;
  return fn;
}

const resendCalls = (fetchFn) => fetchFn.calls.filter((c) => hostOf(c.url) === 'api.resend.com');

/** Fara LEADS_DB, doar daca testul nu cere altceva. */
function setup({ env = {}, fetchOpts = {} } = {}) {
  const fetchFn = fakeFetch(fetchOpts);
  const pending = [];
  // LEAD_CONFIRM=off: aceste teste verifica mecanica notificarii; confirmarea catre vizitator are tests/lead-confirm.test.mjs.
  const fullEnv = { TURNSTILE_SECRET_KEY: 's', RESEND_API_KEY: 'k', LEAD_NOTIFY_TO: 'office@ai17hub.ro', LEAD_CONFIRM: 'off', ...env };
  let counter = 0;
  // sleep fals: se noteaza pauzele cerute, fara sa astepte
  const sleeps = [];
  const deps = {
    fetchFn,
    now: () => NOW,
    randomId: () => `id-${(counter += 1)}`,
    waitUntil: (p) => pending.push(p),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  };
  const run = async (request = makeRequest()) => {
    const res = await handleLead(request, fullEnv, deps);
    await Promise.all(pending);
    return { res, json: await res.json() };
  };
  return { fetchFn, run, env: fullEnv, sleeps };
}

const SERVER_ERROR = { ok: false, error: 'server' };

// Tacem erorile asteptate din consola, ca iesirea testelor sa ramana lizibila.
const quiet = async (fn) => {
  const { error, warn } = console;
  console.error = () => {};
  console.warn = () => {};
  try {
    return await fn();
  } finally {
    console.error = error;
    console.warn = warn;
  }
};

test('fara D1: succes = 200 {ok:true}, un singur apel Resend, catre office@, fara email catre vizitator', async () => {
  const { fetchFn, run } = setup();
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 200);
  assert.deepEqual(json, { ok: true });
  const mails = resendCalls(fetchFn);
  assert.equal(mails.length, 1);
  const mail = JSON.parse(mails[0].init.body);
  assert.deepEqual(mail.to, ['office@ai17hub.ro']);
  assert.equal(mail.reply_to, 'ion@firmata.ro');
  assert.ok(!JSON.stringify(mail.to).includes('ion@firmata.ro'), 'vizitatorul nu e destinatar');
});

// 5xx: o singura reincercare (dupa ~1 s), apoi 500 catre vizitator.
for (const status of [500, 502, 503]) {
  test(`fara D1: Resend raspunde ${status} => 2 apeluri (o reincercare dupa 1 s), apoi 500 server`, async () => {
    const { fetchFn, run, sleeps } = setup({ fetchOpts: { resend: () => new Response('{"message":"x"}', { status }) } });
    const { res, json } = await quiet(() => run());
    assert.equal(res.status, 500);
    assert.deepEqual(json, SERVER_ERROR);
    assert.equal(resendCalls(fetchFn).length, 2);
    assert.deepEqual(sleeps, [1000]);
  });
}

// 4xx: fara reincercare; 409 (conflict de idempotenta) nu devine niciodata 200.
for (const status of [401, 403, 409, 422, 429]) {
  test(`fara D1: Resend raspunde ${status} => 1 apel, fara reincercare, 500 server`, async () => {
    const { fetchFn, run, sleeps } = setup({ fetchOpts: { resend: () => new Response('{"name":"validation_error","message":"x"}', { status }) } });
    const { res, json } = await quiet(() => run());
    assert.equal(res.status, 500);
    assert.deepEqual(json, SERVER_ERROR);
    assert.equal(resendCalls(fetchFn).length, 1, 'fara reincercari ascunse sau confirmare catre vizitator');
    assert.deepEqual(sleeps, []);
  });
}

test('fara D1: Resend 503 apoi 200 => 200 {ok:true}, acelasi corp si aceeasi cheie de idempotenta la reincercare', async () => {
  let n = 0;
  const { fetchFn, run } = setup({ fetchOpts: { resend: () => new Response('{}', { status: (n += 1) === 1 ? 503 : 200 }) } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 200);
  assert.deepEqual(json, { ok: true });
  const [first, second] = resendCalls(fetchFn);
  assert.equal(resendCalls(fetchFn).length, 2);
  assert.equal(first.init.body, second.init.body, 'corpul serializat o data');
  assert.equal(first.init.headers['Idempotency-Key'], 'lead-notify-id-1');
  assert.equal(second.init.headers['Idempotency-Key'], first.init.headers['Idempotency-Key']);
  assert.ok(second.init.signal instanceof AbortSignal);
});

test('fara D1: Resend timeout (TimeoutError) => 2 apeluri, apoi 500', async () => {
  const resend = () => {
    throw new DOMException('The operation timed out.', 'TimeoutError');
  };
  const { fetchFn, run, sleeps } = setup({ fetchOpts: { resend } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
  assert.equal(resendCalls(fetchFn).length, 2);
  assert.deepEqual(sleeps, [1000]);
});

test('fara D1: Resend exceptie de retea (fetch arunca) => 2 apeluri, apoi 500; a doua incercare reuseste => 200', async () => {
  const resend = () => {
    throw new TypeError('fetch failed');
  };
  const failing = setup({ fetchOpts: { resend } });
  const { res, json } = await quiet(() => failing.run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
  assert.equal(resendCalls(failing.fetchFn).length, 2);
  let n = 0;
  const flaky = setup({
    fetchOpts: {
      resend: () => {
        if ((n += 1) === 1) throw new TypeError('fetch failed');
        return new Response('{}', { status: 200 });
      },
    },
  });
  const ok = await quiet(() => flaky.run());
  assert.equal(ok.res.status, 200);
  assert.equal(resendCalls(flaky.fetchFn).length, 2);
});

test('Resend: se logheaza codul si numele erorii, fara date personale; mesajul din raspuns nu se logheaza', async () => {
  const captured = [];
  const prev = { error: console.error, warn: console.warn };
  console.error = (...args) => captured.push(args.join(' '));
  console.warn = () => {};
  try {
    await setup({ fetchOpts: { resend: () => new Response('{"name":"daily_quota_exceeded","message":"ion@firmata.ro"}', { status: 429 }) } }).run();
  } finally {
    Object.assign(console, prev);
  }
  const line = captured.find((l) => l.includes('Resend'));
  assert.ok(line, 'linia de log lipseste');
  assert.match(line, /429 daily_quota_exceeded/);
  assert.ok(!captured.join('\n').includes('ion@firmata.ro'));
});

test('fara D1: RESEND_API_KEY lipsa in productie => 500, fara apel Resend', async () => {
  const { fetchFn, run } = setup({ env: { RESEND_API_KEY: undefined } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
  assert.equal(resendCalls(fetchFn).length, 0);
});

test('fara D1: RESEND_API_KEY gol in productie => 500', async () => {
  const { res, json } = await quiet(() => setup({ env: { RESEND_API_KEY: '' } }).run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
});

test('TURNSTILE_SECRET_KEY lipsa => 500, fara siteverify si fara email', async () => {
  const { fetchFn, run } = setup({ env: { TURNSTILE_SECRET_KEY: undefined } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
  assert.equal(fetchFn.calls.length, 0);
});

test('Turnstile siteverify 503 => 500, fara email', async () => {
  const { fetchFn, run } = setup({ fetchOpts: { captcha: () => new Response('unavailable', { status: 503 }) } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
  assert.equal(resendCalls(fetchFn).length, 0);
});

test('Turnstile siteverify arunca (retea) => 500, fara email', async () => {
  const captcha = () => {
    throw new TypeError('fetch failed');
  };
  const { fetchFn, run } = setup({ fetchOpts: { captcha } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
  assert.equal(resendCalls(fetchFn).length, 0);
});

test('Turnstile siteverify intoarce 200 cu JSON invalid => 500, fara email', async () => {
  const { fetchFn, run } = setup({ fetchOpts: { captcha: () => new Response('<html>nu e json</html>', { status: 200 }) } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
  assert.equal(resendCalls(fetchFn).length, 0);
});

test('Turnstile siteverify cu corp JSON dar fara success => 403 captcha, fara email', async () => {
  const { fetchFn, run } = setup({ fetchOpts: { captcha: { success: false, 'error-codes': ['invalid-input-response'] } } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 403);
  assert.deepEqual(json, { ok: false, error: 'captcha' });
  assert.equal(resendCalls(fetchFn).length, 0);
});

test('D1 prezent dar cade (INSERT arunca) SI Resend cade => 500, nu succes fals', async () => {
  const brokenDb = {
    prepare() {
      throw new Error('D1 indisponibil');
    },
  };
  const { fetchFn, run } = setup({ env: { LEADS_DB: brokenDb }, fetchOpts: { resend: () => new Response('{}', { status: 500 }) } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 500);
  assert.deepEqual(json, SERVER_ERROR);
  assert.equal(resendCalls(fetchFn).length, 2, 'doar notificarea (cu o reincercare), fara confirmare');
  for (const call of resendCalls(fetchFn)) assert.deepEqual(JSON.parse(call.init.body).to, ['office@ai17hub.ro']);
});

test('D1 prezent dar cade, Resend functioneaza => 200 (notificarea e urma), fara confirmare catre vizitator', async () => {
  const brokenDb = {
    prepare() {
      throw new Error('D1 indisponibil');
    },
  };
  // LEAD_CONFIRM nesetat (confirmare pornita): D1 prezent dar nefunctional => tot nu se confirma
  const { fetchFn, run } = setup({ env: { LEADS_DB: brokenDb, LEAD_CONFIRM: undefined } });
  const { res, json } = await quiet(() => run());
  assert.equal(res.status, 200);
  assert.deepEqual(json, { ok: true });
  const mails = resendCalls(fetchFn).map((c) => JSON.parse(c.init.body));
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to, ['office@ai17hub.ro']);
});

test('fara D1 nu exista plafon in aplicatie: 25 de cereri valide de la acelasi IP => toate 200 (limitarea ramane la Cloudflare WAF)', async () => {
  const { fetchFn, run } = setup();
  for (let i = 0; i < 25; i += 1) {
    const { res, json } = await quiet(() => run());
    assert.equal(res.status, 200, `cererea ${i + 1}`);
    assert.deepEqual(json, { ok: true });
  }
  assert.equal(resendCalls(fetchFn).length, 25, 'cate o notificare per cerere, nicio confirmare');
  for (const call of resendCalls(fetchFn)) assert.deepEqual(JSON.parse(call.init.body).to, ['office@ai17hub.ro']);
});

test('fara D1: JSON invalid in corpul cererii => 400 invalid, nu 500 si fara apeluri externe', async () => {
  const { fetchFn, run } = setup();
  const { res, json } = await quiet(() => run(makeRequest(null, { raw: '{nu e json' })));
  assert.equal(res.status, 400);
  assert.deepEqual(json, { ok: false, error: 'invalid' });
  assert.equal(fetchFn.calls.length, 0);
});
