// Proxy OAuth pentru Decap CMS (GitHub App `ai17-cms-test`), doar pe originea editorului (proiectul Pages `ai17hub-cms`). JS pur ESM, fara dependente.
// Wrapperele subtiri stau in functions/api/cms/{auth,callback,rewrite}.js; runtime-ul (fetch, ceas, random) vine
// in parametri, ca logica sa se poata testa cu node --test, fara retea.
//
// - Garda (auth, callback si rewrite): nu citeste nicio variabila de etapa. 404 generic (acelasi corp pentru toate
//   cauzele, inainte de verificarea metodei) daca originea cererii nu e una permisa SAU lipsesc
//   GITHUB_OAUTH_CLIENT_ID / GITHUB_OAUTH_CLIENT_SECRET (siruri nevide). Pe productie (ai17hub.ro) originea nu
//   se potriveste, deci functiile raspund mereu 404, oricare ar fi variabilele.
// - Originea de incredere = DOAR `new URL(request.url).origin`, dupa validare; headerele Host/Origin/Referer venite
//   de la client nu se folosesc la redirect sau la targetOrigin.
// - Scope-ul nu se trimite la GitHub (permisiunile vin din aplicatie). Tokenul de utilizator expira la 8 h: nu se
//   stocheaza, iar refresh_token / expires_in din raspunsul GitHub se ignora (nu ajung la client).
// - Nu se logheaza niciodata token, cod, secret sau corpul raspunsului GitHub: doar motive scurte, fixe.
/** Singura origine publica permisa (sandbox); aceeasi valoare ca `backend.base_url` din cms/admin/config.yml (test de coerenta). */
export const CMS_SANDBOX_ORIGIN = 'https://ai17hub-cms.pages.dev';
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
const STATE_LABEL = 'cms-oauth-state-v1';
const STATE_TTL_MS = 300_000;
const COOKIE_HOST = '__Host-cms_oauth_state';
const COOKIE_LOCAL = 'cms_oauth_state';
const CODE_RE = /^[A-Za-z0-9_-]{1,256}$/;
const STATE_RE = /^[A-Za-z0-9_-]{43}$/;
const TOKEN_RE = /^[A-Za-z0-9_]{20,255}$/;
const GITHUB_AUTHORIZE = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN = 'https://github.com/login/oauth/access_token';
const EXCHANGE_TIMEOUT_MS = 8000;
const MAX_GITHUB_BODY = 65_536;
export const REWRITE_MAX_BODY = 8192;
export const REWRITE_MAX_TEXT = 4000;

const encoder = new TextEncoder();

/** @typedef {{ fetch: typeof fetch, now: () => number, randomBytes: (n: number) => Uint8Array, log: (reason: string) => void }} Deps */
/** @returns {Deps} */
export const defaultDeps = () => ({
  fetch: (...args) => globalThis.fetch(...args),
  now: () => Date.now(),
  randomBytes: (n) => globalThis.crypto.getRandomValues(new Uint8Array(n)),
  log: (reason) => console.warn(`cms-oauth: ${reason}`),
});

// ---------- raspunsuri ----------

// Fara Cross-Origin-Opener-Policy, intentionat: callback-ul ruleaza in popup-ul deschis din editor si venit de la
// github.com (fara COOP). `same-origin-allow-popups` pe raspunsul callback-ului schimba grupul de browsing contexts
// si `window.opener` devine null, deci tokenul nu mai ajunge la Decap. COOP-ul ramane doar pe `/admin/*` (_headers).
const securityHeaders = (extra = {}) => ({
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  ...extra,
});

/** 404 generic: acelasi corp indiferent de cauza. */
const notFound = () => new Response('Not found', { status: 404, headers: securityHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }) });

const methodNotAllowed = (allow) =>
  new Response('Method not allowed', { status: 405, headers: securityHeaders({ 'Content-Type': 'text/plain; charset=utf-8', Allow: allow }) });

const json = (body, status, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: securityHeaders({ 'Content-Type': 'application/json; charset=utf-8', ...extra }) });

/** Pagina de eroare: text fix, fara date interpolate. */
const ERROR_PAGE =
  '<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Autentificare esuata</title></head>' +
  '<body><p>Autentificarea nu a reusit. Inchide fereastra si incearca din nou din editor.</p></body></html>';

const errorPage = (status, extra = {}) =>
  new Response(ERROR_PAGE, { status, headers: securityHeaders({ 'Content-Type': 'text/html; charset=utf-8', ...extra }) });

// ---------- origine si garda ----------

/**
 * Originea cererii, validata: EXACT CMS_SANDBOX_ORIGIN sau http(s)://localhost / 127.0.0.1 (dezvoltare locala).
 * Se foloseste doar request.url (nu headerele). Intoarce null daca nu e permisa.
 * @param {Request} request
 * @returns {{ origin: string, local: boolean } | null}
 */
export function allowedOrigin(request) {
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  // Nicio cerere reala nu are userinfo in URL; o respingem (origin exact, fara surprize de parsare).
  if (url.username !== '' || url.password !== '') return null;
  if (LOCAL_HOSTS.includes(url.hostname)) {
    return url.protocol === 'http:' || url.protocol === 'https:' ? { origin: url.origin, local: true } : null;
  }
  if (url.origin === CMS_SANDBOX_ORIGIN) return { origin: url.origin, local: false };
  return null;
}

const hasOAuthCredentials = (env) =>
  typeof env?.GITHUB_OAUTH_CLIENT_ID === 'string' && env.GITHUB_OAUTH_CLIENT_ID !== '' &&
  typeof env?.GITHUB_OAUTH_CLIENT_SECRET === 'string' && env.GITHUB_OAUTH_CLIENT_SECRET !== '';

/**
 * @returns {{ response: Response } | { origin: string, local: boolean }} raspunsul de oprire, sau originea validata
 */
function guard(request, env, { method }) {
  // Nicio variabila de etapa: functiile raspund doar pe originea sandbox-ului (sau local) si cu credentiale OAuth.
  // Orice alta situatie => acelasi 404, inainte de verificarea metodei.
  const allowed = allowedOrigin(request);
  if (allowed === null || !hasOAuthCredentials(env)) return { response: notFound() };
  if (request.method !== method) return { response: methodNotAllowed(method) };
  return allowed;
}

// ---------- cripto ----------

const toBase64Url = (bytes) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (text) => {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  try {
    return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

const hmacKey = (keyBytes, usages) => globalThis.crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, usages);

/** Cheia de semnare a state-ului: HMAC(secret, "cms-oauth-state-v1"), separata de orice alta folosire a secretului. */
async function stateKey(secret) {
  const root = await hmacKey(encoder.encode(secret), ['sign']);
  const derived = await globalThis.crypto.subtle.sign('HMAC', root, encoder.encode(STATE_LABEL));
  return hmacKey(new Uint8Array(derived), ['sign', 'verify']);
}

/** Comparatie in timp constant a doua siruri (lungimile nu sunt secrete). */
export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const cookieName = (local, origin) => (local && origin.startsWith('http:') ? COOKIE_LOCAL : COOKIE_HOST);

function cookieHeader(name, value, { maxAge, secure }) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; ${secure ? 'Secure; ' : ''}SameSite=Lax`;
}

function readCookie(request, name) {
  const header = request.headers.get('Cookie');
  if (header === null) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/** Cookie `state.expiraLa.HMAC`: true doar daca semnatura e valida, neexpirata si state-ul coincide cu cel din query. */
async function verifyStateCookie(value, queryState, secret, now) {
  if (typeof value !== 'string' || typeof queryState !== 'string' || !STATE_RE.test(queryState)) return false;
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  const [state, expires, mac] = parts;
  if (!STATE_RE.test(state) || !/^\d{1,16}$/.test(expires)) return false;
  const macBytes = fromBase64Url(mac);
  if (macBytes === null) return false;
  const key = await stateKey(secret);
  const valid = await globalThis.crypto.subtle.verify('HMAC', key, macBytes, encoder.encode(`${state}.${expires}`));
  if (!valid) return false;
  if (Number(expires) <= now) return false;
  return timingSafeEqual(state, queryState);
}

// ---------- /api/cms/auth ----------

/**
 * @param {Request} request
 * @param {Record<string, unknown>} env
 * @param {Partial<Deps>} [overrides]
 */
export async function handleAuth(request, env, overrides = {}) {
  const deps = { ...defaultDeps(), ...overrides };
  const g = guard(request, env, { method: 'GET' });
  if ('response' in g) return g.response;
  // Doar provider=github; `scope` si `site_id` din query se ignora complet.
  if (new URL(request.url).searchParams.get('provider') !== 'github') return json({ ok: false }, 400);

  const state = toBase64Url(deps.randomBytes(32));
  const expires = deps.now() + STATE_TTL_MS;
  const key = await stateKey(env.GITHUB_OAUTH_CLIENT_SECRET);
  const mac = toBase64Url(new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(`${state}.${expires}`))));

  const target = new URL(GITHUB_AUTHORIZE);
  target.search = new URLSearchParams({
    client_id: env.GITHUB_OAUTH_CLIENT_ID,
    redirect_uri: `${g.origin}/api/cms/callback`,
    state,
    allow_signup: 'false',
  }).toString();

  const secure = !g.origin.startsWith('http:');
  return new Response(null, {
    status: 302,
    headers: securityHeaders({
      Location: target.toString(),
      'Set-Cookie': cookieHeader(cookieName(g.local, g.origin), `${state}.${expires}.${mac}`, { maxAge: STATE_TTL_MS / 1000, secure }),
    }),
  });
}

// ---------- /api/cms/callback ----------

// `<`, `>`, `&` si separatoarele de linie U+2028 / U+2029 (construite din coduri, ca sa nu apara literal in sursa).
const UNSAFE_IN_SCRIPT = new RegExp(`[<>&${String.fromCodePoint(0x2028, 0x2029)}]`, 'g');

/** JSON sigur pentru inserare intr-un <script>: `<`, `>`, `&`, U+2028/2029 devin escape-uri \uXXXX. */
export function scriptSafeJson(value) {
  return JSON.stringify(value).replace(UNSAFE_IN_SCRIPT, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * Pagina de succes: livreaza tokenul la Decap prin postMessage, strict catre `origin`.
 *
 * Raspunsul Decap la handshake se accepta doar dupa `event.origin` (exact originea admin-ului) si continut; NU dupa
 * `event.source`. In WebKit (Safari), raspunsul trimis de editor catre popup soseste cu `event.source` egal cu popup-ul
 * insusi, nu cu `window.opener`, deci o verificare `source === opener` respinge handshake-ul si tokenul nu mai pleaca
 * (popup-ul ramane deschis, editorul ramane pe ecranul de login). Nu se pierde nicio garantie: tokenul se trimite
 * doar catre `window.opener`, cu `targetOrigin` = originea exacta (niciodata `*`), iar un expeditor cu aceeasi origine
 * are oricum acces la tot ce are popup-ul.
 */
export function successPage(token, origin, nonce) {
  const data = scriptSafeJson({ token, origin, provider: 'github' });
  const script =
    `(function(){var d=${data};var o=d.origin;var w=window.opener;` +
    `if(!w){document.getElementById('msg').textContent='Autentificare reusita, dar fereastra editorului nu mai este legata. Inchide fereastra si reincearca din editor.';return;}` +
    `window.addEventListener('message',function(e){` +
    `if(e.origin!==o||e.data!=='authorizing:'+d.provider)return;` +
    `w.postMessage('authorization:'+d.provider+':success:'+JSON.stringify({token:d.token,provider:d.provider}),o);` +
    `window.close();});` +
    `w.postMessage('authorizing:'+d.provider,o);})();`;
  const html =
    '<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Autentificare</title></head>' +
    `<body><p id="msg">Autentificare reusita. Fereastra se inchide.</p><script nonce="${nonce}">${script}</script></body></html>`;
  return new Response(html, {
    status: 200,
    headers: securityHeaders({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    }),
  });
}

/** Schimbul codului pe server. Intoarce tokenul sau null (motivul se logheaza fix, fara date). */
async function exchangeCode(code, env, origin, deps) {
  let response;
  try {
    response = await deps.fetch(GITHUB_TOKEN, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: env.GITHUB_OAUTH_CLIENT_ID,
        client_secret: env.GITHUB_OAUTH_CLIENT_SECRET,
        code,
        redirect_uri: `${origin}/api/cms/callback`,
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
    });
  } catch {
    deps.log('schimbul de cod a esuat (retea sau timeout)');
    return null;
  }
  if (!response || response.status !== 200) {
    deps.log('GitHub a raspuns cu status neasteptat');
    return null;
  }
  let data;
  try {
    const text = await response.text();
    if (text.length > MAX_GITHUB_BODY) throw new Error('prea mare');
    data = JSON.parse(text);
  } catch {
    deps.log('raspuns GitHub invalid (nu e JSON)');
    return null;
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data) || 'error' in data) {
    deps.log('GitHub a refuzat codul');
    return null;
  }
  if (typeof data.access_token !== 'string' || !TOKEN_RE.test(data.access_token)) {
    deps.log('token lipsa sau cu format invalid');
    return null;
  }
  return data.access_token;
}

/**
 * @param {Request} request
 * @param {Record<string, unknown>} env
 * @param {Partial<Deps>} [overrides]
 */
export async function handleCallback(request, env, overrides = {}) {
  const deps = { ...defaultDeps(), ...overrides };
  const g = guard(request, env, { method: 'GET' });
  if ('response' in g) return g.response;

  const clear = { 'Set-Cookie': cookieHeader(cookieName(g.local, g.origin), '', { maxAge: 0, secure: !g.origin.startsWith('http:') }) };
  const params = new URL(request.url).searchParams;

  const cookieValue = readCookie(request, cookieName(g.local, g.origin));
  const stateOk = await verifyStateCookie(cookieValue, params.get('state'), env.GITHUB_OAUTH_CLIENT_SECRET, deps.now());
  if (!stateOk) return errorPage(400, clear);
  if (params.has('error')) return errorPage(400, clear);
  const code = params.get('code');
  if (code === null || !CODE_RE.test(code)) return errorPage(400, clear);

  const token = await exchangeCode(code, env, g.origin, deps);
  if (token === null) return errorPage(502, clear);

  const nonce = toBase64Url(deps.randomBytes(16));
  const page = successPage(token, g.origin, nonce);
  page.headers.set('Set-Cookie', clear['Set-Cookie']);
  return page;
}

// ---------- /api/cms/rewrite (STUB) ----------

/**
 * STUB: nu face nicio cerere externa, intoarce textul prefixat. Varianta reala cere Cloudflare Access + validarea
 * JWT-ului + un plafon de utilizare (ADR 0008); pana atunci endpoint-ul raspunde doar pe originea sandbox, cu credentiale OAuth.
 * @param {Request} request
 * @param {Record<string, unknown>} env
 */
export async function handleRewrite(request, env) {
  const g = guard(request, env, { method: 'POST' });
  if ('response' in g) return g.response;
  // Same-origin: un POST din browser are Origin; lipsa lui sau o alta origine => 403.
  if (request.headers.get('Origin') !== g.origin) return json({ ok: false }, 403);
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) return json({ ok: false }, 400);
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > REWRITE_MAX_BODY) return json({ ok: false }, 400);

  let raw;
  try {
    raw = await request.text();
  } catch {
    return json({ ok: false }, 400);
  }
  if (encoder.encode(raw).byteLength > REWRITE_MAX_BODY) return json({ ok: false }, 400);
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ ok: false }, 400);
  }
  const text = payload !== null && typeof payload === 'object' ? payload.text : undefined;
  if (typeof text !== 'string' || text.trim() === '' || text.length > REWRITE_MAX_TEXT) return json({ ok: false }, 400);
  return json({ text: `[stub] ${text.trim()}` }, 200);
}
