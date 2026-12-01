// Validarea adresei de email: sursa UNICA pentru server (server/lead.js) si client (CaptureFormScript.astro).
// Formularul are `novalidate`, deci regexul din client e singura verificare locala; serverul o repeta.
// JS pur, fara dependente: se bundleaza in Cloudflare Pages Functions si ruleaza in `node --test`.

export const MAX_EMAIL_LENGTH = 254;

// Partea locala: pana la 64 de caractere, segmente separate prin UN punct (fara `..`, fara punct la capete);
// domeniul: etichete de 1-63 caractere, TLD alfabetic sau punycode (xn--). Respinge virgula, `;`, `<>`, ghilimele,
// spatii, zero-width, NUL si punctul final.
export const EMAIL_REGEX =
  /^(?=.{1,64}@)[A-Za-z0-9_%+'-]+(?:\.[A-Za-z0-9_%+'-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,63}|[Xx][Nn]--[A-Za-z0-9-]{1,59})$/;

/**
 * @param {unknown} value
 * @returns {boolean} true daca e o adresa acceptata; limita de 254 se aplica INAINTE de regex
 */
export function isValidEmail(value) {
  return typeof value === 'string' && value.length <= MAX_EMAIL_LENGTH && EMAIL_REGEX.test(value);
}
