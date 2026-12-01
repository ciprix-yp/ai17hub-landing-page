import { existsSync } from 'node:fs';
import { rename, rmdir } from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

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
      filter: (page) => !/\/404\/?$/.test(page),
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
