// Schema de sanitizare pentru markdown-ul din colecțiile de conținut (editat din Decap, deci neîncrezător).
// JS pur, fără `astro:*`: îl importă și astro.config.mjs, și testele.
// Se aplică prin `rehype-sanitize`, ULTIMUL plugin rehype al utilizatorului (vezi `markdown-options.js`).
import { defaultSchema } from 'rehype-sanitize';

/** Etichetele permise într-un text editat: formatare, liste, tabele, linkuri, imagini, cod. Fără `h1` (îl pune pagina). */
const TAG_NAMES = [
  'p', 'br', 'hr', 'strong', 'em', 'del', 'a', 'ul', 'ol', 'li', 'blockquote',
  'h2', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'code', 'pre', 'sup',
];

export const MARKDOWN_SCHEMA = {
  ...defaultSchema,
  tagNames: TAG_NAMES,
  // Atribute doar pe etichetele de mai jos; fără `class`, `style`, `id` liber, fără handlere `on*`.
  attributes: {
    a: ['href', 'title'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['align'],
    td: ['align'],
  },
  // Adresele relative trec; `javascript:`, `data:` etc. sunt respinse.
  protocols: {
    href: ['http', 'https', 'mailto', 'tel'],
    src: ['http', 'https'],
  },
  clobberPrefix: 'md-',
  // Elementele de mai jos se scot cu tot conținutul (restul etichetelor nepermise se desfac, păstrând textul).
  strip: ['script', 'style'],
};
