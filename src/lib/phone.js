// Validarea și normalizarea numărului de telefon (câmp opțional): sursa UNICĂ pentru server (server/lead.js) și
// client (CaptureFormScript.astro), ca regulile să nu difere. JS pur, fără dependențe.
//
// Reguli: după trim, cel mult 30 de caractere; doar cifre ASCII [0-9], spații și `+ - ( ) .`; `+` doar la început;
// între 6 și 15 cifre (după normalizare, fără prefixul `00`). Lista albă de caractere exclude de la sine caracterele
// de control, zero-width/bidi și cifrele non-ASCII (de ex. cele arabo-indice).
//
// Valoarea întoarsă e „normalizată pentru afișare”, nu E.164 garantat; nu se folosește drept cheie (deduplicare etc.).

export const MAX_PHONE_LENGTH = 30;
export const MIN_PHONE_DIGITS = 6;
export const MAX_PHONE_DIGITS = 15;

const ALLOWED = /^[0-9 +().-]+$/;

/**
 * @param {string} text deja tăiat (trim), nevid
 * @returns {string | null} numărul normalizat sau null dacă formatul e invalid
 */
function normalize(text) {
  if (text.length > MAX_PHONE_LENGTH || !ALLOWED.test(text)) return null;
  if (text.indexOf('+') > 0 || text.lastIndexOf('+') > 0) return null; // `+` doar la început (și doar unul)
  const digits = text.replace(/\D/g, '');
  let result;
  if (text.startsWith('+')) {
    result = `+${digits}`;
  } else if (digits.startsWith('00')) {
    // Prefix internațional în formă `00`: devine `+` (0040722123456 -> +40722123456).
    result = `+${digits.slice(2)}`;
  } else if (/^0\d{9}$/.test(digits)) {
    // Număr național românesc (0 + 9 cifre): +40 și fără 0-ul inițial (0722 123 456 -> +40722123456).
    result = `+40${digits.slice(1)}`;
  } else {
    // Orice altceva (fără `+`, fără 0/00 la început sau altă lungime): doar cifrele, fără să inventăm un prefix de țară.
    result = digits;
  }
  // +40 urmat de 0-ul (sau 0-urile) naționale rămase (`+40 0722…`, `0040 0722…`): se elimină. Doar pentru prefixul +40.
  // Idempotent: `+40 00722123456` dă `+40722123456`.
  result = result.replace(/^\+400+/, '+40');
  // Un prefix de țară nu începe cu 0 (`0000000000`, `+0000000`, `00 0722…`): respins.
  if (result.startsWith('+0')) return null;
  const count = result.replace(/\D/g, '').length;
  return count >= MIN_PHONE_DIGITS && count <= MAX_PHONE_DIGITS ? result : null;
}

/**
 * Normalizarea a ADĂUGAT prefixul implicit +40 (intrarea nu începea cu `+` sau `00`, ci era 0 + 9 cifre)? Pentru numere
 * străine în format național (ex. `06 12 34 56 78`, Franța) rezultatul `+40…` e greșit: notificarea păstrează și textul
 * introdus, ca echipa să nu piardă numărul. Se apelează cu intrarea deja validată de `parsePhone`.
 * @param {string} input
 * @returns {boolean}
 */
export function assumedRomanianPrefix(input) {
  const text = input.trim();
  const digits = text.replace(/\D/g, '');
  // `00…` merge pe ramura 00 -> `+`, nu primește +40 implicit.
  return !text.startsWith('+') && !digits.startsWith('00') && /^0\d{9}$/.test(digits);
}

/**
 * Câmp opțional: lipsă / null / gol / doar spații => `{ ok: true, value: null }`; non-string => invalid.
 * @param {unknown} input
 * @returns {{ ok: true, value: string | null } | { ok: false }}
 */
export function parsePhone(input) {
  if (input === undefined || input === null) return { ok: true, value: null };
  if (typeof input !== 'string') return { ok: false };
  const text = input.trim();
  if (text === '') return { ok: true, value: null };
  const value = normalize(text);
  return value === null ? { ok: false } : { ok: true, value };
}
