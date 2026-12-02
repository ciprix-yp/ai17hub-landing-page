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

/**
 * Sediul în forma EN (strada rămâne în română; județul și țara în engleză). Nu e câmp separat în FIRM_FIELDS:
 * se derivă din FIRMA_SEDIU doar cât timp acesta are valoarea din fișier. Regula la suprascriere din mediu
 * (AI17_FIRM_TEST=1) e în `firm(name, lang)`: dacă FIRMA_SEDIU e suprascris și FIRM_FIRMA_SEDIU_EN nu, în EN se
 * afișează valoarea suprascrisă (ca să nu apară în EN o adresă veche lângă una nouă în RO).
 * La schimbarea sediului în VALUES.FIRMA_SEDIU, actualizează și această constantă: tests/firm.test.mjs verifică doar că
 * partea cu strada e aceeași în RO și EN (nu poate ști că județul/țara sunt cele potrivite), iar tests/lead-confirm.test.mjs
 * că `CONFIRM_FIRM.sediuEn` din server/confirm-email.js e identică cu ea.
 */
export const FIRMA_SEDIU_EN = 'Str. Theodor Burada nr. 38A, et. 2, Constanța, Constanța County, Romania';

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
export const DATA_PUBLICARII = '2026-12-02';
/** Forma afișată în paginile RO. */
export const DATA_PUBLICARII_RO = '2 decembrie 2026';
/** Forma afișată în paginile EN (folosită în faza EN). */
export const DATA_PUBLICARII_EN = '2 December 2026';

/** @param {string} key numele variabilei FIRM_* fără prefix */
function envOverride(key) {
  if (process.env.AI17_FIRM_TEST !== '1') return undefined;
  const v = process.env[`FIRM_${key}`];
  return v === undefined ? undefined : v.trim();
}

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
 * Cu `lang = 'en'`, FIRMA_SEDIU se întoarce în forma EN (FIRMA_SEDIU_EN); celelalte câmpuri nu depind de limbă.
 * Override din mediu (doar cu AI17_FIRM_TEST=1): FIRM_FIRMA_SEDIU_EN are prioritate în EN; altfel, dacă
 * FIRM_FIRMA_SEDIU e setat, EN îl folosește ca atare (nu avem traducere pentru o adresă necunoscută).
 * @param {FirmField} name
 * @param {'ro'|'en'} [lang] orice altceva decât 'en' => RO
 * @returns {string}
 */
export function firm(name, lang = 'ro') {
  if (!FIRM_FIELDS.includes(name)) throw new Error(`firm: câmp necunoscut „${String(name)}”`);
  if (isProduction()) {
    const missing = FIRM_FIELDS.filter((f) => resolve(f) === '');
    if (missing.length > 0) {
      throw new Error(`firm: build de producție oprit, câmpuri goale în src/lib/firm.js: ${missing.join(', ')}`);
    }
  }
  let value = resolve(name);
  if (name === 'FIRMA_SEDIU' && lang === 'en' && value !== '') {
    const enOverride = envOverride('FIRMA_SEDIU_EN');
    if (enOverride !== undefined && enOverride !== '') value = enOverride;
    else if (envOverride('FIRMA_SEDIU') === undefined) value = FIRMA_SEDIU_EN;
  }
  return value === '' ? `{{${name}}}` : value;
}
