// Marcajele de „text de completat”: un loc unic, importat de garda de deploy (scripts/check-deploy.mjs) și de teste.
// O pagină `live` sau un dist de producție nu are voie să conțină niciunul. JS pur, fără dependențe.

/** Marcajul RO, scris exact așa în conținut. */
export const PLACEHOLDER_RO = '[de completat]';
/** Marcajul EN, scris exact așa în conținut. */
export const PLACEHOLDER_EN = '[to be completed]';

/** Toate marcajele. */
export const PLACEHOLDERS = Object.freeze([PLACEHOLDER_RO, PLACEHOLDER_EN]);

/**
 * Marcajele găsite într-un text (HTML, JS sau conținut), fără diferență de majuscule; listă goală = curat.
 * @param {string} text
 * @returns {string[]}
 */
export function placeholderProblems(text) {
  const lower = text.toLowerCase();
  return PLACEHOLDERS.filter((marker) => lower.includes(marker));
}
