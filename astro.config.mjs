import { existsSync } from 'node:fs';
import { rename, rmdir } from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

import { ROUTE_KEYS, isDynamicRoute, isLive, pathFor } from './src/i18n/routes.ts';
import { resolveStage } from './src/lib/site-stage.js';
import { cmsAdminIntegration } from './scripts/cms-admin-integration.mjs';

// Etapa (production | preview): PUBLIC_SITE_STAGE explicit, altfel din CF_PAGES_BRANCH (cms-sandbox => preview).
// O valoare necunoscuta opreste build-ul (fail-closed).
const STAGE = resolveStage(process.env);

// Perechile RO ↔ EN (azi paginile legale; unele au slug-uri diferite, deci integrarea sitemap, care potrivește după
// cale fără prefixul de limbă, nu le leagă singură). Se deduc din harta `src/i18n/routes.ts`: chei statice `live` în
// ambele limbi, fără pagina principală (o leagă integrarea singură) și fără 404 (nu intră în sitemap). Rutele
// dinamice sunt excluse până la prima rută dinamică live (perechile lor vin din conținut).
const SITE = 'https://ai17hub.ro';
const BILINGUAL_PAIRS = ROUTE_KEYS.filter(
  (key) => key !== 'home' && key !== '404' && !isDynamicRoute(key) && isLive(key, 'ro') && isLive(key, 'en'),
).map((key) => [`${SITE}${pathFor(key, 'ro')}`, `${SITE}${pathFor(key, 'en')}`]);
// Paginile care ajung în sitemap (le notează `filter`, care rulează înaintea `serialize`): un alternate se emite doar
// dacă și perechea există (EN închis => nicio pagină /en/ => niciun alternate).
const emitted = new Set();

export default defineConfig({
  site: SITE,
  output: 'static',
  // Astro 7 compression drops spaces between words and inline elements
  // (visible in innerText); keep the markup whitespace as authored.
  compressHTML: false,
  integrations: [
    sitemap({
      // hreflang alternate (xhtml:link) între /… și /en/… ; fără pagini /en/ (EN închis) nu apare nimic.
      i18n: { defaultLocale: 'ro', locales: { ro: 'ro', en: 'en' } },
      // Paginile 404 (RO și EN) nu intră în sitemap.
      filter: (page) => {
        if (/\/404\/?$/.test(page)) return false;
        emitted.add(page);
        return true;
      },
      // Alternate (xhtml:link) între paginile legale cu slug-uri diferite.
      serialize: (item) => {
        const pair = BILINGUAL_PAIRS.find(([ro, en]) => item.url === ro || item.url === en);
        if (pair?.every((url) => emitted.has(url))) {
          item.links = [
            { url: pair[0], lang: 'ro' },
            { url: pair[1], lang: 'en' },
          ];
        }
        // Articolele din Jurnal (rută dinamică): perechea se leagă când slug-ul e același în ambele limbi
        // (altfel integrarea nu le potrivește, iar slug-urile diferite se rezolvă din conținut, nu din hartă).
        for (const [from, to] of [['ro', 'en'], ['en', 'ro']]) {
          const prefix = `${SITE}${pathFor('journal', from)}`;
          const other = `${SITE}${pathFor('journal', to)}${item.url.slice(prefix.length)}`;
          if (item.url.startsWith(prefix) && item.url.length > prefix.length && emitted.has(other)) {
            item.links = [
              { url: from === 'ro' ? item.url : other, lang: 'ro' },
              { url: from === 'en' ? item.url : other, lang: 'en' },
            ];
          }
        }
        return item;
      },
    }),
    // Cloudflare Pages servește `404.html` (fișier) pentru căile nepotrivite din același director: /en/404/index.html
    // (cum îl scrie Astro) devine /en/404.html. Fără pagini /en/ (EN închis) nu face nimic.
    {
      name: 'en-404-file',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          const from = new URL('en/404/index.html', dir);
          if (!existsSync(from)) return;
          await rename(from, new URL('en/404.html', dir));
          await rmdir(new URL('en/404/', dir));
        },
      },
    },
    // Editorul CMS (cms/admin/ -> dist/admin/) doar pe `preview`; pe productie pica daca dist/admin exista.
    cmsAdminIntegration(STAGE),
  ],
  vite: {
    plugins: [tailwindcss()],
    // Never inline scripts into HTML: keeps own code in files (scanned by semgrep-dist, CSP-friendly).
    build: { assetsInlineLimit: 0 },
  },
});
