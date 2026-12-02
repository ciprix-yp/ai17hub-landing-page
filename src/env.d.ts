/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Cheia publică a widgetului Cloudflare Turnstile (la build; local de test: 1x00000000000000000000AA). */
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
  /**
   * Suprascriere explicita optionala a etapei: `production` sau `preview` (zona de test cu editorul CMS). Fara ea, etapa
   * se deduce din CF_PAGES_BRANCH. Vezi src/lib/site-stage.js.
   * Declaratia e doar pentru tipuri: sursa reala este DOAR `process.env` (gardele, astro.config.mjs si scripturile nu
   * citesc `import.meta.env`).
   */
  readonly PUBLIC_SITE_STAGE?: string;
}
