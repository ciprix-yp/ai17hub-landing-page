// Logica formularului de pre-lansare (POST /api/lead), folosita de functions/api/lead.js.
// Fara dependente externe: ruleaza in Cloudflare Pages Functions si in `node --test`.
// Tot ce tine de runtime (fetch, D1, ceas, waitUntil) intra prin parametri, ca sa poata fi inlocuit in teste.

import { isValidEmail } from '../src/lib/email.js';
import { parsePhone, assumedRomanianPrefix } from '../src/lib/phone.js';
import { buildConfirmEmail, confirmIdempotencyKey, CONFIRM_REPLY_TO } from './confirm-email.js';

export const MAX_BODY_BYTES = 8 * 1024;
export const MAX_LEADS_PER_IP_PER_HOUR = 20;
export const IP_RETENTION_MS = 24 * 3_600_000;
export const EMAIL_CONFIRM_WINDOW_MS = 24 * 3_600_000;
/** Plafon global: peste atatea confirmari trimise in ultima ora, restul se omit (notificarea interna merge mereu). */
export const MAX_CONFIRMATIONS_PER_HOUR = 30;
// Data publicarii politicii de confidentialitate = DATA_PUBLICARII din src/lib/firm.js (azi 2026-12-09).
// Se tine in pas cu ea; tests/legal-consistency.test.mjs pica daca difera. Nu importam firm.js aici: serverul
// ruleaza in Pages Functions, separat de build-ul site-ului.
export const CONSENT_VERSION = 'confidentialitate-2026-12-09';
export const SOURCE = 'landing-prelaunch';
export const INTERESTS = ['incubare', 'partener', 'evenimente', 'lab', 'curios'];
/** Limbile formularului (pagina `/` = ro, `/en/` = en). */
const FORM_LANGS = ['ro', 'en'];

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const RESEND_URL = 'https://api.resend.com/emails';
const PRODUCTION_HOSTS = ['ai17hub.ro', 'www.ai17hub.ro'];
const PRODUCTION_ORIGINS = PRODUCTION_HOSTS.map((host) => `https://${host}`);
// Preview: dezvoltare locala si deploymenturile Pages (un singur nivel de subdomeniu, ca sa nu intre `a.b.` sau sufixe straine).
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const PREVIEW_PAGES_HOST = /^[a-z0-9-]+\.ai17hub-landing-page\.pages\.dev$/;
// Cheile de test Cloudflare (Turnstile): secretul are forma asta; siteverify raspunde cu acest hostname.
const TEST_SECRET_KEY = /^[123]x0+AA$/;
const TEST_HOSTNAME = 'example.com';
const FETCH_TIMEOUT_MS = 8000;
const RETRY_DELAY_MS = 1000;
// Caractere de control, zero-width si bidi (inclusiv separatoarele de linie Unicode): nu au ce cauta in nume/companie.
// TAB-ul se transforma intai in spatiu (TAB_RE), deci nu se respinge.
const TAB_RE = /\t/g;
const CONTROL_OR_BIDI = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/;
const DEFAULT_TO = 'office@ai17hub.ro';
const DEFAULT_FROM = 'AI17 HUB <noreply@ai17hub.ro>';
// Numele campului-capcana: identic in CaptureForm.astro si CaptureFormScript.astro (test de contract).
// Neutru, ca managerii de parole sa nu-l completeze; vechiul `website` se ignora (pagini din cache).
export const HONEYPOT_FIELD = 'hp_x7';
const UTM_REGEX = /^[\w.-]{1,100}$/;
const TOKEN_MAX_LENGTH = 2048;

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    // _headers din Pages nu se aplica raspunsurilor din Functions: HSTS si nosniff se pun aici (aceeasi valoare ca in public/_headers).
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...extraHeaders,
    },
  });
}

const fail = (error, status) => jsonResponse({ ok: false, error }, status);

/** Calea exacta a endpointului. */
export const LEAD_PATH = '/api/lead';

/**
 * Pages rutează `/api/lead` și `/api/lead/` către aceeași funcție, deci o regulă WAF pe cale exactă s-ar ocoli
 * cu variante ale căii. Orice cale diferită de LEAD_PATH primește 404 JSON (aceleași antete), înainte de orice altceva.
 * @param {Request} request
 * @returns {Response | null} 404 dacă pathname nu e exact LEAD_PATH, altfel null
 */
export function rejectOtherPaths(request) {
  let pathname;
  try {
    pathname = new URL(request.url).pathname;
  } catch (_error) {
    return fail('not_found', 404);
  }
  return pathname === LEAD_PATH ? null : fail('not_found', 404);
}

/** Un singur rand, fara CR/LF si fara caractere de control (subiecte de email). */
export const oneLine = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();

/** Mediul se decide dupa hostul cererii: productia e ai17hub.ro si www.ai17hub.ro; orice alt host e "preview". */
export function environmentOf(hostname) {
  return PRODUCTION_HOSTS.includes(hostname) ? 'production' : 'preview';
}

const isTestSecret = (secret) => typeof secret === 'string' && TEST_SECRET_KEY.test(secret);

/**
 * Cheia de rate limit: IPv4 ca atare, IPv6 ca prefix /64 normalizat (forme comprimate `::` expandate).
 * IPv4 mapat in IPv6 (::ffff:a.b.c.d) devine IPv4. Intoarce null pentru orice nu e adresa valida.
 */
export function rateLimitKey(raw) {
  const octets = (text) => {
    const parts = text.split('.').map(Number);
    return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? parts : null;
  };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(raw)) return octets(raw) ? raw : null;
  if (!raw.includes(':')) return null;
  let text = raw.toLowerCase();
  const v4 = text.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) {
    const o = octets(v4[2]);
    if (!o) return null;
    text = `${v4[1]}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const list = (s) => (s === '' ? [] : s.split(':'));
  let groups;
  if (halves.length === 2) {
    const head = list(halves[0]);
    const tail = list(halves[1]);
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array(missing).fill('0'), ...tail];
  } else {
    groups = list(text);
  }
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  const values = groups.map((g) => parseInt(g, 16));
  if (values.slice(0, 5).every((n) => n === 0) && values[5] === 0xffff) {
    return `${values[6] >> 8}.${values[6] & 255}.${values[7] >> 8}.${values[7] & 255}`;
  }
  return `${groups.slice(0, 4).map((g) => g.padStart(4, '0')).join(':')}::/64`;
}

/**
 * Citeste corpul cu limita reala: numara octetii pe masura ce vin si renunta la depasire.
 * @returns {Promise<string | null>} textul, sau null daca a depasit limita
 */
async function readBodyLimited(request, maxBytes) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * Browserul trimite Origin la orice POST facut cu fetch; un script fara Origin sau de pe alt site e refuzat.
 * Productia accepta DOAR ai17hub.ro / www.ai17hub.ro (https, fara port); previewul doar localhost si
 * `<ceva>.ai17hub-landing-page.pages.dev` (https), mereu cu Origin == originea cererii.
 */
export function isSameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (origin === null) return false;
  let url;
  try {
    url = new URL(request.url);
  } catch (_error) {
    return false;
  }
  if (origin !== url.origin) return false;
  if (environmentOf(url.hostname) === 'production') return PRODUCTION_ORIGINS.includes(origin);
  if (LOCAL_HOSTS.includes(url.hostname)) return url.protocol === 'http:' || url.protocol === 'https:';
  return url.protocol === 'https:' && url.port === '' && PREVIEW_PAGES_HOST.test(url.hostname);
}

function trimmed(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Valideaza corpul cererii si intoarce doar campurile cunoscute; orice altceva trimis de browser se ignora
 * (gdpr_timestamp, source, consent_version le pune serverul).
 * @returns {{ ok: true, lead: object } | { ok: false, error: 'name'|'email'|'phone'|'interest'|'gdpr'|'invalid' }}
 */
export function parseLead(payload) {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return { ok: false, error: 'invalid' };
  const name = trimmed(payload.name).replace(TAB_RE, ' ');
  if (name.length < 1 || name.length > 120 || CONTROL_OR_BIDI.test(name)) return { ok: false, error: 'name' };
  const email = trimmed(payload.email);
  if (!isValidEmail(email)) return { ok: false, error: 'email' };
  // Telefon optional (src/lib/phone.js, aceleasi reguli ca la client): lipsa/null/gol => null; format gresit sau
  // non-string => 'phone'. Valoarea e normalizata (+40..., cifre). Nu se stocheaza (D1 dezactivat): ajunge doar in notificare.
  const parsedPhone = parsePhone(payload.phone);
  if (!parsedPhone.ok) return { ok: false, error: 'phone' };
  // Când normalizarea a adăugat +40 (0 + 9 cifre), păstrăm și textul introdus (doar [0-9 +().-], max 30, un rând):
  // un număr străin în format național (06 12 34 56 78) nu se pierde. Ajunge doar în rândul „Telefon” al notificării.
  const phoneInput = parsedPhone.value !== null && assumedRomanianPrefix(payload.phone) ? payload.phone.trim() : null;
  if (typeof payload.interest !== 'string' || !INTERESTS.includes(payload.interest)) return { ok: false, error: 'interest' };
  if (payload.gdpr !== true) return { ok: false, error: 'gdpr' };

  let company = null;
  if (payload.company !== undefined && payload.company !== null) {
    if (typeof payload.company !== 'string') return { ok: false, error: 'invalid' };
    company = payload.company.replace(TAB_RE, ' ').trim() || null;
    if (company !== null && (company.length > 200 || CONTROL_OR_BIDI.test(company))) return { ok: false, error: 'invalid' };
  }
  // Limba formularului: optionala, doar 'ro' sau 'en' (sensibil la majuscule); lipsa sau null => 'ro'; orice altceva => invalid.
  let lang = 'ro';
  if (payload.lang !== undefined && payload.lang !== null) {
    if (typeof payload.lang !== 'string' || !FORM_LANGS.includes(payload.lang)) return { ok: false, error: 'invalid' };
    lang = payload.lang;
  }
  // Valorile UTM care nu respecta formatul se arunca (nu pierdem un lead din cauza unei campanii cu caractere ciudate).
  const utm = (value) => (typeof value === 'string' && UTM_REGEX.test(value) ? value : null);
  return {
    ok: true,
    lead: {
      name,
      email,
      phone: parsedPhone.value,
      phoneInput,
      interest: payload.interest,
      company,
      lang,
      utm_source: utm(payload.utm_source),
      utm_medium: utm(payload.utm_medium),
      utm_campaign: utm(payload.utm_campaign),
    },
  };
}

/** Emailul pentru echipa: doar text (nu HTML), subiect pe un singur rand. */
export function notifyEmail(lead) {
  // Previewul nu trimite niciodata email (poarta din sendEmail), deci nu exista variante de test.
  const subject = oneLine(`[ai17hub] Lead nou (${lead.interest}): ${lead.name}`).slice(0, 180);
  // Telefon normalizat; dacă normalizarea a presupus +40, și textul introdus (un număr străin în format național nu se pierde).
  const introdus = lead.phone && lead.phoneInput ? ` (introdus: ${oneLine(lead.phoneInput)})` : '';
  const phoneLine = lead.phone ? `${oneLine(lead.phone)}${introdus}` : '-';
  const lines = [
    'Lead nou de pe site',
    '',
    `Nume: ${oneLine(lead.name)}`,
    `Email: ${oneLine(lead.email)}`,
    `Telefon: ${phoneLine}`,
    `Companie: ${lead.company ? oneLine(lead.company) : '-'}`,
    `Interes: ${lead.interest}`,
    `UTM: ${[lead.utm_source, lead.utm_medium, lead.utm_campaign].map((v) => v ?? '-').join(' / ')}`,
    `Acord GDPR: ${lead.consentAt} (${CONSENT_VERSION})`,
    `Sursa: ${SOURCE}`,
    `Limba formularului: ${lead.lang === 'en' ? 'EN' : 'RO'}`, // notificarea ramane in romana, indiferent de limba formularului
    `ID: ${lead.id}`,
    '',
    'Raspunde direct la acest email ca sa-i scrii persoanei (Reply-To).',
  ];
  return { subject, text: lines.join('\n') };
}

/** Confirmarea catre vizitator: text fix (RO/EN dupa `lang`), fara campurile lui. Continutul e in server/confirm-email.js. */
export function confirmEmail(lang = 'ro') {
  return buildConfirmEmail(lang);
}

const addressList = (value) => String(value || '').split(',').map((s) => s.trim()).filter(Boolean);

/** Lista de destinatari; goala (sau doar virgule/spatii) => implicitul, aplicat DUPA parsare. */
const recipients = (value) => {
  const list = addressList(value);
  return list.length > 0 ? list : [DEFAULT_TO];
};

/**
 * Erorile 409 Resend tratate silentios DOAR pe confirmarea fara D1 (mesaje fixe, fara date personale):
 * `invalid_idempotent_request` = cheia (aceeasi casuta) a fost folosita in 24 h cu alt corp => deja confirmat;
 * `concurrent_idempotent_requests` = o cerere cu aceeasi cheie e in curs => stare necunoscuta (poate a plecat, poate nu).
 * Orice alt 409 sau alt status ramane eroare.
 */
const IDEMPOTENCY_CONFLICTS = new Map([
  ['invalid_idempotent_request', 'lead: confirmare omisa, casuta a primit deja una in ultimele 24 h'],
  ['concurrent_idempotent_requests', 'lead: confirmare omisa, stare necunoscuta (o cerere cu aceeasi cheie e in curs)'],
]);

/** Valorile LEAD_CONFIRM care opresc confirmarea (dupa trim + litere mici): tolerant la scriere in dashboard / wrangler.toml. */
const CONFIRM_OFF_VALUES = new Set(['off', 'false', '0', 'no']);
const OWN_EMAIL_DOMAIN = 'ai17hub.ro';

/** Confirmarea se trimite doar daca nu e oprita (LEAD_CONFIRM) si adresa nu e din domeniul propriu (fara bucle/zgomot). */
function confirmWanted(env, lead) {
  if (CONFIRM_OFF_VALUES.has(String(env.LEAD_CONFIRM ?? '').trim().toLowerCase())) return false;
  return lead.emailKey.slice(lead.emailKey.lastIndexOf('@') + 1) !== OWN_EMAIL_DOMAIN;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Numele erorii Resend (ex. `daily_quota_exceeded`), doar daca are forma asteptata: niciodata mesajul (poate contine adrese). */
async function resendErrorName(response) {
  try {
    const name = (await response.json())?.name;
    return typeof name === 'string' && /^[a-z_]{1,50}$/.test(name) ? name : '';
  } catch (_error) {
    return '';
  }
}

/**
 * Trimite un email prin Resend. In afara productiei NU trimite niciodata (nici cu RESEND_API_KEY setat): doar loghează,
 * fara date personale. Poarta e prima instrucțiune, inaintea citirii cheii.
 * O singura reincercare (dupa ~1 s, acelasi corp si aceeasi cheie de idempotenta) la timeout, eroare de retea sau 5xx;
 * niciodata pe 4xx (401/403/409/422/429). Buget per email: 8 s + 1 s + 8 s = 17 s; notificarea si confirmarea ruleaza
 * IN PARALEL (sendBoth), deci 17 s in total pe calea waitUntil. Pe calea sincrona (fara D1) se aduna siteverify (8 s):
 * 8 + 17 = 25 s din cele 30 s ale clientului.
 * 409 la reincercare (`concurrent_idempotent_requests`): daca primul apel a expirat la noi dar Resend il mai
 * proceseaza, a doua cerere cu aceeasi cheie poate primi 409. Pe NOTIFICARE si pe confirmarea cu D1 se trateaza ca
 * orice 4xx: EROARE vizibila (cererea esueaza pe calea sincrona, se noteaza in email_error pe cea cu D1), niciodata
 * succes fals. Doar confirmarea fara D1 (`dedupe409`) trateaza silentios cele doua 409 din IDEMPOTENCY_CONFLICTS.
 * @returns {Promise<boolean>} true daca a plecat efectiv; false daca a fost doar logat
 */
async function sendEmail(
  env,
  fetchFn,
  { id, kind, to, replyTo, subject, text, html, mailHeaders, idempotencyKey, dedupe409 },
  environment,
  sleep = defaultSleep,
) {
  if (environment !== 'production') {
    console.log(`lead: email ${kind} simulat (preview), nu a plecat nimic, id=${id}`);
    return false;
  }
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY lipseste');
  // Corpul se serializeaza O data: reincercarea trimite exact aceiasi octeti.
  const body = JSON.stringify({
    from: env.LEAD_FROM || DEFAULT_FROM,
    to,
    ...(replyTo ? { reply_to: replyTo } : {}),
    subject,
    text,
    ...(html ? { html } : {}),
    ...(mailHeaders ? { headers: mailHeaders } : {}),
  });
  const headers = {
    Authorization: `Bearer ${env.RESEND_API_KEY}`,
    'Content-Type': 'application/json',
    'Idempotency-Key': idempotencyKey ?? `lead-${kind}-${id}`,
  };
  for (let attempt = 1; ; attempt += 1) {
    let response;
    try {
      response = await fetchFn(RESEND_URL, { method: 'POST', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers, body });
    } catch (error) {
      if (attempt >= 2) throw error;
      console.warn(`lead: Resend ${kind} fara raspuns (${error?.name ?? 'eroare'}), reincerc o data`);
      await sleep(RETRY_DELAY_MS);
      continue;
    }
    if (response.ok) return true;
    const name = await resendErrorName(response);
    // Confirmarea fara D1: aceeasi cheie (aceeasi casuta) in 24 h => Resend raspunde 409. Nu e eroare: casuta a primit
    // deja confirmarea (payload diferit, `invalid_idempotent_request`) sau una e in curs (`concurrent_idempotent_requests`).
    const conflictNote = dedupe409 && response.status === 409 ? IDEMPOTENCY_CONFLICTS.get(name) : undefined;
    if (conflictNote) {
      console.log(conflictNote);
      return false;
    }
    console.error(['lead: Resend', kind, 'a raspuns', response.status, name].filter(Boolean).join(' '));
    if (response.status < 500 || attempt >= 2) throw new Error(`Resend HTTP ${response.status}`);
    await sleep(RETRY_DELAY_MS);
  }
}

/** Confirmarea catre vizitator: decizia (productie, salvat, primul pe email_key, sub plafon) o ia shouldConfirm. */
const confirmAllowed = (lead) => lead.sendConfirm === true && lead.environment === 'production';

const sendNotify = (env, fetchFn, lead, sleep) =>
  sendEmail(
    env,
    fetchFn,
    { id: lead.id, kind: 'notify', to: recipients(env.LEAD_NOTIFY_TO), replyTo: lead.email, ...notifyEmail(lead) },
    lead.environment,
    sleep,
  );

/** Confirmarea cu D1: aceeasi continut RO/EN, cheia de idempotenta pe id-ul lead-ului (dedupe-ul il face D1). */
const sendConfirm = (env, fetchFn, lead, sleep) => {
  const { headers, ...mail } = confirmEmail(lead.lang);
  return sendEmail(
    env,
    fetchFn,
    { id: lead.id, kind: 'confirm', to: [lead.email], replyTo: recipients(env.LEAD_NOTIFY_TO)[0], mailHeaders: headers, ...mail },
    lead.environment,
    sleep,
  );
};

/** Doar numele/mesajul erorilor proprii; nimic din raspunsuri sau din obiecte care ar putea contine adrese. */
const safeErrorLabel = (error) => {
  const message = String(error?.message ?? '');
  return /^(Resend HTTP \d{3}|RESEND_API_KEY lipseste)$/.test(message) ? message : (error?.name ?? 'eroare');
};

/**
 * Confirmarea FARA D1 (nu stocam nimic): best-effort, dupa ce notificarea a reusit. Dedupe prin cheia de idempotenta
 * Resend derivata din emailul normalizat (24 h). Nu arunca niciodata si nu logheaza adrese.
 */
async function sendConfirmNoDb(env, fetchFn, lead, sleep) {
  try {
    const { headers, ...mail } = confirmEmail(lead.lang);
    await sendEmail(
      env,
      fetchFn,
      {
        id: lead.id,
        kind: 'confirm',
        to: [lead.email],
        replyTo: CONFIRM_REPLY_TO,
        mailHeaders: headers,
        idempotencyKey: await confirmIdempotencyKey(lead.emailKey),
        dedupe409: true,
        ...mail,
      },
      lead.environment,
      sleep,
    );
  } catch (error) {
    console.error(`lead: confirmarea catre vizitator a esuat (${safeErrorLabel(error)}); notificarea a plecat`);
  }
}

async function mark(db, id, column, error, now) {
  if (!db) return;
  try {
    if (error) {
      // Erorile se concateneaza (notify: ... | confirm: ...), nu se suprascriu.
      const label = column === 'confirm_sent_at' ? 'confirm' : 'notify';
      const message = `${label}: ${String(error?.message ?? error)}`.slice(0, 200);
      await db
        .prepare("UPDATE lead SET email_error = substr(CASE WHEN email_error IS NULL THEN ?2 ELSE email_error || ' | ' || ?2 END, 1, 400) WHERE id = ?1")
        .bind(id, message)
        .run();
    } else {
      // Numele coloanei vine dintr-o lista fixa, nu din input.
      const col = column === 'confirm_sent_at' ? 'confirm_sent_at' : 'notify_sent_at';
      await db.prepare(`UPDATE lead SET ${col} = ?2 WHERE id = ?1`).bind(id, now().toISOString()).run();
    }
  } catch (err) {
    console.error('lead: nu am putut nota rezultatul emailului', err);
  }
}

/**
 * Notificare + confirmare, in paralel (fiecare are propriul buget de 17 s; in serie ar fi 34 s > ~30 s ai waitUntil),
 * cu rezultatul notat in D1 (daca exista). Nu arunca niciodata: fiecare ramura isi prinde erorile.
 */
async function sendBoth(env, fetchFn, lead, now, sleep) {
  const notify = (async () => {
    try {
      if (await sendNotify(env, fetchFn, lead, sleep)) await mark(env.LEADS_DB, lead.id, 'notify_sent_at', null, now);
    } catch (error) {
      console.error('lead: notificarea a esuat', error);
      await mark(env.LEADS_DB, lead.id, 'notify_sent_at', error, now);
    }
  })();
  const confirm = (async () => {
    if (!confirmAllowed(lead)) return;
    try {
      if (await sendConfirm(env, fetchFn, lead, sleep)) await mark(env.LEADS_DB, lead.id, 'confirm_sent_at', null, now);
    } catch (error) {
      console.error('lead: confirmarea a esuat', error);
      await mark(env.LEADS_DB, lead.id, 'confirm_sent_at', error, now);
    }
  })();
  await Promise.all([notify, confirm]);
}

// Coduri siteverify care tin de configuratie sau de serviciu (500), nu de vizitator (403).
const TURNSTILE_SERVER_CODES = new Set(['missing-input-secret', 'invalid-input-secret', 'bad-request', 'internal-error']);
const TURNSTILE_CODE_FORMAT = /^[a-z-]{1,40}$/;

/** Cel mult 5 coduri `error-codes`, doar sirurile cu forma asteptata (nu se logheaza nimic altceva din raspuns). */
function turnstileCodes(result) {
  const list = Array.isArray(result?.['error-codes']) ? result['error-codes'] : [];
  return list.filter((code) => typeof code === 'string' && TURNSTILE_CODE_FORMAT.test(code)).slice(0, 5);
}

/** Verifica tokenul Turnstile. @returns {'ok'|'invalid'|'error'} */
async function verifyTurnstile(env, fetchFn, token, ip, requestHostname) {
  const production = environmentOf(requestHostname) === 'production';
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
  if (ip) body.set('remoteip', ip);
  let response;
  let result;
  try {
    response = await fetchFn(TURNSTILE_VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    // JSON-ul se citeste INAINTE de response.ok: Cloudflare explica respingerea in `error-codes`, uneori cu status non-2xx.
    result = await response.json();
  } catch (error) {
    console.error(`lead: siteverify a esuat (retea sau raspuns non-JSON): ${error?.name ?? 'eroare'}`);
    return 'error';
  }
  if (result?.success !== true) {
    const codes = turnstileCodes(result);
    console.warn(`lead: siteverify respins (HTTP ${response.status}): ${codes.join(',') || '-'}`);
    if (codes.some((code) => TURNSTILE_SERVER_CODES.has(code))) return 'error';
    // Fara niciun cod si cu status non-2xx e o cadere a serviciului, nu un token gresit.
    if (!response.ok && codes.length === 0) return 'error';
    return 'invalid';
  }
  if (!response.ok) return 'error';
  if (production) {
    // Productia: hostname-ul tokenului == hostul cererii (www nu valideaza apex si invers); cheia de test e respinsa.
    if (result.metadata?.result_with_testing_key === true) return 'invalid';
    return result.hostname === requestHostname ? 'ok' : 'invalid';
  }
  // Preview: doar cheia de test Cloudflare, care raspunde cu hostname "example.com".
  return result.hostname === TEST_HOSTNAME ? 'ok' : 'invalid';
}

/** Configuratia mediului, verificata INAINTE de siteverify (tokenul e de unica folosinta). */
function configIsValid(env, environment) {
  if (environment === 'production') {
    return typeof env.TURNSTILE_SECRET_KEY === 'string' && env.TURNSTILE_SECRET_KEY !== '' && !isTestSecret(env.TURNSTILE_SECRET_KEY) && Boolean(env.RESEND_API_KEY);
  }
  // Preview: doar secretul de test; un secret real aici ar insemna ca deploymentul de productie raspunde pe un host de preview.
  return isTestSecret(env.TURNSTILE_SECRET_KEY);
}

/**
 * Cheia de deduplicare a emailului: litere mici, fara punctul final al domeniului, fara sufixul +tag;
 * pentru gmail.com/googlemail.com: fara puncte in partea locala si domeniu unificat gmail.com.
 */
export function normalizeEmail(email) {
  const text = String(email).trim().toLowerCase();
  const at = text.lastIndexOf('@');
  if (at < 1) return text;
  let local = text.slice(0, at);
  let domain = text.slice(at + 1).replace(/\.+$/, '');
  const plus = local.indexOf('+');
  if (plus > 0) local = local.slice(0, plus);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replaceAll('.', '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

/**
 * Salveaza lead-ul cu rate limit per IP ATOMIC: numaratoarea si INSERT-ul sunt o singura instructiune,
 * deci cereri concurente nu pot depasi plafonul. @returns {Promise<'stored'|'rate'>}
 */
async function storeLead(db, lead, now) {
  const since = new Date(now().getTime() - 3_600_000).toISOString();
  const result = await db
    .prepare(
      `INSERT INTO lead (id, created_at, environment, name, email, email_key, company, interest, utm_source, utm_medium, utm_campaign,
                         consent_at, consent_version, ip)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14
       WHERE (SELECT COUNT(*) FROM lead WHERE ip = ?14 AND created_at > ?15) < ?16`,
    )
    .bind(
      lead.id, lead.createdAt, lead.environment, lead.name, lead.email, lead.emailKey, lead.company, lead.interest,
      lead.utm_source, lead.utm_medium, lead.utm_campaign, lead.consentAt, CONSENT_VERSION, lead.ip,
      since, MAX_LEADS_PER_IP_PER_HOUR,
    )
    .run();
  return Number(result?.meta?.changes ?? 0) === 0 ? 'rate' : 'stored';
}

/**
 * Se decide DUPA INSERT. Confirmarea pleaca doar daca: productie, lead-ul e primul inserat cu acest email_key in 24h
 * (ordinea de inserare = rowid, deci cereri concurente nu pot primi amandoua) si plafonul global pe ora nu e depasit.
 * Orice eroare => nu se confirma.
 */
async function shouldConfirm(db, lead, now) {
  if (lead.environment !== 'production') return false;
  try {
    const since = new Date(new Date(lead.createdAt).getTime() - EMAIL_CONFIRM_WINDOW_MS).toISOString();
    const first = await db
      .prepare('SELECT id FROM lead WHERE email_key = ?1 AND created_at > ?2 ORDER BY rowid LIMIT 1')
      .bind(lead.emailKey, since)
      .first();
    if (first?.id !== lead.id) return false;
    const hourAgo = new Date(now().getTime() - 3_600_000).toISOString();
    const sent = await db.prepare('SELECT COUNT(*) AS n FROM lead WHERE confirm_sent_at > ?1').bind(hourAgo).first();
    return Number(sent?.n ?? 0) < MAX_CONFIRMATIONS_PER_HOUR;
  } catch (error) {
    console.error('lead: decizia de confirmare a esuat, nu se confirma', error);
    return false;
  }
}

async function purgeOldIps(db, now) {
  const cutoff = new Date(now().getTime() - IP_RETENTION_MS).toISOString();
  await db.prepare('UPDATE lead SET ip = NULL WHERE ip IS NOT NULL AND created_at < ?1').bind(cutoff).run();
}

/**
 * Procesarea unei cereri POST /api/lead.
 * @param {Request} request
 * @param {Record<string, any>} env  TURNSTILE_SECRET_KEY, RESEND_API_KEY, LEAD_NOTIFY_TO, LEAD_FROM, LEADS_DB (optionale in afara de secretul Turnstile)
 * @param {{ waitUntil?: (p: Promise<unknown>) => void, fetchFn?: typeof fetch, now?: () => Date, randomId?: () => string, sleep?: (ms: number) => Promise<void> }} [deps]
 * @returns {Promise<Response>}
 */
export async function handleLead(request, env, deps = {}) {
  const wrongPath = rejectOtherPaths(request);
  if (wrongPath) return wrongPath;
  const fetchFn = deps.fetchFn ?? fetch;
  const now = deps.now ?? (() => new Date());
  const randomId = deps.randomId ?? (() => crypto.randomUUID());
  const waitUntil = deps.waitUntil ?? ((promise) => void promise.catch(() => {}));
  const sleep = deps.sleep ?? defaultSleep;
  const url = new URL(request.url);
  const environment = environmentOf(url.hostname);
  // Preview: raspunsul spune explicit ca nimic nu a plecat; productia raspunde exact { ok: true }.
  const okResponse = () => jsonResponse(environment === 'production' ? { ok: true } : { ok: true, simulated: true });

  // 1. Host + Origin (inainte de citirea corpului)
  if (!isSameOrigin(request)) return fail('origin', 403);

  // 2. Content-Type, dimensiune, JSON
  if (!(request.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json')) return fail('invalid', 400);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) return fail('invalid', 413);
  let payload;
  try {
    const raw = await readBodyLimited(request, MAX_BODY_BYTES);
    if (raw === null) return fail('invalid', 413);
    payload = JSON.parse(raw);
  } catch (_error) {
    return fail('invalid', 400);
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return fail('invalid', 400);

  // 3. Honeypot: 400 invalid (nu succes fals: un om caruia managerul de parole i-a completat campul trebuie sa vada
  // mesajul cu contactele). Inainte de siteverify, deci tokenul nu se consuma. Vechiul `website` se ignora.
  const trap = payload[HONEYPOT_FIELD];
  if (trap !== undefined && trap !== null && (typeof trap !== 'string' || trap.trim() !== '')) {
    console.warn('lead: honeypot completat, cerere respinsa');
    return fail('invalid', 400);
  }

  // 4. Validarea campurilor, inaintea Turnstile (tokenul e de unica folosinta)
  const parsed = parseLead(payload);
  if (!parsed.ok) return fail(parsed.error, 400);

  // 5. Turnstile
  const rawIp = (request.headers.get('CF-Connecting-IP') || '').trim();
  const ip = rawIp.length <= 64 && /^[0-9a-f:.]+$/i.test(rawIp) ? rawIp : null;
  const ipKey = ip ? rateLimitKey(ip) : null;
  const token = typeof payload.turnstileToken === 'string' ? payload.turnstileToken : '';
  if (token === '' || token.length > TOKEN_MAX_LENGTH) return fail('captcha', 403);
  if (!configIsValid(env, environment)) {
    console.error(`lead: configuratie invalida pentru mediul ${environment}, cererea nu ajunge la siteverify`);
    return fail('server', 500);
  }
  const captcha = await verifyTurnstile(env, fetchFn, token, ip, url.hostname);
  if (captcha === 'invalid') return fail('captcha', 403);
  if (captcha === 'error') return fail('server', 500);

  // Previewul nu scrie in D1 (un binding de productie atasat si pe preview ar amesteca randuri de test cu cele reale
  // si ar suprima, prin dedupe/plafon, confirmari din productie): doar productia foloseste jurnalul.
  const db = environment === 'production' ? (env.LEADS_DB ?? null) : null;
  if (!db && environment === 'production') console.warn('lead: binding-ul LEADS_DB lipseste: fara jurnal si fara rate limit');

  // 6. Curatarea IP-urilor vechi (>24h) + rate limit (daca D1 lipseste sau nu raspunde, cererea trece)
  if (db) {
    try {
      await purgeOldIps(db, now);
    } catch (error) {
      console.error('lead: curatarea IP-urilor vechi a esuat', error);
    }
  }

  // 7. Salvare (cu rate limit atomic) + emailuri
  const createdAt = now().toISOString();
  const lead = {
    ...parsed.lead,
    id: randomId(),
    createdAt,
    consentAt: createdAt,
    environment,
    emailKey: normalizeEmail(parsed.lead.email),
    ip: ipKey, // in D1 se pastreaza cheia (IPv4 / prefix IPv6 /64), nu adresa completa
    sendConfirm: false,
  };

  let stored = false;
  if (db) {
    try {
      if ((await storeLead(db, lead, now)) === 'rate') return fail('rate', 429);
      stored = true;
    } catch (error) {
      console.error('lead: inserarea in D1 a esuat', error);
    }
  }

  if (stored) {
    // Cu D1 si lead salvat: decizia (comutator, domeniu propriu, dedupe pe email_key, plafon) se ia dupa INSERT.
    lead.sendConfirm = confirmWanted(env, lead) && (await shouldConfirm(db, lead, now));
    waitUntil(sendBoth(env, fetchFn, lead, now, sleep));
    return okResponse();
  }

  // Fara jurnal, notificarea e singura urma: se trimite sincron, iar daca pica, cererea esueaza.
  try {
    await sendNotify(env, fetchFn, lead, sleep);
  } catch (error) {
    console.error('lead: notificarea a esuat si D1 nu e disponibil', error);
    return fail('server', 500);
  }
  // Confirmarea catre vizitator pleaca DOAR dupa o notificare reusita, in fundal (nu intarzie si nu schimba raspunsul).
  // Fara stocare: dedupe-ul e cheia de idempotenta Resend (max. o confirmare / 24 h / casuta). Doar daca D1 lipseste:
  // cu D1 prezent dar INSERT esuat nu se confirma (ca inainte). Oprire: LEAD_CONFIRM (vezi confirmWanted).
  if (!db && confirmWanted(env, lead)) waitUntil(sendConfirmNoDb(env, fetchFn, lead, sleep));
  return okResponse();
}
