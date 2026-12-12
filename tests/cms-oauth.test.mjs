// Teste unitare pentru proxy-ul OAuth Decap (server/cms-oauth.js): fara retea; fetch, ceas si random injectate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readdirSync, readFileSync } from 'node:fs';
import { CMS_SANDBOX_ORIGIN, handleAuth, handleCallback, handleRewrite, scriptSafeJson, successPage, allowedOrigin, timingSafeEqual } from '../server/cms-oauth.js';

const ORIGIN = 'https://ai17hub-cms.pages.dev';
// Vechea origine a editorului, construita din bucati ca sa nu apara literal in repo (testul anti-regresie cauta textul).
const OLD_HOST = ['cms-sandbox', 'ai17hub-landing-page', 'pages', 'dev'].join('.');
const SECRET = 'test-client-secret-9f8e7d6c5b4a';
const CLIENT_ID = 'Iv1.testclientid0001';
// Fara nicio variabila de etapa: garda se bazeaza doar pe originea cererii si pe credentiale.
const ENV = { GITHUB_OAUTH_CLIENT_ID: CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET: SECRET };
const NOW = 1_800_000_000_000;
// Fixture fara forma unui token GitHub real (altfel scannerele de secrete il semnaleaza); trece oricum de TOKEN_RE.
const TOKEN = 'faketoken_abcdefghijklmnopqrstuvwxyz0123456789';
const CODE = 'abc123_CODE-xyz';
// Separatoarele de linie Unicode, construite din coduri (nu literal in sursa).
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

let counter = 0;
const randomBytes = (n) => Uint8Array.from({ length: n }, (_, i) => (counter + i * 7 + 1) & 255);
const baseDeps = (extra = {}) => ({ now: () => NOW, randomBytes: (n) => { counter += 1; return randomBytes(n); }, log: () => {}, ...extra });
const req = (path, { origin = ORIGIN, method = 'GET', headers = {}, body } = {}) => new Request(`${origin}${path}`, { method, headers, body });
const cookieOf = (response) => response.headers.get('Set-Cookie');
const cookieValue = (response) => /^[^=]+=([^;]*)/.exec(cookieOf(response))[1];
const stateOf = (response) => new URL(response.headers.get('Location')).searchParams.get('state');
const githubOk = (body, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Parcurge /auth si intoarce { state, cookie } pentru un callback valid. */
async function startAuth(env = ENV, origin = ORIGIN) {
  const r = await handleAuth(req('/api/cms/auth?provider=github', { origin }), env, baseDeps());
  assert.equal(r.status, 302);
  return { state: stateOf(r), cookie: `${/^([^=]+)=/.exec(cookieOf(r))[1]}=${cookieValue(r)}`, response: r };
}
const callback = (state, cookie, { code = CODE, extra = '', fetch = githubOk({ access_token: TOKEN }), env = ENV, now = NOW, origin = ORIGIN } = {}) =>
  handleCallback(
    req(`/api/cms/callback?state=${state}&code=${code}${extra}`, { origin, headers: cookie ? { Cookie: cookie } : {} }),
    env,
    baseDeps({ fetch, now: () => now }),
  );

async function bodyOf(response) {
  return response.text();
}

// ---------- garda ----------

const REWRITE_BODY = { 'Content-Type': 'application/json' };
const rewriteReq = (origin, headers = {}) => req('/api/cms/rewrite', { origin, method: 'POST', headers: { Origin: origin, ...REWRITE_BODY, ...headers }, body: '{"text":"a"}' });
const NO_CREDS = [
  {},
  null,
  { ...ENV, GITHUB_OAUTH_CLIENT_ID: undefined },
  { ...ENV, GITHUB_OAUTH_CLIENT_ID: '' },
  { ...ENV, GITHUB_OAUTH_CLIENT_ID: 123 },
  { ...ENV, GITHUB_OAUTH_CLIENT_SECRET: undefined },
  { ...ENV, GITHUB_OAUTH_CLIENT_SECRET: '' },
  { ...ENV, GITHUB_OAUTH_CLIENT_SECRET: ['x'] },
];

test('garda: toate cauzele (credentiale lipsa, host nepermis) dau acelasi 404 generic, la auth, callback SI rewrite', async () => {
  const bodies = new Set();
  const headerSets = new Set();
  const record = async (r) => {
    assert.equal(r.status, 404);
    bodies.add(await bodyOf(r));
    headerSets.add(JSON.stringify([...r.headers].sort()));
  };
  for (const env of NO_CREDS) {
    for (const handler of [handleAuth, handleCallback]) await record(await handler(req('/api/cms/auth?provider=github'), env, baseDeps()));
    await record(await handleRewrite(rewriteReq(ORIGIN), env));
  }
  for (const origin of ['https://ai17hub.ro', 'https://abc123.ai17hub-cms.pages.dev', 'http://ai17hub-cms.pages.dev', `https://${OLD_HOST}`]) {
    for (const handler of [handleAuth, handleCallback]) await record(await handler(req('/api/cms/auth?provider=github', { origin }), ENV, baseDeps()));
    await record(await handleRewrite(rewriteReq(origin), ENV));
  }
  assert.equal(bodies.size, 1, 'corp identic');
  assert.equal(headerSets.size, 1, 'antete identice');
  assert.ok(![...bodies][0].toLowerCase().includes('preview') && ![...bodies][0].includes('GITHUB'));
});

test('garda: nu depinde de PUBLIC_SITE_STAGE (preview nu deschide nimic fara host/credentiale; lipsa lui nu blocheaza)', async () => {
  for (const stage of ['preview', 'production', 'weird', undefined]) {
    const withStage = (env) => (stage === undefined ? env : { ...env, PUBLIC_SITE_STAGE: stage });
    // host nepermis sau fara credentiale => 404, oricare ar fi stage-ul
    for (const handler of [handleAuth, handleCallback]) {
      assert.equal((await handler(req('/api/cms/auth?provider=github', { origin: 'https://ai17hub.ro' }), withStage(ENV), baseDeps())).status, 404, `host, ${stage}`);
      assert.equal((await handler(req('/api/cms/auth?provider=github'), withStage({}), baseDeps())).status, 404, `creds, ${stage}`);
    }
    assert.equal((await handleRewrite(rewriteReq('https://ai17hub.ro'), withStage(ENV))).status, 404, `rewrite host, ${stage}`);
    assert.equal((await handleRewrite(rewriteReq(ORIGIN), withStage({}))).status, 404, `rewrite creds, ${stage}`);
    // host + credentiale ok => functioneaza, oricare ar fi stage-ul
    assert.equal((await handleAuth(req('/api/cms/auth?provider=github'), withStage(ENV), baseDeps())).status, 302, `auth, ${stage}`);
    assert.equal((await handleRewrite(rewriteReq(ORIGIN), withStage(ENV))).status, 200, `rewrite, ${stage}`);
  }
});

test('garda: 404 are antetele de securitate si no-store', async () => {
  const r = await handleAuth(req('/api/cms/auth?provider=github'), {}, baseDeps());
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('rewrite cere acum aceleasi credentiale OAuth ca auth/callback (ambele, nevide)', async () => {
  assert.equal((await handleRewrite(rewriteReq(ORIGIN), ENV)).status, 200);
  for (const env of NO_CREDS) assert.equal((await handleRewrite(rewriteReq(ORIGIN), env)).status, 404, JSON.stringify(env));
});

test('garda inaintea metodei: fara host/credentiale, POST/PUT/DELETE la auth/callback si GET la rewrite dau 404 identic (nu 405)', async () => {
  const bodies = new Set();
  const closed = [
    { env: {}, origin: ORIGIN },
    { env: { ...ENV, GITHUB_OAUTH_CLIENT_SECRET: '' }, origin: ORIGIN },
    { env: ENV, origin: 'https://ai17hub.ro' },
  ];
  for (const { env, origin } of closed) {
    for (const handler of [handleAuth, handleCallback]) {
      for (const method of ['POST', 'PUT', 'DELETE']) {
        const r = await handler(req('/api/cms/auth?provider=github', { origin, method, body: method === 'DELETE' ? undefined : 'x' }), env, baseDeps());
        assert.equal(r.status, 404, `${method}`);
        assert.equal(r.headers.get('Allow'), null);
        bodies.add(await r.text());
      }
    }
    const r = await handleRewrite(req('/api/cms/rewrite', { origin, method: 'GET' }), env);
    assert.equal(r.status, 404);
    assert.equal(r.headers.get('Allow'), null);
    bodies.add(await r.text());
  }
  assert.equal(bodies.size, 1);
});

test('metode: auth/callback doar GET (405 cu Allow), rewrite doar POST', async () => {
  for (const handler of [handleAuth, handleCallback]) {
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const r = await handler(req('/api/cms/auth?provider=github', { method, body: method === 'POST' || method === 'PUT' || method === 'PATCH' ? 'x' : undefined }), ENV, baseDeps());
      assert.equal(r.status, 405, method);
      assert.equal(r.headers.get('Allow'), 'GET');
    }
  }
  const r = await handleRewrite(req('/api/cms/rewrite', { method: 'GET' }), ENV);
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('Allow'), 'POST');
});

// ---------- origine ----------

test('origine: acceptate sandbox-ul exact si localhost / 127.0.0.1', () => {
  assert.equal(allowedOrigin(req('/x'))?.origin, ORIGIN);
  assert.equal(allowedOrigin(req('/x', { origin: 'http://localhost:8788' }))?.origin, 'http://localhost:8788');
  assert.equal(allowedOrigin(req('/x', { origin: 'http://127.0.0.1:8788' }))?.local, true);
  assert.equal(allowedOrigin(req('/x', { origin: 'https://localhost' }))?.local, true);
});

test('origine: CMS_SANDBOX_ORIGIN coincide cu base_url din config.yml', () => {
  const config = readFileSync(new URL('../cms/admin/config.yml', import.meta.url), 'utf8');
  assert.equal(/^\s+base_url:\s*(\S+)\s*$/m.exec(config)[1], CMS_SANDBOX_ORIGIN);
  assert.equal(ORIGIN, CMS_SANDBOX_ORIGIN);
});

test('origine: respinse (alte subdomenii si hash-uri de deployment, sufix strain, doua niveluri, http, port, alte domenii)', async () => {
  const bad = [
    'https://abc123de.ai17hub-landing-page.pages.dev',
    'https://feat-cms-decap.ai17hub-landing-page.pages.dev',
    'https://cms-sandbox2.ai17hub-landing-page.pages.dev',
    'https://dependabot-npm.ai17hub-landing-page.pages.dev',
    'https://evil.ai17hub-landing-page.pages.dev.evil.com',
    'https://a.b.ai17hub-landing-page.pages.dev',
    'https://ai17hub-landing-page.pages.dev',
    'http://ai17hub-cms.pages.dev',
    'https://ai17hub-cms.pages.dev:8443',
    'https://xai17hub-landing-page.pages.dev',
    'https://evil-ai17hub-landing-page.pages.dev.attacker.io',
    'https://ai17hub.ro',
    'https://localhost.evil.com',
    'http://[::1]:8788',
    'https://abc123.ai17hub-cms.pages.dev',
    'https://ai17hub-cms.pages.dev.evil.com',
    'https://evil-ai17hub-cms.pages.dev',
    'https://feat-x.ai17hub-landing-page.pages.dev',
    'https://ai17hub-cms.pages.dev.',
    `https://${OLD_HOST}`,
    `https://abc123.${OLD_HOST}`,
    'https://cms-sandbox.ai17hub-cms.pages.dev',
    'https://a.b.ai17hub-cms.pages.dev',
    'https://ai17hub-cms.pages.dev.attacker.io',
    'https://localhost.',
    'ftp://localhost',
  ];
  for (const origin of bad) {
    assert.equal(allowedOrigin(new Request(`${origin}/x`)), null, origin);
    for (const handler of [handleAuth, handleCallback]) {
      const r = await handler(req('/api/cms/auth?provider=github', { origin }), ENV, baseDeps());
      assert.equal(r.status, 404, origin);
    }
  }
});

test('origine: userinfo in URL => respins (obiect cu url, Request nu accepta credentiale)', async () => {
  for (const url of ['https://x@ai17hub-cms.pages.dev/api/cms/auth?provider=github', 'https://x:y@ai17hub-cms.pages.dev/api/cms/auth?provider=github', 'http://u@localhost/x']) {
    const fake = { url, method: 'GET', headers: new Headers() };
    assert.equal(allowedOrigin(fake), null, url);
  }
  const r = await handleAuth({ url: 'https://x@ai17hub-cms.pages.dev/api/cms/auth?provider=github', method: 'GET', headers: new Headers() }, ENV, baseDeps());
  assert.equal(r.status, 404);
});

test('origine: host in majuscule e normalizat de URL si trece; localhost trece pe http si https, cu port', async () => {
  assert.equal(allowedOrigin(new Request('https://AI17HUB-CMS.PAGES.DEV/x'))?.origin, ORIGIN);
  const r = await handleAuth(req('/api/cms/auth?provider=github', { origin: 'https://AI17HUB-Cms.pages.DEV' }), ENV, baseDeps());
  assert.equal(r.status, 302);
  for (const origin of ['http://localhost', 'http://localhost:8788', 'https://localhost:8788', 'http://127.0.0.1', 'http://127.0.0.1:8788', 'http://LOCALHOST:3000']) {
    assert.equal(allowedOrigin(new Request(`${origin}/x`))?.local, true, origin);
    assert.equal((await handleAuth(req('/api/cms/auth?provider=github', { origin }), ENV, baseDeps())).status, 302, origin);
  }
});

test('origine: Host/Origin/X-Forwarded-Host/Referer spoofate nu influenteaza redirect-ul (host bun) si nu deschid nimic (host rau)', async () => {
  const spoof = { Host: 'evil.com', Origin: 'https://evil.com', Referer: 'https://evil.com/x', 'X-Forwarded-Host': 'evil.com' };
  const r = await handleAuth(req('/api/cms/auth?provider=github', { headers: spoof }), ENV, baseDeps());
  assert.equal(r.status, 302);
  assert.equal(new URL(r.headers.get('Location')).searchParams.get('redirect_uri'), `${ORIGIN}/api/cms/callback`);
  assert.ok(!r.headers.get('Location').includes('evil'));
  // Host rau in URL, dar headere care pretind sandbox-ul: tot 404.
  const faked = { Host: 'ai17hub-cms.pages.dev', Origin: ORIGIN, Referer: `${ORIGIN}/admin/`, 'X-Forwarded-Host': 'ai17hub-cms.pages.dev' };
  for (const handler of [handleAuth, handleCallback]) {
    assert.equal((await handler(req('/api/cms/auth?provider=github', { origin: 'https://ai17hub.ro', headers: faked }), ENV, baseDeps())).status, 404);
  }
  assert.equal((await handleRewrite(rewriteReq('https://ai17hub.ro', faked), ENV)).status, 404);
});

test('handshake complet pe originea editorului, cu valori literale (nu din constanta)', async () => {
  const literal = 'https://ai17hub-cms.pages.dev';
  assert.equal(CMS_SANDBOX_ORIGIN, literal);
  // auth: redirect spre GitHub cu redirect_uri exact, cookie __Host- (fara Domain)
  const auth = await handleAuth(new Request(`${literal}/api/cms/auth?provider=github`), ENV, baseDeps());
  assert.equal(auth.status, 302);
  const location = new URL(auth.headers.get('Location'));
  assert.equal(`${location.origin}${location.pathname}`, 'https://github.com/login/oauth/authorize');
  assert.equal(location.searchParams.get('redirect_uri'), 'https://ai17hub-cms.pages.dev/api/cms/callback');
  assert.match(cookieOf(auth), /^__Host-cms_oauth_state=/);
  assert.ok(!/Domain=/i.test(cookieOf(auth)));
  // callback: schimbul de cod trimite acelasi redirect_uri; pagina de succes trimite tokenul doar catre originea literala
  const cookie = cookieOf(auth).split(';')[0];
  let exchanged;
  const response = await handleCallback(
    new Request(`${literal}/api/cms/callback?code=${CODE}&state=${location.searchParams.get('state')}`, { headers: { Cookie: cookie } }),
    ENV,
    baseDeps({ fetch: async (url, init) => { exchanged = JSON.parse(init.body); return new Response(JSON.stringify({ access_token: TOKEN }), { status: 200 }); } }),
  );
  assert.equal(response.status, 200);
  assert.equal(exchanged.redirect_uri, 'https://ai17hub-cms.pages.dev/api/cms/callback');
  const html = await response.text();
  assert.ok(html.includes('"origin":"https://ai17hub-cms.pages.dev"'), 'targetOrigin = originea editorului');
  assert.match(html, /w\.postMessage\([^)]*,o\)/);
  assert.ok(!html.includes(OLD_HOST) && !html.includes("postMessage('*'") && !html.includes(',"*")'));
});

// ---------- auth ----------

test('auth: provider lipsa sau gresit => 400 generic, fara cookie', async () => {
  for (const q of ['', '?provider=gitlab', '?provider=GitHub', '?provider=github%00', '?provider=']) {
    const r = await handleAuth(req(`/api/cms/auth${q}`), ENV, baseDeps());
    assert.equal(r.status, 400, q);
    assert.equal(cookieOf(r), null);
    assert.equal(await r.text(), '{"ok":false}');
  }
});

test('auth: redirect la GitHub fara scope, cu allow_signup=false, redirect_uri corect', async () => {
  const r = await handleAuth(req('/api/cms/auth?provider=github&scope=repo,user&site_id=evil.com&redirect_uri=https://evil.com'), ENV, baseDeps());
  assert.equal(r.status, 302);
  const location = new URL(r.headers.get('Location'));
  assert.equal(`${location.origin}${location.pathname}`, 'https://github.com/login/oauth/authorize');
  assert.equal(location.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(location.searchParams.get('redirect_uri'), `${ORIGIN}/api/cms/callback`);
  assert.equal(location.searchParams.get('allow_signup'), 'false');
  assert.ok(!location.searchParams.has('scope'));
  assert.equal([...location.searchParams.keys()].sort().join(), 'allow_signup,client_id,redirect_uri,state');
  assert.match(location.searchParams.get('state'), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
});

test('auth: cookie __Host- cu atributele cerute; valoare state.expira.HMAC', async () => {
  const r = await handleAuth(req('/api/cms/auth?provider=github'), ENV, baseDeps());
  const c = cookieOf(r);
  assert.match(c, /^__Host-cms_oauth_state=/);
  for (const attr of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=300']) assert.ok(c.includes(attr), attr);
  assert.ok(!/Domain=/i.test(c));
  const [state, expires, mac] = cookieValue(r).split('.');
  assert.equal(state, stateOf(r));
  assert.equal(Number(expires), NOW + 300_000);
  assert.match(mac, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(!c.includes(SECRET));
});

test('auth: pe localhost http cookie fara prefix si fara Secure', async () => {
  const r = await handleAuth(req('/api/cms/auth?provider=github', { origin: 'http://localhost:8788' }), ENV, baseDeps());
  const c = cookieOf(r);
  assert.match(c, /^cms_oauth_state=/);
  assert.ok(!c.includes('Secure') && !c.includes('__Host-'));
  assert.ok(c.includes('HttpOnly') && c.includes('SameSite=Lax'));
  assert.equal(new URL(r.headers.get('Location')).searchParams.get('redirect_uri'), 'http://localhost:8788/api/cms/callback');
});

test('auth: state diferit la fiecare apel (random real)', async () => {
  const states = new Set();
  for (let i = 0; i < 20; i += 1) {
    const r = await handleAuth(req('/api/cms/auth?provider=github'), ENV);
    states.add(stateOf(r));
  }
  assert.equal(states.size, 20);
});

// ---------- callback ----------

test('callback: succes — HTML cu targetOrigin exact, fara *, fara secret/cod, CSP cu nonce, cookie sters', async () => {
  const { state, cookie } = await startAuth();
  let seen;
  const fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ access_token: TOKEN, refresh_token: 'fakerefresh_REFRESHTOKEN0123456789', expires_in: 28800, refresh_token_expires_in: 15811200, token_type: 'bearer', scope: '' }), { status: 200 });
  };
  const r = await callback(state, cookie, { fetch });
  assert.equal(r.status, 200);
  const html = await r.text();
  // schimbul de cod
  assert.equal(seen.url, 'https://github.com/login/oauth/access_token');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.redirect, 'manual');
  assert.equal(seen.init.headers.Accept, 'application/json');
  assert.ok(seen.init.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(seen.init.body), { client_id: CLIENT_ID, client_secret: SECRET, code: CODE, redirect_uri: `${ORIGIN}/api/cms/callback` });
  // pagina
  assert.ok(html.includes(TOKEN));
  assert.ok(html.includes(JSON.stringify(ORIGIN)), 'targetOrigin exact');
  assert.ok(!html.includes("'*'") && !html.includes('"*"') && !html.includes('*'), 'fara *');
  assert.ok(!html.includes(SECRET) && !html.includes(CODE), 'fara secret/cod');
  assert.ok(!/refresh|expires_in/.test(html), 'refresh_token ignorat');
  assert.ok(html.includes('e.origin!==o') && !html.includes('e.source'));
  assert.ok(html.includes('window.close()'));
  // CSP cu nonce
  const nonce = /<script nonce="([^"]+)">/.exec(html)[1];
  const csp = r.headers.get('Content-Security-Policy');
  assert.equal(csp, `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  assert.equal((html.match(/<script/g) ?? []).length, 1);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(r.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.match(cookieOf(r), /^__Host-cms_oauth_state=; Max-Age=0;/);
});

test('callback: nonce diferit la fiecare raspuns', async () => {
  const nonces = new Set();
  for (let i = 0; i < 5; i += 1) {
    const { state, cookie } = await startAuth();
    const r = await handleCallback(req(`/api/cms/callback?state=${state}&code=${CODE}`, { headers: { Cookie: cookie } }), ENV, { fetch: githubOk({ access_token: TOKEN }), now: () => NOW });
    nonces.add(/nonce="([^"]+)"/.exec(await r.text())[1]);
  }
  assert.equal(nonces.size, 5);
});

test('callback: protocolul Decap (handshake authorizing -> success) in script, rulat intr-un window simulat', async () => {
  const { state, cookie } = await startAuth();
  const html = await (await callback(state, cookie)).text();
  const script = /<script nonce="[^"]+">([\s\S]*)<\/script>/.exec(html)[1];
  const sent = [];
  const listeners = [];
  const opener = { postMessage: (m, o) => sent.push([m, o]) };
  const window = { opener, addEventListener: (type, fn) => listeners.push(fn), close: () => sent.push(['closed']) };
  runInNewContext(script, { window }); // executa scriptul generat de server, cu un window simulat
  assert.deepEqual(sent, [['authorizing:github', ORIGIN]]);
  // mesaj de la o origine straina sau cu alt continut: ignorat (sursa nu se verifica, vezi testul WebKit de mai jos)
  listeners[0]({ origin: 'https://evil.com', source: opener, data: 'authorizing:github' });
  listeners[0]({ origin: ORIGIN, source: opener, data: 'altceva' });
  assert.equal(sent.length, 1);
  listeners[0]({ origin: ORIGIN, source: opener, data: 'authorizing:github' });
  assert.deepEqual(sent[1], [`authorization:github:success:${JSON.stringify({ token: TOKEN, provider: 'github' })}`, ORIGIN]);
  assert.deepEqual(sent[2], ['closed']);
});

// Regresie (Safari/WebKit, 02.12): in WebKit raspunsul editorului la handshake soseste in popup cu `event.source` egal cu
// popup-ul insusi (nu cu window.opener). O verificare `source === opener` respingea mesajul, tokenul nu pleca, popup-ul
// ramanea deschis si Decap ramanea pe login. Reprodus in Playwright WebKit (Chromium da source = opener).
test('callback: handshake-ul se incheie oricare ar fi event.source (WebKit: source = popup-ul insusi, sau null)', async () => {
  for (const sourceOf of [(w) => w, () => null, () => undefined, () => ({})]) {
    const { state, cookie } = await startAuth();
    const html = await (await callback(state, cookie)).text();
    const script = /<script nonce="[^"]+">([\s\S]*)<\/script>/.exec(html)[1];
    const sent = [];
    const listeners = [];
    const opener = { postMessage: (m, o) => sent.push([m, o]) };
    const window = { opener, addEventListener: (type, fn) => listeners.push(fn), close: () => sent.push(['closed']) };
    runInNewContext(script, { window });
    listeners[0]({ origin: ORIGIN, source: sourceOf(window), data: 'authorizing:github' });
    assert.deepEqual(sent.slice(1), [[`authorization:github:success:${JSON.stringify({ token: TOKEN, provider: 'github' })}`, ORIGIN], ['closed']]);
    // targetOrigin ramane exact originea admin-ului, niciodata `*`
    assert.ok(sent.filter((s) => s.length === 2).every(([, target]) => target === ORIGIN));
  }
});

// Tokenul pleaca doar spre window.opener; `event.source` nu primeste niciodata mesaje, oricare ar fi continutul lui.
test('callback: tokenul NU pleaca spre e.source (postMessage al sursei nu e apelat)', async () => {
  const { state, cookie } = await startAuth();
  const html = await (await callback(state, cookie)).text();
  const script = /<script nonce="[^"]+">([\s\S]*)<\/script>/.exec(html)[1];
  const sent = [];
  const sourceCalls = [];
  const listeners = [];
  const opener = { postMessage: (m, o) => sent.push([m, o]) };
  const window = { opener, addEventListener: (type, fn) => listeners.push(fn), close: () => {} };
  runInNewContext(script, { window });
  listeners[0]({ origin: ORIGIN, source: { postMessage: (...args) => sourceCalls.push(args) }, data: 'authorizing:github' });
  assert.deepEqual(sourceCalls, [], 'source.postMessage nu trebuie apelat');
  assert.ok(sent.some(([m]) => String(m).startsWith('authorization:github:success:')), 'tokenul pleaca spre opener');
});

test('callback: fara window.opener scriptul arata text de rezerva vizibil, nu trimite nimic si nu arunca', async () => {
  const { state, cookie } = await startAuth();
  const html = await (await callback(state, cookie)).text();
  const script = /<script nonce="[^"]+">([\s\S]*)<\/script>/.exec(html)[1];
  const element = { textContent: 'initial' };
  const document = { getElementById: (id) => (id === 'msg' ? element : assert.fail('id necunoscut')) };
  runInNewContext(script, { document, window: { opener: null, addEventListener: () => assert.fail('nu trebuie ascultat'), close: () => assert.fail('nu se inchide') } });
  assert.match(element.textContent, /Inchide fereastra si reincearca din editor/);
  assert.ok(!element.textContent.includes('se inchide'));
});

test('COOP: niciun raspuns /api/cms/* nu il trimite (ar taia window.opener al popup-ului venit de la github.com)', async () => {
  const { state, cookie } = await startAuth();
  const responses = [
    await handleAuth(req('/api/cms/auth?provider=github'), ENV, baseDeps()), // 302
    await handleAuth(req('/api/cms/auth'), ENV, baseDeps()), // 400
    await handleAuth(req('/api/cms/auth?provider=github'), {}, baseDeps()), // 404
    await handleAuth(req('/api/cms/auth?provider=github', { method: 'POST', body: 'x' }), ENV, baseDeps()), // 405
    await callback(state, cookie), // 200
    await callback(state, null), // 400
    await callback(state, cookie, { fetch: githubOk({}, 500) }), // 502
    await rewrite('{"text":"a"}'), // 200 json
    await rewrite('{}'), // 400 json
  ];
  for (const r of responses) assert.equal(r.headers.get('Cross-Origin-Opener-Policy'), null, `status ${r.status}`);
});

test('scriptSafeJson / successPage: </script>, <, >, &, U+2028/2029 sunt escapate', () => {
  const evil = `a</script><script>alert(1)</script>&${LS}${PS}"\\`;
  const out = scriptSafeJson({ token: evil });
  assert.ok(!new RegExp(`[<>&${LS}${PS}]`).test(out));
  assert.equal(JSON.parse(out).token, evil, 'round-trip');
});

test('successPage: token cu </script> nu poate iesi din script', async () => {
  const page = successPage(`x</script><b>pwn</b>${LS}`, ORIGIN, 'N0nce');
  const html = await page.text();
  assert.equal((html.match(/<\/script>/g) ?? []).length, 1, 'un singur </script>');
  assert.ok(!html.includes('<b>pwn'));
  assert.ok(!html.includes(LS));
});

test('callback: state lipsa / gresit / cookie lipsa => 400 generic, cookie sters, fara apel GitHub', async () => {
  const { state, cookie } = await startAuth();
  const never = async () => assert.fail('nu trebuie apelat GitHub');
  const other = (await startAuth()).state;
  const cases = [
    ['fara state', await handleCallback(req(`/api/cms/callback?code=${CODE}`, { headers: { Cookie: cookie } }), ENV, baseDeps({ fetch: never }))],
    ['state gresit', await callback(other, cookie, { fetch: never })],
    ['state scurt', await callback('abc', cookie, { fetch: never })],
    ['fara cookie', await callback(state, null, { fetch: never })],
    ['cookie gunoi', await callback(state, '__Host-cms_oauth_state=gunoi', { fetch: never })],
    ['cookie cu alt nume', await callback(state, cookie.replace('__Host-', 'x'), { fetch: never })],
  ];
  const bodies = new Set();
  for (const [name, r] of cases) {
    assert.equal(r.status, 400, name);
    assert.match(cookieOf(r), /Max-Age=0/, name);
    bodies.add(await r.text());
  }
  assert.equal(bodies.size, 1, 'pagina de eroare identica, fara detalii');
});

test('callback: cookie expirat, cookie semnat cu alt secret, MAC alterat => 400', async () => {
  const { state, cookie } = await startAuth();
  const never = async () => assert.fail('nu trebuie apelat GitHub');
  // expirat
  const expired = await callback(state, cookie, { fetch: never, now: NOW + 300_001 });
  assert.equal(expired.status, 400);
  // chiar la limita: valid pana la expirare exclusiv
  const edge = await callback(state, cookie, { now: NOW + 299_999 });
  assert.equal(edge.status, 200);
  // alt secret
  const forged = await startAuth({ ...ENV, GITHUB_OAUTH_CLIENT_SECRET: 'alt-secret' });
  assert.equal((await callback(forged.state, forged.cookie, { fetch: never })).status, 400);
  // MAC alterat si expirare mutata in viitor
  const [s, e, m] = cookie.split('=')[1].split('.');
  const name = cookie.split('=')[0];
  assert.equal((await callback(state, `${name}=${s}.${Number(e) + 1_000_000}.${m}`, { fetch: never })).status, 400);
  assert.equal((await callback(state, `${name}=${s}.${e}.${m.slice(0, -1)}A`, { fetch: never })).status, 400);
  assert.equal((await callback(state, `${name}=${s}.${e}.`, { fetch: never })).status, 400);
  assert.equal((await callback(state, `${name}=${s}.${e}`, { fetch: never })).status, 400);
});

test('callback: cod lipsa sau cu format invalid, `error` de la GitHub => 400, fara apel GitHub', async () => {
  const { state, cookie } = await startAuth();
  const never = async () => assert.fail('nu trebuie apelat GitHub');
  const noCode = await handleCallback(req(`/api/cms/callback?state=${state}`, { headers: { Cookie: cookie } }), ENV, baseDeps({ fetch: never }));
  assert.equal(noCode.status, 400);
  for (const code of ['a%20b', 'a%2Fb', '%3Cscript%3E', 'x'.repeat(257), '..%2F..', 'a;b', '']) {
    assert.equal((await callback(state, cookie, { code, fetch: never })).status, 400, code);
  }
  const err = await callback(state, cookie, { code: CODE, extra: '&error=access_denied&error_description=No', fetch: never });
  assert.equal(err.status, 400);
  assert.ok(!(await err.text()).includes('access_denied'));
  assert.equal((await callback(state, cookie, { code: 'x'.repeat(256) })).status, 200, 'limita 256 acceptata');
});

test('callback: esecuri la schimbul de cod (fetch arunca, timeout, non-200, non-JSON, 200 cu error, token invalid) => pagina generica', async () => {
  const { state, cookie } = await startAuth();
  const variants = {
    'fetch arunca': async () => { throw new Error(`boom ${SECRET} ${CODE}`); },
    timeout: async () => { throw new DOMException('timeout', 'TimeoutError'); },
    '500': githubOk({ access_token: TOKEN }, 500),
    '302': async () => new Response(null, { status: 302, headers: { Location: 'https://evil.com' } }),
    'non-JSON': async () => new Response('<html>nu json</html>', { status: 200 }),
    'JSON array': githubOk([TOKEN]),
    'JSON null': async () => new Response('null', { status: 200 }),
    '200 cu error': githubOk({ error: 'bad_verification_code', error_description: `The code ${CODE} is incorrect` }),
    'error si token': githubOk({ error: 'x', access_token: TOKEN }),
    'fara token': githubOk({ token_type: 'bearer' }),
    'token numeric': githubOk({ access_token: 12345678901234567890 }),
    'token prea scurt': githubOk({ access_token: 'short' }),
    'token cu caractere invalide': githubOk({ access_token: `${TOKEN}</script>` }),
    'token cu spatiu': githubOk({ access_token: `${TOKEN} extra` }),
    'token prea lung': githubOk({ access_token: 'a'.repeat(256) }),
    'corp enorm': async () => new Response(`{"access_token":"${TOKEN}","pad":"${'x'.repeat(70_000)}"}`, { status: 200 }),
  };
  for (const [name, fetch] of Object.entries(variants)) {
    const r = await callback(state, cookie, { fetch });
    assert.ok(r.status === 502, `${name}: status ${r.status}`);
    const body = await r.text();
    assert.ok(!body.includes(TOKEN) && !body.includes(SECRET) && !body.includes(CODE) && !/bad_verification|boom|GITHUB|stack/i.test(body), name);
    assert.match(cookieOf(r), /Max-Age=0/, name);
    assert.ok(!(r.headers.get('Content-Security-Policy') ?? '').includes('nonce'));
  }
});

test('callback: pe localhost http foloseste cookie-ul fara prefix si il sterge', async () => {
  const origin = 'http://localhost:8788';
  const { state, cookie } = await startAuth(ENV, origin);
  assert.ok(cookie.startsWith('cms_oauth_state='));
  const r = await callback(state, cookie, { origin });
  assert.equal(r.status, 200);
  assert.match(cookieOf(r), /^cms_oauth_state=; Max-Age=0; Path=\/; HttpOnly; SameSite=Lax$/);
  assert.ok((await r.text()).includes(JSON.stringify(origin)));
});

test('callback: cookie de pe alta origine (pages.dev vs localhost) nu se potriveste cu numele asteptat', async () => {
  const { state, cookie } = await startAuth();
  const r = await callback(state, cookie.replace('__Host-cms_oauth_state', 'cms_oauth_state'), { fetch: async () => assert.fail('nu') });
  assert.equal(r.status, 400);
});

test('console: niciun apel console.* nu primeste token, secret, cod sau corpul GitHub (cu logul implicit)', async () => {
  const calls = [];
  const original = {};
  for (const m of ['log', 'info', 'warn', 'error', 'debug']) {
    original[m] = console[m];
    console[m] = (...args) => calls.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a) ?? String(a))).join(' '));
  }
  try {
    const { state, cookie } = await startAuth();
    const fails = [
      async () => { throw new Error(`${SECRET} ${CODE} ${TOKEN}`); },
      githubOk({ error: 'bad_verification_code', error_description: `${CODE} ${SECRET}`, access_token: TOKEN }),
      async () => new Response(`${TOKEN} ${SECRET} nu e json`, { status: 200 }),
      githubOk({ access_token: `${TOKEN}!` }),
      githubOk({}, 500),
    ];
    for (const fetch of fails) {
      // fara `log` injectat: se foloseste cel implicit (console.warn cu motive fixe)
      await handleCallback(req(`/api/cms/callback?state=${state}&code=${CODE}`, { headers: { Cookie: cookie } }), ENV, { fetch, now: () => NOW });
    }
    await callback(state, cookie, { fetch: githubOk({ access_token: TOKEN }) });
  } finally {
    Object.assign(console, original);
  }
  assert.ok(calls.length > 0, 'se logheaza motive fixe');
  for (const line of calls) {
    for (const secret of [TOKEN, SECRET, CODE, CLIENT_ID, 'fakerefresh', 'bad_verification']) assert.ok(!line.includes(secret), `console contine ${secret}: ${line}`);
    assert.match(line, /^cms-oauth: [a-zA-Z ăîșțâ()]+$/u, 'motiv scurt, fix');
  }
});

// ---------- rewrite ----------

const rewrite = (body, { headers = {}, origin = ORIGIN, env = ENV, method = 'POST' } = {}) =>
  handleRewrite(req('/api/cms/rewrite', { origin, method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body }), env);

test('rewrite: succes {text:"[stub] ..."} cu no-store; textul e trimmuit', async () => {
  const r = await rewrite(JSON.stringify({ text: '  Salut lume  ' }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { text: '[stub] Salut lume' });
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  assert.match(r.headers.get('Content-Type'), /^application\/json/);
});

test('rewrite: text invalid => 400 {ok:false}', async () => {
  const bad = [
    '{}', '{"text":1}', '{"text":null}', '{"text":""}', '{"text":"   "}', '{"text":["a"]}', '[]', 'null', '"x"', 'nu json', '',
    JSON.stringify({ text: 'a'.repeat(4001) }),
  ];
  for (const body of bad) {
    const r = await rewrite(body);
    assert.equal(r.status, 400, body.slice(0, 40));
    assert.deepEqual(await r.json(), { ok: false });
  }
  assert.equal((await rewrite(JSON.stringify({ text: 'a'.repeat(4000) }))).status, 200);
});

test('rewrite: corp peste 8 KiB (cu sau fara Content-Length) => 400', async () => {
  const huge = JSON.stringify({ text: 'a', pad: 'b'.repeat(9000) });
  assert.equal((await rewrite(huge)).status, 400);
  assert.equal((await rewrite(JSON.stringify({ text: 'ă'.repeat(4000), pad: 'é'.repeat(100) }))).status, 400, 'octeti, nu caractere');
  assert.equal((await rewrite(huge, { headers: { 'Content-Length': '10' } })).status, 400);
});

test('rewrite: Content-Length declarat mare => 400 fara a citi corpul', async () => {
  const request = {
    method: 'POST',
    url: `${ORIGIN}/api/cms/rewrite`,
    headers: new Headers({ Origin: ORIGIN, 'Content-Type': 'application/json', 'Content-Length': String(8193) }),
    reads: 0,
    text: async () => { request.reads += 1; throw new Error('corpul nu poate fi citit'); },
  };
  const r = await handleRewrite(request, ENV);
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), { ok: false });
  assert.equal(request.reads, 0, 'corpul nu a fost citit');
  // exact la limita: corpul se citeste (aici esueaza la citire => tot 400, dar cu o citire)
  request.headers.set('Content-Length', '8192');
  assert.equal((await handleRewrite(request, ENV)).status, 400);
  assert.equal(request.reads, 1);
});

test('rewrite: Content-Type gresit => 400; Origin lipsa sau strain => 403', async () => {
  assert.equal((await rewrite('{"text":"a"}', { headers: { 'Content-Type': 'text/plain' } })).status, 400);
  assert.equal((await rewrite('{"text":"a"}', { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status, 400);
  const noOrigin = await handleRewrite(new Request(`${ORIGIN}/api/cms/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"a"}' }), ENV);
  assert.equal(noOrigin.status, 403);
  for (const origin of ['https://evil.com', 'null', `${ORIGIN}.evil.com`, 'http://ai17hub-cms.pages.dev', `https://${OLD_HOST}`, `${ORIGIN}/`]) {
    const r = await handleRewrite(new Request(`${ORIGIN}/api/cms/rewrite`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{"text":"a"}' }), ENV);
    assert.equal(r.status, 403, origin);
  }
});

test('rewrite: nicio cerere externa (fetch global neatins)', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => assert.fail('rewrite nu are voie sa faca cereri externe');
  try {
    assert.equal((await rewrite('{"text":"a"}')).status, 200);
  } finally {
    globalThis.fetch = original;
  }
});

test('rewrite: input ostil (HTML/script) e intors ca text JSON, fara interpretare', async () => {
  const r = await rewrite(JSON.stringify({ text: '<img src=x onerror=alert(1)>' }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).text, '[stub] <img src=x onerror=alert(1)>');
  assert.match(r.headers.get('Content-Type'), /json/);
});

// ---------- utilitare ----------

test('timingSafeEqual: egale, diferite, lungimi diferite, tipuri gresite', () => {
  assert.equal(timingSafeEqual('abc', 'abc'), true);
  assert.equal(timingSafeEqual('abc', 'abd'), false);
  assert.equal(timingSafeEqual('abc', 'abcd'), false);
  assert.equal(timingSafeEqual('abc', undefined), false);
  assert.equal(timingSafeEqual(null, null), false);
});

// ---------- contract ----------

test('contract: functions/api/cms/*.js — doar .js, exporta handlere, importa doar din server/; server/cms-oauth.js nu importa nimic', () => {
  const dir = new URL('../functions/api/cms/', import.meta.url);
  const files = readdirSync(dir).sort();
  assert.deepEqual(files, ['auth.js', 'callback.js', 'rewrite.js']);
  for (const name of files) {
    const text = readFileSync(new URL(name, dir), 'utf8');
    assert.match(text, /export const onRequest = /, name);
    const imports = [...text.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
    assert.ok(imports.length > 0, name);
    for (const spec of imports) assert.match(spec, /^\.\.\/\.\.\/\.\.\/server\/[\w-]+\.js$/,`${name}: import nepermis ${spec}`);
    assert.ok(!/\b(process|require)\b/.test(text), name);
  }
  const server = readFileSync(new URL('../server/cms-oauth.js', import.meta.url), 'utf8');
  const serverImports = [...server.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
  assert.deepEqual(serverImports, []);
  assert.ok(!/localStorage|eval\(|new Function|innerHTML/.test(server));
  assert.ok(!/PUBLIC_SITE_STAGE|isPreviewRuntime|site-stage/.test(server), 'runtime-ul nu citeste nicio variabila de etapa');
});

// Parsare simpla a wrangler.toml, fara RegExp dinamic: cheile `nume = "valoare"` de sub antetul sectiunii, pana la urmatorul antet.
const wranglerCode = () =>
  readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8').split('\n').filter((line) => !line.trimStart().startsWith('#')).join('\n');
const wranglerSection = (code, header) => {
  const lines = code.split('\n');
  const start = lines.findIndex((line) => line.trim() === header);
  assert.ok(start >= 0, `${header} lipseste`);
  const values = {};
  for (const line of lines.slice(start + 1)) {
    if (line.trimStart().startsWith('[')) break;
    const m = /^(\w+)\s*=\s*"([^"]*)"/.exec(line);
    if (m) values[m[1]] = m[2];
  }
  return values;
};

// Singura exceptie declarata: client id-ul OAuth traieste doar in [vars] (Production al proiectului `ai17hub-cms`),
// iar preview-urile nu primesc nimic legat de OAuth. Orice alta cheie din [vars] trebuie repetata in preview, cu aceeasi valoare.
const EXCEPT_PREVIEW = ['GITHUB_OAUTH_CLIENT_ID'];
/** Problemele regulii „Pages nu mosteneste [vars]”, pentru doua sectiuni date. */
const previewProblems = (base, preview) => [
  ...Object.keys(base).filter((key) => !EXCEPT_PREVIEW.includes(key) && preview[key] !== base[key]).map((key) => `${key}: lipseste sau difera in preview`),
  ...Object.keys(preview).filter((key) => EXCEPT_PREVIEW.includes(key) || !(key in base)).map((key) => `${key}: nu are ce cauta in preview`),
];

test('contract wrangler.toml: orice cheie din [vars] (in afara de EXCEPT_PREVIEW) se repeta in [env.preview.vars], cu aceeasi valoare (Pages nu mosteneste)', () => {
  const code = wranglerCode();
  const base = wranglerSection(code, '[vars]');
  assert.ok(Object.keys(base).length > 1);
  assert.deepEqual(previewProblems(base, wranglerSection(code, '[env.preview.vars]')), []);
});

test('regula [vars] / preview: accepta o cheie noua repetata in ambele, respinge una doar in [vars] sau cu alta valoare', () => {
  const base = { LEAD_FROM: 'a', LEAD_CONFIRM: 'off', GITHUB_OAUTH_CLIENT_ID: 'x' };
  assert.deepEqual(previewProblems(base, { LEAD_FROM: 'a', LEAD_CONFIRM: 'off' }), []);
  assert.equal(previewProblems(base, { LEAD_FROM: 'a' }).length, 1, 'cheie doar in [vars]');
  assert.equal(previewProblems(base, { LEAD_FROM: 'a', LEAD_CONFIRM: 'on' }).length, 1, 'alta valoare');
  assert.equal(previewProblems(base, { LEAD_FROM: 'a', LEAD_CONFIRM: 'off', GITHUB_OAUTH_CLIENT_ID: 'x' }).length, 1, 'client id in preview');
  assert.equal(previewProblems(base, { LEAD_FROM: 'a', LEAD_CONFIRM: 'off', ALTA: 'y' }).length, 1, 'cheie doar in preview');
});

test('contract wrangler.toml: GITHUB_OAUTH_CLIENT_ID de 20 caractere in [vars], absent din [env.preview.vars]; fara secretul OAuth', () => {
  const code = wranglerCode();
  const base = wranglerSection(code, '[vars]');
  assert.equal(base.GITHUB_OAUTH_CLIENT_ID?.length, 20);
  assert.match(base.GITHUB_OAUTH_CLIENT_ID, /^[A-Za-z0-9.]+$/);
  assert.ok(!('GITHUB_OAUTH_CLIENT_ID' in wranglerSection(code, '[env.preview.vars]')), 'preview-urile nu primesc client id-ul OAuth');
  // Secretul nu apare nicaieri ca setare (nici ca asignare, nici in alta sectiune).
  assert.ok(!/GITHUB_OAUTH_CLIENT_SECRET\s*=/.test(code), 'secretul OAuth nu are ce cauta in wrangler.toml');
});

// QA: forme de origine care ar putea ocoli comparatia exacta cu originea editorului (ai17hub-cms.pages.dev).
test('origine: host cu userinfo, backslash, fragment, alias de branch si hash de deployment => respins; port implicit si majuscule => normalizate', () => {
  for (const url of [
    'https://ai17hub-cms.pages.dev@evil.com/api/cms/auth',
    'https://evil.com\\@ai17hub-cms.pages.dev/api/cms/auth',
    'https://ai17hub-cms.pages.dev:80/api/cms/auth',
    'https://ai17hub-cms.pages.dev:0/api/cms/auth',
    'https://cms-sandbox.ai17hub-cms.pages.dev/api/cms/auth',
    'https://0a1b2c3d.ai17hub-cms.pages.dev/api/cms/auth',
    'https://cms-pages-x.ai17hub-cms.pages.dev/api/cms/auth',
    'https://ai17hub-cms.pages.dev./api/cms/auth',
    'https://ai17hub-cms.pages.dev%00/api/cms/auth',
  ]) {
    assert.equal(allowedOrigin({ url, method: 'GET', headers: new Headers() }), null, url);
  }
  // Portul implicit al https se normalizeaza la aceeasi origine; nu e o origine diferita.
  assert.equal(allowedOrigin(new Request('https://ai17hub-cms.pages.dev:443/api/cms/auth'))?.origin, 'https://ai17hub-cms.pages.dev');
});

test('origine: pe aliasul de branch si pe hash de deployment, auth/callback/rewrite dau 404 identic, fara cookie si fara Location', async () => {
  for (const origin of ['https://cms-sandbox.ai17hub-cms.pages.dev', 'https://0a1b2c3d.ai17hub-cms.pages.dev']) {
    for (const handler of [handleAuth, handleCallback]) {
      const r = await handler(req('/api/cms/auth?provider=github', { origin }), ENV, baseDeps());
      assert.equal(r.status, 404, origin);
      assert.equal(r.headers.get('Location'), null, origin);
      assert.equal(r.headers.get('Set-Cookie'), null, origin);
    }
    assert.equal((await handleRewrite(rewriteReq(origin), ENV)).status, 404, origin);
  }
});
