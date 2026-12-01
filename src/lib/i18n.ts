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

/**
 * Pasul 1 din 3: engleza nu e publicată. Cât timp e `false`, o valoare EN goală cade pe textul românesc (nicio
 * pagină EN nu există încă). Pasul 2 o face `true`: de atunci o valoare EN goală oprește build-ul.
 */
export const EN_ENABLED = false;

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

/**
 * URL-ul echivalent în cealaltă limbă, pentru comutator și hreflang; `null` dacă pagina nu are echivalent.
 * Stub în pasul 1: doar pagina principală; pasul 2 îl completează cu restul rutelor.
 */
export function alternateUrl(lang: Lang, pathname: string): string | null {
  if (lang === 'ro' && pathname === '/') return '/en/';
  if (lang === 'en' && (pathname === '/en/' || pathname === '/en')) return '/';
  return null;
}
