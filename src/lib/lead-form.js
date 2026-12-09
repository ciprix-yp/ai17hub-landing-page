// Trimiterea formularului de pre-lansare (CaptureForm): modul pur, fără DOM, ca să poată fi testat cu `node --test`.
// Tot ce ține de browser (fetch, timere, tokenul Turnstile, butonul) intră prin parametri.

/** Codurile de câmp pe care serverul le poate întoarce (server/lead.js, parseLead); orice alt cod => mesajul tehnic. */
export const FIELD_CODES = ['name', 'email', 'phone', 'interest', 'gdpr'];

export const TOKEN_TIMEOUT_MS = 60_000;
export const SCRIPT_LOAD_TIMEOUT_MS = 12_000;
export const FETCH_TIMEOUT_MS = 30_000;

/**
 * @typedef {object} Timers
 * @property {typeof setTimeout} [setTimeoutFn]
 * @property {typeof clearTimeout} [clearTimeoutFn]
 */

/**
 * Respinge cu Error(message) dacă `promise` nu se rezolvă în `ms`.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} message
 * @param {Timers} [timers]
 * @returns {Promise<T>}
 */
export async function withTimeout(promise, ms, message, { setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout } = {}) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeoutFn(() => reject(new Error(message)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeoutFn(timer);
  }
}

/**
 * Verificarea anti-spam nu e disponibilă: fie scriptul Turnstile nu s-a putut încărca (blocat de extensie/rețea, eroare de
 * rețea sau timeout la încărcare), fie widgetul a raportat el însuși un eșec (error-callback, timeout-callback,
 * unsupported-callback; vezi `turnstileFailure`).
 */
export class CaptchaUnavailableError extends Error {
  /** @param {string} message @param {unknown} [cause] */
  constructor(message, cause) {
    super(message);
    this.name = 'CaptchaUnavailableError';
    this.cause = cause;
  }
}

/**
 * Eșec raportat de widgetul Turnstile însuși (error-callback, timeout-callback, unsupported-callback): challenge picat,
 * bot detectat, rețea, browser neacceptat. Vizitatorul primește mesajul anti-spam cu căile de contact
 * (`captcha_unavailable`), nu eroarea tehnică după ~46 s. `code` e doar codul de eroare Turnstile (sau 'timeout' /
 * 'unsupported'); orice altceva decât un cod scurt alfanumeric devine 'unknown', ca să nu ajungă text arbitrar în consolă.
 * @param {unknown} code
 * @returns {CaptchaUnavailableError & { code: string }}
 */
export function turnstileFailure(code) {
  const safe = typeof code === 'string' && /^[\w-]{1,32}$/.test(code) ? code : 'unknown';
  return Object.assign(new CaptchaUnavailableError(`Turnstile: ${safe}`), { code: safe });
}

/**
 * Cronometrează încărcarea scriptului anti-spam; orice eșec (onerror, timeout) devine CaptchaUnavailableError,
 * ca să se poată deosebi de o eroare tehnică (token expirat, eșec de execuție, server).
 * @template T
 * @param {Promise<T>} loading
 * @param {number} [ms]
 * @param {Timers} [timers]
 * @returns {Promise<T>}
 */
export async function guardScriptLoad(loading, ms = SCRIPT_LOAD_TIMEOUT_MS, timers = {}) {
  try {
    return await withTimeout(loading, ms, 'Turnstile: încărcare depășită', timers);
  } catch (error) {
    throw new CaptchaUnavailableError('Turnstile indisponibil', error);
  }
}

/**
 * Starea butonului de trimitere: `busy()` la pornire, `idle()` la reactivare (după orice rezultat în afară de succes).
 * Separat de DOM-ul real ca să poată fi testat cu un obiect minimal (`disabled`, `textContent`).
 * @param {{ disabled: boolean, textContent: string | null }} button
 * @param {{ label: string, busyLabel: string }} labels
 */
export function createSubmitButton(button, { label, busyLabel }) {
  return {
    busy() {
      button.disabled = true;
      button.textContent = busyLabel;
    },
    idle() {
      button.disabled = false;
      button.textContent = label;
    },
  };
}

/**
 * Bifarea acordului curăță eroarea „Este necesar acordul…” (și aria-invalid) imediat: `clear` se apelează doar când
 * căsuța devine bifată ȘI e marcată invalidă (deci eroarea afișată e cea GDPR, nu alta). Debifarea nu face nimic.
 * @param {{ checked: boolean, getAttribute(name: string): string | null, addEventListener(type: 'change', listener: () => void): void }} checkbox
 * @param {() => void} clear
 */
export function clearConsentErrorOnCheck(checkbox, clear) {
  checkbox.addEventListener('change', () => {
    if (checkbox.checked && checkbox.getAttribute('aria-invalid') === 'true') clear();
  });
}

/**
 * @typedef {{ kind: 'success', simulated?: boolean } |{ kind: 'rate' } | { kind: 'field', code: string } | { kind: 'captcha_unavailable', error?: unknown } | { kind: 'technical', error?: unknown }} SubmitResult
 */

/**
 * Trimite lead-ul și clasifică rezultatul. Nu aruncă niciodată în rulare (doar TypeError dacă lipsesc `busy`/`reenable`/`resetWidget`).
 *
 * Succes = răspuns 2xx ȘI corp JSON cu `ok === true`. Redirect, timeout, token indisponibil, corp fără `ok:true`,
 * coduri necunoscute => `technical`. Scriptul anti-spam blocat sau care nu se încarcă la timp, ori un eșec raportat de
 * widget (error/timeout/unsupported; CaptchaUnavailableError din `getToken`) => `captcha_unavailable`.
 *
 * `busy` se apelează la pornire (butonul „Trimitere…”), `reenable` la orice rezultat în afară de succes, iar
 * `resetWidget` (oricând, într-un try/catch propriu) după ce butonul a fost reactivat, ca un `reset` care aruncă să
 * nu poată bloca butonul. Cele trei sunt OBLIGATORII (fără valori implicite): fără `reenable` un eșec ar lăsa butonul
 * blocat pe „Trimitere…”, deci lipsa lor aruncă TypeError înainte de orice efect, iar tipurile de mai jos fac ca
 * `astro check` să prindă omisiunea în scriptul componentei. Atenție: `busy` cu `reenable` merg în pereche.
 *
 * @param {object} options
 * @param {Record<string, unknown>} options.payload Câmpurile formularului, fără tokenul Turnstile
 * @param {() => Promise<string>} options.getToken Încărcarea Turnstile + execuția (cronometrate aici, de la început)
 * @param {typeof fetch} [options.fetchFn]
 * @param {() => void} options.busy Dezactivează butonul (apelat o dată, la pornire)
 * @param {() => void} options.reenable Reactivează butonul (apelat la orice rezultat în afară de succes)
 * @param {() => void} options.resetWidget Resetează Turnstile (apelat mereu, după reactivare)
 * @param {number} [options.tokenTimeoutMs]
 * @param {number} [options.fetchTimeoutMs]
 * @param {Timers} [options.timers]
 * @param {boolean} [options.allowSimulated] Acceptă răspunsul `simulated: true` al previewului (implicit nu)
 * @returns {Promise<SubmitResult>}
 */
export async function submitLead({
  payload,
  getToken,
  fetchFn = (...args) => fetch(...args),
  busy,
  reenable,
  resetWidget,
  tokenTimeoutMs = TOKEN_TIMEOUT_MS,
  fetchTimeoutMs = FETCH_TIMEOUT_MS,
  timers = {},
  allowSimulated = false,
}) {
  for (const [name, fn] of Object.entries({ busy, reenable, resetWidget })) {
    if (typeof fn !== 'function') throw new TypeError(`submitLead: „${name}” e obligatoriu (funcție)`);
  }
  const { setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout } = timers;
  /** @type {SubmitResult} */
  let result = { kind: 'technical' };
  try {
    busy();
    result = await attempt();
  } catch (error) {
    result = error instanceof CaptchaUnavailableError ? { kind: 'captcha_unavailable', error } : { kind: 'technical', error };
  } finally {
    if (result.kind !== 'success') {
      try {
        reenable();
      } catch (error) {
        console.error('lead-form: reactivarea butonului a eșuat', error);
      }
    }
    try {
      resetWidget();
    } catch (error) {
      console.error('lead-form: resetarea Turnstile a eșuat', error);
    }
  }
  return result;

  /** @returns {Promise<SubmitResult>} */
  async function attempt() {
    const token = await withTimeout(getToken(), tokenTimeoutMs, 'Turnstile: timp depășit', timers);
    const controller = new AbortController();
    const timer = setTimeoutFn(() => controller.abort(), fetchTimeoutMs);
    try {
      const res = await fetchFn('/api/lead', {
        method: 'POST',
        // Un 301/302 pe POST nu trebuie să devină „succes”: redirectul aruncă și se afișează eroarea tehnică.
        redirect: 'error',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, turnstileToken: token }),
      });
      // Corpul JSON (dacă există): fără el, mesajul tehnic.
      const body = /** @type {{ ok?: unknown, error?: unknown } | null} */ (await res.json().catch(() => null));
      if (!res.ok) {
        const code = typeof body?.error === 'string' ? body.error : '';
        if (res.status === 429 && code === 'rate') return { kind: 'rate' };
        if (FIELD_CODES.includes(code)) return { kind: 'field', code };
        return { kind: 'technical', error: new Error(`Eroare server: ${res.status} ${code}`) };
      }
      // Succes doar cu 2xx ȘI { ok: true }; un 200 cu alt corp (pagină proxy, JSON fără ok) nu e succes.
      if (body?.ok !== true) return { kind: 'technical', error: new Error(`Răspuns fără ok:true (${res.status})`) };
      // `simulated` = serverul de preview n-a trimis nimic. În producție (allowSimulated false) un astfel de răspuns
      // înseamnă configurare greșită și nu poate arăta succes fals.
      if (body.simulated === true) {
        if (!allowSimulated) return { kind: 'technical', error: new Error('Răspuns simulat în afara previewului') };
        return { kind: 'success', simulated: true };
      }
      return { kind: 'success' };
    } finally {
      clearTimeoutFn(timer);
    }
  }
}
