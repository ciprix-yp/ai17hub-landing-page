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

/**
 * Se construiesc si paginile `preview` („drafts”)? FAIL-CLOSED: implicit false.
 * AI17_DRAFT_PAGES: '0' => false; '1' => true, dar pe productia Pages (CF_PAGES=1 si CF_PAGES_BRANCH=main) arunca;
 * orice alta valoare nevida arunca (fara a afisa valoarea); gol/lipsa => se continua cu deductia:
 * etapa `preview` (branch cms-sandbox) => true; CF_PAGES=1 cu un branch nevid diferit de `main` => true
 * (preview-uri Pages); altfel false (inclusiv build local, fara variabile CF_*).
 * @param {{ AI17_DRAFT_PAGES?: string, PUBLIC_SITE_STAGE?: string, CF_PAGES?: string, CF_PAGES_BRANCH?: string } | null | undefined} env
 * @returns {boolean}
 */
export function resolveDraftPages(env) {
  const flag = env?.AI17_DRAFT_PAGES;
  if (flag === '0') return false;
  if (flag === '1') {
    if (env?.CF_PAGES === '1' && env?.CF_PAGES_BRANCH === 'main') {
      throw new Error('AI17_DRAFT_PAGES=1 nu e permis pe build-ul de productie (Pages, branch main); scoate variabila din mediul de build al productiei.');
    }
    return true;
  }
  if (flag !== undefined && flag !== '') {
    throw new Error("AI17_DRAFT_PAGES are o valoare necunoscuta; valorile valide sunt: 0, 1 (sau gol).");
  }
  if (resolveStage(env) === 'preview') return true;
  const branch = env?.CF_PAGES_BRANCH;
  return env?.CF_PAGES === '1' && typeof branch === 'string' && branch !== '' && branch !== 'main';
}
