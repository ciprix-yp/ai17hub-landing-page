// Etapa site-ului, deduse la BUILD. JS pur, fara dependente: se importa din astro.config.mjs si din scripts/.
//
// - Cu un wrangler.toml care are pages_build_output_dir, variabilele plain din dashboard NU ajung la build, deci
//   etapa nu poate depinde de ele. Cloudflare Pages ofera singur CF_PAGES_BRANCH la build: branch-ul `cms-sandbox`
//   (si doar el, comparatie exacta) construieste etapa `preview` (editorul CMS); orice altceva e `production`.
// - PUBLIC_SITE_STAGE ramane o suprascriere explicita optionala (are prioritate), mai ales pentru build local.
//   resolveStage()/parseStage() sunt fail-closed: o valoare necunoscuta opreste build-ul, nu cade pe nicio etapa.
// - Runtime-ul (Pages Functions, server/cms-oauth.js) NU citeste nicio variabila de etapa: se gardeaza singur pe
//   originea cererii si pe credentialele OAuth.

/** @typedef {'production'|'preview'} SiteStage */

/** Etapele valide. */
export const STAGES = Object.freeze(['production', 'preview']);

/** Branch-ul Git care construieste etapa `preview` pe Cloudflare Pages (comparatie exacta). */
export const PREVIEW_BRANCH = 'cms-sandbox';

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
 * Etapa build-ului. PUBLIC_SITE_STAGE definit si nevid => parseStage(valoarea) (explicit are prioritate; valoare
 * necunoscuta arunca); altfel CF_PAGES_BRANCH === PREVIEW_BRANCH => 'preview'; altfel 'production'.
 * @param {{ PUBLIC_SITE_STAGE?: string, CF_PAGES_BRANCH?: string } | null | undefined} env
 * @returns {SiteStage}
 */
export function resolveStage(env) {
  const explicit = env?.PUBLIC_SITE_STAGE;
  if (explicit !== undefined && explicit !== '') return parseStage(explicit);
  return env?.CF_PAGES_BRANCH === PREVIEW_BRANCH ? 'preview' : 'production';
}
