// Opțiunile markdown ale site-ului, într-un singur loc: le folosesc și astro.config.mjs, și testele
// (`createMarkdownProcessor`), ca testul de sanitizare să nu poată diverge de configurația reală.
// Ordinea în pipeline-ul Astro: remark-rehype, pluginurile rehype ale utilizatorului, rehypeImages, rehypeHeadingIds,
// rehypeRaw. `rehype-sanitize` e ultimul plugin de sanitizare (după el vine doar `rehypeExternalLinks`); `allowDangerousHtml: false` face ca HTML-ul brut din
// markdown să nu ajungă deloc în arborele hast.
import rehypeSanitize from 'rehype-sanitize';
import { rehypeMarkdownHeadingIds } from './markdown-heading-ids.js';
import { MARKDOWN_SCHEMA } from './markdown-sanitize.js';
import { rehypeExternalLinks } from './rehype-external-links.js';

export const MARKDOWN_OPTIONS = {
  // Fără Shiki: blocurile de cod ies simple (`pre > code`), fără clase și stiluri inline pe care schema le-ar tăia.
  syntaxHighlight: false,
  remarkRehype: { allowDangerousHtml: false },
  // Id-urile titlurilor se pun înainte de sanitizare, care le prefixează cu `md-`. Sanitizarea e ultima care LIMITEAZĂ conținutul;
  // `rehypeExternalLinks` vine după ea (target/rel/text ascuns pe linkurile externe, pus de cod, nu de text) și nu adaugă nimic
  // în afara acestor atribute și a unui <span class="sr-only">.
  rehypePlugins: [rehypeMarkdownHeadingIds, [rehypeSanitize, MARKDOWN_SCHEMA], rehypeExternalLinks],
};
