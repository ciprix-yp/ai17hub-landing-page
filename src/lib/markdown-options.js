// Opțiunile markdown ale site-ului, într-un singur loc: le folosesc și astro.config.mjs, și testele
// (`createMarkdownProcessor`), ca testul de sanitizare să nu poată diverge de configurația reală.
// Ordinea în pipeline-ul Astro: remark-rehype, pluginurile rehype ale utilizatorului, rehypeImages, rehypeHeadingIds,
// rehypeRaw. `rehype-sanitize` e ultimul plugin al utilizatorului; `allowDangerousHtml: false` face ca HTML-ul brut din
// markdown să nu ajungă deloc în arborele hast.
import rehypeSanitize from 'rehype-sanitize';
import { MARKDOWN_SCHEMA } from './markdown-sanitize.js';

export const MARKDOWN_OPTIONS = {
  // Fără Shiki: blocurile de cod ies simple (`pre > code`), fără clase și stiluri inline pe care schema le-ar tăia.
  syntaxHighlight: false,
  remarkRehype: { allowDangerousHtml: false },
  rehypePlugins: [[rehypeSanitize, MARKDOWN_SCHEMA]],
};
