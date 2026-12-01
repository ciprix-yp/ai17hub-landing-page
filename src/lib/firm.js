// Datele firmei, într-un singur loc. Se completează AICI, când vin datele de la client.
//
// - Câmpurile goale se văd în pagină ca {{NUME_CÂMP}} în orice build care nu e de producție.
// - Build-ul de PRODUCȚIE (Cloudflare Pages, branch main: aceeași detecție ca scripts/guard-build.mjs)
//   pică cu o eroare care numește câmpurile lipsă, ca să nu apară niciodată text necompletat pe site-ul live.
// - Sursele datelor (verificate la 01.12.2026; se actualizează aici când se schimbă):
//   - denumire, CUI, sediu, număr de înregistrare (RC): ANAF;
//   - capitalul social: din bilanțurile ANAF 2021-2025, DE CONFIRMAT la ONRC;
//   - entitatea Zoho (ZOHO_ENTITATE): pagina oficială Zoho.
// - Politicile numesc doar operatorul (FIRMA_DENUMIRE); brandul „SAS Group” nu e persoană juridică și nu apare în ele.
// - DATA_PUBLICARII trebuie ținută în pas cu CONSENT_VERSION din server/lead.js
//   ('confidentialitate-' + DATA_PUBLICARII); un test verifică asta.
//
// Doar pentru teste: cu AI17_FIRM_TEST=1, câmpurile se pot suprascrie din process.env.FIRM_<NUME_CÂMP>
// (ex. FIRM_FIRMA_DENUMIRE). Fără AI17_FIRM_TEST=1 suprascrierile sunt ignorate, deci o variabilă
// rătăcită din mediu nu poate schimba textele legale.

/**
 * @typedef {'FIRMA_DENUMIRE'|'FIRMA_SEDIU'|'FIRMA_RC'|'FIRMA_CUI'|'FIRMA_CAPITAL'|'ZOHO_ENTITATE'} FirmField
 */

/** @type {Readonly<Record<FirmField, string>>} */
const VALUES = Object.freeze({
  FIRMA_DENUMIRE: 'MASSTUDIO SRL',
  FIRMA_SEDIU: 'Str. Theodor Burada nr. 38A, et. 2, Constanța, jud. Constanța, România',
  FIRMA_RC: 'J2017002488130',
  FIRMA_CUI: 'RO37943819',
  FIRMA_CAPITAL: '400 lei',
  ZOHO_ENTITATE: 'Zoho Corporation B.V. (NL)',
});

/** @type {ReadonlyArray<FirmField>} */
export const FIRM_FIELDS = Object.freeze(/** @type {FirmField[]} */ (Object.keys(VALUES)));

/**
 * Câmpurile goale din fișier (valorile de aici, fără suprascrieri din mediu). Folosit de scripts/check-deploy.mjs.
 * `values` există doar ca testele să poată verifica logica pe valori sintetice; apelanții reali nu-l dau.
 * @param {Readonly<Partial<Record<FirmField, string>>>} [values]
 * @returns {FirmField[]}
 */
export function emptyFirmFields(values = VALUES) {
  return FIRM_FIELDS.filter((name) => (values[name] ?? '').trim() === '');
}

/**
 * Valorile din fișier, fără suprascrieri din mediu. Folosit de scripts/check-deploy.mjs ca să verifice că
 * ele apar efectiv în dist.
 * @returns {Readonly<Record<FirmField, string>>}
 */
export function firmFileValues() {
  return Object.freeze(Object.fromEntries(FIRM_FIELDS.map((name) => [name, VALUES[name].trim()])));
}

/** Data publicării politicilor, ISO. */
export const DATA_PUBLICARII = '2026-12-01';
/** Forma afișată în paginile RO. */
export const DATA_PUBLICARII_RO = '1 decembrie 2026';
/** Forma afișată în paginile EN (folosită în faza EN). */
export const DATA_PUBLICARII_EN = '1 December 2026';

/** @param {FirmField} name */
function resolve(name) {
  if (process.env.AI17_FIRM_TEST === '1') {
    const override = process.env[`FIRM_${name}`];
    if (override !== undefined) return override.trim();
  }
  return VALUES[name].trim();
}

function isProduction() {
  return process.env.CF_PAGES === '1' && process.env.CF_PAGES_BRANCH === 'main';
}

/**
 * Valoarea unui câmp al firmei. În producție, dacă ORICE câmp e gol, aruncă o eroare cu numele câmpurilor
 * lipsă (fără alte valori). În rest, un câmp gol se întoarce ca literalul `{{NUME_CÂMP}}`.
 * @param {FirmField} name
 * @returns {string}
 */
export function firm(name) {
  if (!FIRM_FIELDS.includes(name)) throw new Error(`firm: câmp necunoscut „${String(name)}”`);
  if (isProduction()) {
    const missing = FIRM_FIELDS.filter((f) => resolve(f) === '');
    if (missing.length > 0) {
      throw new Error(`firm: build de producție oprit, câmpuri goale în src/lib/firm.js: ${missing.join(', ')}`);
    }
  }
  const value = resolve(name);
  return value === '' ? `{{${name}}}` : value;
}
