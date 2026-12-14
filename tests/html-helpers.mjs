// Ajutoare comune pentru teste (NU are sufixul .test.mjs: nu e rulat singur). Înlocuiesc tiparele pe care CodeQL
// le semnalează în teste (regex-uri pe URL fără ancoră, `includes('host')`, decodare de entități în ordine greșită,
// scoaterea comentariilor HTML cu un singur replace), păstrând exact aceeași putere de verificare.

const ENTITIES = { amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>' };

/** Decodează entitățile HTML dintr-o singură trecere: `&amp;quot;` devine `&quot;`, nu `"` (fără dublă decodare). */
export const decodeEntities = (s) => s.replace(/&(amp|quot|#39|lt|gt);/g, (_m, name) => ENTITIES[name]);

/**
 * Scoate comentariile HTML (`<!-- … -->`) repetat, până nu mai rămâne niciunul: o singură trecere ar lăsa `<!--`
 * în `<!<!-- x -->--`. Un comentariu nesfârșit se taie până la capăt, ca în browser.
 */
export function stripHtmlComments(text) {
  let current = text;
  for (;;) {
    let out = '';
    let from = 0;
    for (;;) {
      const open = current.indexOf('<!--', from);
      if (open === -1) {
        out += current.slice(from);
        break;
      }
      out += current.slice(from, open);
      const close = current.indexOf('-->', open + 4);
      if (close === -1) break;
      from = close + 3;
    }
    if (out === current) return out;
    current = out;
  }
}

const lowerKeepLength = (s) => Array.from(s, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('');
const isNameChar = (c) => c !== undefined && /[A-Za-z0-9_-]/.test(c);

/** Indexul lui `<name` / `</name` (fără deosebire de majuscule), urmat de un caracter care nu continuă numele. */
function findTag(lower, prefix, from) {
  for (let i = lower.indexOf(prefix, from); i !== -1; i = lower.indexOf(prefix, i + 1)) {
    if (!isNameChar(lower[i + prefix.length])) return i;
  }
  return -1;
}

/**
 * Scoate din `html` elementele cu numele date (ex. script, style), cu tot conținutul, fără regex: etichetă de
 * deschidere cu atribute, închidere `</script >` sau `</script\t\n bar>` (orice până la `>`), majuscule, conținut
 * cu `<`; un element neînchis se taie până la capăt. Se repetă până nu mai rămâne niciun `<name` (fără reasamblări).
 */
export function stripElements(html, names) {
  let current = html;
  for (;;) {
    let next = current;
    for (const name of names) {
      let out = '';
      let from = 0;
      const lower = lowerKeepLength(next);
      for (;;) {
        const open = findTag(lower, `<${name}`, from);
        if (open === -1) {
          out += next.slice(from);
          break;
        }
        out += next.slice(from, open);
        const openEnd = next.indexOf('>', open);
        const close = openEnd === -1 ? -1 : findTag(lower, `</${name}`, openEnd + 1);
        const closeEnd = close === -1 ? -1 : next.indexOf('>', close);
        if (closeEnd === -1) {
          out += ' ';
          break;
        }
        out += ' ';
        from = closeEnd + 1;
      }
      next = out;
    }
    if (next === current) return next;
    current = next;
  }
}

/** Valorile (decodate) ale atributului `name` din toate etichetele din `html`. */
export function attrValues(html, name) {
  const values = [];
  for (const tag of html.matchAll(/<[a-zA-Z][^>]*>/g)) {
    for (const m of tag[0].matchAll(/\s([\w:-]+)\s*=\s*"([^"]*)"/g)) {
      if (m[1] === name) values.push(decodeEntities(m[2]));
    }
  }
  return values;
}

/** Cine apare în `text` ca nume de gazdă (token delimitat de caractere care nu pot face parte dintr-un nume). */
const hostTokens = (text) => text.split(/[^A-Za-z0-9.-]+/).map((token) => token.replace(/\.+$/, '').toLowerCase());

/**
 * Adevărat dacă `host` (sau un subdomeniu al lui) apare în `text` ca nume complet de gazdă: în URL-uri, în
 * `//host/...` sau gol. Un token ca `evil-challenges.cloudflare.com.example` nu se potrivește (nu e gazda cerută).
 */
export function mentionsHost(text, host) {
  const wanted = host.toLowerCase();
  const suffix = `.${wanted}`;
  return hostTokens(text).some((token) => token === wanted || token.slice(-suffix.length) === suffix);
}

/** `<script>` permis în output: date JSON (`application/ld+json`, `application/json`) sau fișier propriu `/_astro/*.js`. */
const JSON_SCRIPT_TYPES = new Set(['application/ld+json', 'application/json']);
const OWN_SCRIPT_SRC = /^\/_astro\/[\w.@-]+\.js$/;

/**
 * Probleme de securitate într-o pagină generată (listă goală = curată): `<script>` care nu e JSON și nici
 * `/_astro/*.js`, atribute `on*=`, `javascript:`, `<iframe`. Comentariile nu se iau în seamă (nu se execută).
 * @param {string} html conținutul paginii
 * @param {string} [file] numele paginii, pentru mesaje
 */
export function htmlSecurityProblems(html, file = 'pagina') {
  const problems = [];
  const page = stripHtmlComments(html);
  for (const tag of page.matchAll(/<script\b[^>]*>/gi)) {
    const attrs = Object.fromEntries(Array.from(tag[0].matchAll(/\s([\w:-]+)="([^"]*)"/g), (m) => [m[1].toLowerCase(), m[2]]));
    const { type: rawType, src } = attrs;
    const type = rawType?.toLowerCase();
    const ok = (type !== undefined && JSON_SCRIPT_TYPES.has(type)) || (src !== undefined && OWN_SCRIPT_SRC.test(src));
    if (!ok) problems.push(`${file}: <script nepermis (${tag[0].slice(0, 80)})`);
  }
  // Scripturile au fost verificate mai sus; conținutul lor (JSON) nu mai intră în căutările de mai jos.
  const markup = stripElements(page, ['script']);
  for (const tag of markup.matchAll(/<[a-zA-Z][^>]*>/g)) {
    if (/[\s"'/]on[a-z]+\s*=/i.test(tag[0])) problems.push(`${file}: atribut on*= (${tag[0].slice(0, 80)})`);
  }
  if (/javascript:/i.test(markup)) problems.push(`${file}: javascript:`);
  if (/<iframe/i.test(markup)) problems.push(`${file}: <iframe`);
  return problems;
}

/** Valorile `id` care apar de mai multe ori într-o pagină (fără comentarii și fără conținutul scripturilor). */
export function duplicateIds(html) {
  const markup = stripElements(stripHtmlComments(html), ['script']);
  const seen = new Set();
  const dup = new Set();
  for (const id of attrValues(markup, 'id')) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

/** Adevărat dacă un `href`/`src` din `html` are exact originea și calea cerute (URL parsat, nu subșir). */
export function hasLink(html, attribute, origin, pathname) {
  return attrValues(html, attribute).some((value) => {
    try {
      const url = new URL(value);
      return url.origin === origin && url.pathname === pathname;
    } catch {
      return false;
    }
  });
}
