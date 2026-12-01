import { existsSync } from 'node:fs';
import { rename, rmdir } from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// Perechile legale RO ↔ EN au slug-uri diferite, deci integrarea sitemap nu le leagă singură (potrivește după cale,
// fără prefixul de limbă). Aceleași perechi ca LEGAL_EN din src/lib/i18n.ts (un test le compară).
const LEGAL_PAIRS = [
  ['https://ai17hub.ro/legal/confidentialitate/', 'https://ai17hub.ro/en/legal/privacy/'],
  ['https://ai17hub.ro/legal/cookies/', 'https://ai17hub.ro/en/legal/cookies/'],
];
// Paginile care ajung în sitemap (le notează `filter`, care rulează înaintea `serialize`): un alternate se emite doar
// dacă și perechea există (EN închis => nicio pagină /en/ => niciun alternate).
const emitted = new Set();

export default defineConfig({
  site: 'https://ai17hub.ro',
  output: 'static',
  // Astro 7 compression drops spaces between words and inline elements
  // (visible in innerText); keep the markup whitespace as authored.
  compressHTML: false,
  integrations: [
    sitemap({
      // hreflang alternate (xhtml:link) între /… și /en/… ; fără pagini /en/ (EN închis) nu apare nimic.
      i18n: { defaultLocale: 'ro', locales: { ro: 'ro-RO', en: 'en-GB' } },
      // Paginile 404 (RO și EN) nu intră în sitemap.
      filter: (page) => {
        if (/\/404\/?$/.test(page)) return false;
        emitted.add(page);
        return true;
      },
      // Alternate (xhtml:link) între paginile legale cu slug-uri diferite.
      serialize: (item) => {
        const pair = LEGAL_PAIRS.find(([ro, en]) => item.url === ro || item.url === en);
        if (pair?.every((url) => emitted.has(url))) {
          item.links = [
            { url: pair[0], lang: 'ro-RO' },
            { url: pair[1], lang: 'en-GB' },
          ];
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
  ],
  vite: {
    plugins: [tailwindcss()],
    // Never inline scripts into HTML: keeps own code in files (scanned by semgrep-dist, CSP-friendly).
    build: { assetsInlineLimit: 0 },
  },
});
