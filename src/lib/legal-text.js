// Marcajele din textele legale EN (src/i18n/legal.en.js) -> segmente. Randarea (LegalDoc.astro) le transformă în
// noduri Astro, fără `set:html`, deci un text cu `<` rămâne text.
import { FIRM_FIELDS } from './firm.js';

/**
 * @typedef {{ type: 'text', text: string } | { type: 'firm', name: string } | { type: 'link', text: string, href: string, external: boolean }} LegalSegment
 */

const TOKEN = /\{([A-Z_]+)\}|\[([^\]]+)\]\(([^)\s]+)\)/g;
const ALLOWED_HREF = /^(https:\/\/|mailto:|tel:)/;

/**
 * Desparte un șir în text, câmpuri ale firmei `{NUME}` și linkuri `[text](href)`.
 * Un câmp necunoscut sau un href în afara `https:`/`mailto:`/`tel:` aruncă eroare (la build).
 * @param {string} source
 * @returns {LegalSegment[]}
 */
export function parseLegalText(source) {
  /** @type {LegalSegment[]} */
  const out = [];
  let last = 0;
  for (const m of source.matchAll(TOKEN)) {
    const index = m.index ?? 0;
    if (index > last) out.push(textSegment(source.slice(last, index)));
    if (m[1] !== undefined) {
      if (!FIRM_FIELDS.includes(/** @type {never} */ (m[1]))) throw new Error(`legal-text: câmp necunoscut „{${m[1]}}”`);
      out.push({ type: 'firm', name: m[1] });
    } else {
      const href = m[3] ?? '';
      if (!ALLOWED_HREF.test(href)) throw new Error(`legal-text: href nepermis „${href}”`);
      if (href === '' || /[()\s]/.test(href)) throw new Error(`legal-text: href invalid „${m[0]}”`);
      out.push({ type: 'link', text: m[2] ?? '', href, external: href.startsWith('https://') });
    }
    last = index + m[0].length;
  }
  if (last < source.length) out.push(textSegment(source.slice(last)));
  return out;
}

/**
 * Un segment de text nu are voie să conțină resturi de marcaj (`{`, `}`, `[`, `]`): înseamnă un marcaj greșit
 * (ex. `{firma_cui}`, `[x]()`, `[x]( https://…)`), care altfel ar apărea tăcut ca text literal în pagină.
 * @param {string} text
 * @returns {LegalSegment}
 */
function textSegment(text) {
  const stray = text.match(/[{}[\]]/);
  if (stray) {
    const at = stray.index ?? 0;
    throw new Error(`legal-text: marcaj greșit lângă „${text.slice(Math.max(0, at - 20), at + 30)}”`);
  }
  return { type: 'text', text };
}
