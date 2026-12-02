// Etapa site-ului: o singura sursa, variabila PUBLIC_SITE_STAGE ('production' implicit | 'preview').
// JS pur, fara dependente: se importa din astro.config.mjs, din scripts/ si din functions/ / server/.
//
// - La build: parseStage() e fail-closed. O valoare necunoscuta (typo, 'staging', 'Preview') opreste build-ul,
//   nu cade pe 'production' si nici pe 'preview'.
// - La runtime (Pages Functions): isPreviewRuntime() e strict. Doar 'preview' exact deschide zona de test;
//   orice altceva, inclusiv o valoare ciudata, inseamna productie (fara a arunca: o functie CMS raspunde 404).

/** @typedef {'production'|'preview'} SiteStage */

/** Etapele valide. */
export const STAGES = Object.freeze(['production', 'preview']);

/**
 * Interpreteaza valoarea lui PUBLIC_SITE_STAGE la build. undefined / '' / 'production' => 'production';
 * 'preview' => 'preview'; orice altceva arunca o eroare (nu afiseaza valoarea primita).
 * @param {string | undefined} value
 * @returns {SiteStage}
 */
export function parseStage(value) {
  if (value === undefined || value === '' || value === 'production') return 'production';
  if (value === 'preview') return 'preview';
  throw new Error(`PUBLIC_SITE_STAGE are o valoare necunoscuta; valorile valide sunt: ${STAGES.join(', ')} (sau gol).`);
}

/**
 * La runtime (Pages Functions): true DOAR daca env.PUBLIC_SITE_STAGE === 'preview' exact. Nu arunca niciodata.
 * @param {{ PUBLIC_SITE_STAGE?: unknown } | null | undefined} env
 * @returns {boolean}
 */
export function isPreviewRuntime(env) {
  return env?.PUBLIC_SITE_STAGE === 'preview';
}
