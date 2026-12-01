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
