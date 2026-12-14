// Schema de sanitizare pentru markdown-ul din colecțiile de conținut (editat din Decap, deci neîncrezător).
// JS pur, fără `astro:*`: îl importă și astro.config.mjs, și testele.
// Se aplică prin `rehype-sanitize`, ULTIMUL plugin rehype al utilizatorului (vezi `markdown-options.js`).
import { defaultSchema } from 'rehype-sanitize';

/** Etichetele permise într-un text editat: formatare, liste, tabele, linkuri, imagini, cod. Fără `h1` (îl pune pagina). */
const TAG_NAMES = [
  'p', 'br', 'hr', 'strong', 'em', 'del', 'a', 'ul', 'ol', 'li', 'blockquote',
  'h2', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'code', 'pre', 'sup',
];

/** Protocol-santinelă pentru `src`: nicio adresă reală nu îl are, deci rămân doar adresele relative. */
export const NO_PROTOCOL = 'md-fara-protocol';

export const MARKDOWN_SCHEMA = {
  ...defaultSchema,
  tagNames: TAG_NAMES,
  // Atribute doar pe etichetele de mai jos; fără `class`, `style`, `id` liber, fără handlere `on*`.
  attributes: {
    a: ['href', 'title'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['align'],
    td: ['align'],
    // Doar titlurile au `id` (pus de rehypeMarkdownHeadingIds); sanitizarea îl prefixează cu `md-` (clobber).
    h2: ['id'],
    h3: ['id'],
    h4: ['id'],
  },
  // Adresele relative trec; `javascript:`, `data:` etc. sunt respinse. Imaginile: doar adrese relative (fără protocol),
  // fiindcă CSP-ul (`img-src 'self' data:`) ar bloca oricum imaginile externe.
  // ATENȚIE: `src: []` NU interzice protocoalele (hast-util-sanitize tratează lista goală ca „fără verificare”, deci
  // `javascript:` și `data:` ar trece); de aceea lista are un protocol-santinelă care nu apare în practică.
  protocols: {
    href: ['http', 'https', 'mailto', 'tel'],
    src: [NO_PROTOCOL],
  },
  clobberPrefix: 'md-',
  // Elementele de mai jos se scot cu tot conținutul (restul etichetelor nepermise se desfac, păstrând textul).
  strip: ['script', 'style'],
};
