// i18n fără dependențe: două fișiere JSON plate (src/i18n/ro.json, en.json), cheie -> șir.
//
// - `t(lang, 'secțiune.element')` se folosește DOAR în frontmatter-ul .astro (la build). Scripturile din browser
//   NU importă JSON-urile (ar duce ambele limbi în fiecare pagină): primesc textele prin atribute `data-*` sau
//   printr-un <script type="application/json" id="…"> generat la build (CSP `script-src 'self'`: fără scripturi
//   inline executabile), de exemplu `hero-slides-data` în HeroSlideshow.astro.
// - Textele cu marcaje trec prin `segments()`: `{link}…{/link}`, `{strong}…{/strong}`, `{n}` (parametri) și `\n`
//   (rând nou). Componenta randează segmentele cu <a>/<strong>/<br />, fără `set:html`.
import roJson from '../i18n/ro.json' with { type: 'json' };
import enJson from '../i18n/en.json' with { type: 'json' };

export type Lang = 'ro' | 'en';
export const LANGS: readonly Lang[] = ['ro', 'en'];
export const DEFAULT_LANG: Lang = 'ro';

/** Cheile existente (din ro.json): o cheie greșită într-un `t(lang, '…')` pică la `astro check`. */
export type TextKey = keyof typeof roJson;

const RO: Readonly<Record<string, string>> = roJson;
const EN: Readonly<Record<string, string>> = enJson;

/** `PUBLIC_EN_ENABLED`: `0`, `false`, `off` sau `no` (fără diferență de majuscule, cu spații) închid engleza; altfel e deschisă. */
export function parseEnEnabled(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  return !['0', 'false', 'off', 'no'].includes(value.trim().toLowerCase());
}

/**
 * Comutatorul de build al versiunii engleze, citit din `PUBLIC_EN_ENABLED` (variabilă de build, ca
 * `PUBLIC_TURNSTILE_SITE_KEY`). Implicit DESCHIS: o valoare EN goală oprește build-ul. Închis: nu se generează
 * nicio pagină `/en/**`, nu apar comutatorul de limbă, `hreflang="en"` și intrările `/en/` din sitemap, iar
 * HTML-ul românesc rămâne ca fără EN. (`import.meta.env` lipsește când modulul rulează direct în Node, în teste.)
 */
export const EN_ENABLED: boolean = parseEnEnabled(import.meta.env?.PUBLIC_EN_ENABLED);

/** Textul cheii în limba cerută. Aruncă dacă cheia lipsește în RO sau (cu EN activat) dacă EN e gol. */
export function t(lang: Lang, key: TextKey): string {
  const ro = RO[key];
  if (ro === undefined) throw new Error(`i18n: cheia „${key}” lipsește din ro.json`);
  if (lang === 'ro') return ro;
  const en = EN[key];
  if (en !== undefined && en !== '') return en;
  // Un șir gol în RO (ex. prefixul monedei) e gol intenționat și în EN.
  if (ro === '') return '';
  if (EN_ENABLED) throw new Error(`i18n: cheia „${key}” nu are valoare în en.json`);
  return ro;
}

export type SegmentType = 'text' | 'link' | 'strong' | 'br';
export interface Segment {
  type: SegmentType;
  text: string;
}

const MARKUP = /\{(link|strong)\}([\s\S]*?)\{\/\1\}|\n/g;

/** Înlocuiește `{nume}` din `params`; marcajele `{link}`/`{strong}` rămân. Un parametru lipsă aruncă eroare. */
function fill(text: string, params: Readonly<Record<string, string | number>>): string {
  return text.replace(/\{(?!\/?(?:link|strong)\})([A-Za-z]\w*)\}/g, (_m, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`i18n: parametrul „{${name}}” lipsește din „${text}”`);
    return String(value);
  });
}

/** Text simplu cu parametri (ex. `alt` cu numărul pozei), fără marcaje. */
export function tf(lang: Lang, key: TextKey, params: Readonly<Record<string, string | number>>): string {
  return fill(t(lang, key), params);
}

/**
 * Desparte un text cu marcaje în segmente. `{n}` (și orice `{nume}`) se înlocuiește din `params`;
 * un parametru lipsă sau un marcaj dezechilibrat aruncă eroare.
 */
export function segments(text: string, params: Readonly<Record<string, string | number>> = {}): Segment[] {
  const filled = fill(text, params);
  const out: Segment[] = [];
  let last = 0;
  const push = (type: SegmentType, chunk: string) => {
    if (type === 'text' && chunk === '') return;
    if (type === 'text' && /\{\/?(?:link|strong)\}/.test(chunk)) {
      throw new Error(`i18n: marcaj dezechilibrat în „${text}”`);
    }
    out.push({ type, text: chunk });
  };
  for (const m of filled.matchAll(MARKUP)) {
    push('text', filled.slice(last, m.index));
    if (m[1] === undefined) push('br', '');
    else push(m[1] === 'link' ? 'link' : 'strong', m[2] ?? '');
    last = (m.index ?? 0) + m[0].length;
  }
  push('text', filled.slice(last));
  return out;
}

/** Textul unei chei, spart în segmente (vezi `segments`). */
export function tSegments(lang: Lang, key: TextKey, params: Readonly<Record<string, string | number>> = {}): Segment[] {
  return segments(t(lang, key), params);
}

/** Pagina principală în limba dată. */
export const homePath = (lang: Lang): string => (lang === 'en' ? '/en/' : '/');

export type LegalPage = 'privacy' | 'cookies' | 'terms';

const LEGAL_RO: Readonly<Record<LegalPage, string>> = {
  privacy: '/legal/confidentialitate',
  cookies: '/legal/cookies',
  terms: '/legal/termeni',
};
/**
 * Paginile legale care au versiune engleză (confidențialitatea și cookies; rutele din `pages/en/[...slug].astro`).
 * Termenii rămân doar în română: din EN linkul merge la pagina românească, marcat „(in Romanian)” (vezi `legalLink`).
 */
const LEGAL_EN: Readonly<Partial<Record<LegalPage, string>>> = {
  privacy: '/en/legal/privacy',
  cookies: '/en/legal/cookies',
};

/** Perechile legale RO ↔ EN (aceleași ca în `alternateUrl`), pentru sitemap și teste. */
export const LEGAL_PAIRS: ReadonlyArray<{ ro: string; en: string }> = (Object.keys(LEGAL_EN) as LegalPage[]).map((page) => ({
  ro: LEGAL_RO[page],
  en: LEGAL_EN[page] as string,
}));

/**
 * Linkul către o pagină legală, pentru limba paginii; `romanian: true` = pagina e în română (EN fără versiune).
 * Cu slash final (forma canonică a paginii), ca linkul să nu treacă prin redirecționarea 308.
 */
export function legalLink(lang: Lang, page: LegalPage): { href: string; romanian: boolean } {
  const en = lang === 'en' ? LEGAL_EN[page] : undefined;
  if (en !== undefined) return { href: withSlash(en), romanian: false };
  return { href: withSlash(LEGAL_RO[page]), romanian: lang === 'en' };
}

/** Calea fără slash final (cu excepția rădăcinii), ca `/en` și `/en/` să fie aceeași pagină. */
const trimSlash = (p: string): string => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p);

/** Forma canonică a paginilor generate (director cu slash final), ca hreflang să coincidă cu `canonical` și sitemap. */
const withSlash = (p: string): string => (p.endsWith('/') ? p : `${p}/`);

/**
 * URL-ul echivalent în cealaltă limbă, pentru comutator și hreflang; `null` dacă pagina nu are echivalent
 * (sau engleza e închisă). Pagina principală: `/` ↔ `/en/`; paginile legale după `LEGAL_EN`.
 */
export function alternateUrl(lang: Lang, pathname: string): string | null {
  if (!EN_ENABLED) return null;
  const path = trimSlash(pathname);
  if (lang === 'ro') {
    if (path === '/') return '/en/';
    for (const [page, roPath] of Object.entries(LEGAL_RO) as [LegalPage, string][]) {
      if (path === roPath) return LEGAL_EN[page] === undefined ? null : withSlash(LEGAL_EN[page]);
    }
    return null;
  }
  if (path === '/en') return '/';
  for (const [page, enPath] of Object.entries(LEGAL_EN) as [LegalPage, string][]) {
    if (path === trimSlash(enPath)) return withSlash(LEGAL_RO[page]);
  }
  return null;
}
