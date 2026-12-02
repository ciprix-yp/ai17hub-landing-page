/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Cheia publică a widgetului Cloudflare Turnstile (la build; local de test: 1x00000000000000000000AA). */
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
  /** Etapa site-ului: `production` (implicit) sau `preview` (zona de test cu editorul CMS). Vezi src/lib/site-stage.js. */
  readonly PUBLIC_SITE_STAGE?: string;
}
