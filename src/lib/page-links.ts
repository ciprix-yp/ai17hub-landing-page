// Linkurile din conținutul paginilor (Incubare, Spații) și mici ajutoare de text. Modul pur, fără `astro:*`.
//
// Un link din conținut e o cheie de rută din `routes.ts` (+ ancoră + parametru dintr-o listă închisă), nu un URL liber.
// Se rezolvă în build-ul curent: ruta-țintă trebuie construită (`isBuilt`), altfel linkul se ascunde (`undefined`),
// ca să nu existe nicio legătură spre o pagină care nu e în acest dist.
import { ROUTES, isBuilt, pathFor, type RouteKey, type RouteLang } from '../i18n/routes.ts';
import { PLACEHOLDERS } from './placeholders.js';

export interface PageLink {
  label: string;
  route: RouteKey;
  hash?: string;
  query?: string;
}

export interface ResolvedLink {
  href: string;
  label: string;
}

/**
 * Adresa unui link din conținut, în limba dată, sau `undefined` dacă ținta nu se construiește în acest build.
 * `contact` încă nu are pagină (`planned`): cade pe pagina principală a limbii, la formularul existent (`#aplica`).
 */
export function resolveLink(link: PageLink, lang: RouteLang, drafts: boolean): ResolvedLink | undefined {
  let key = link.route;
  let hash = link.hash;
  if (key === 'contact' && !isBuilt('contact', lang, drafts)) {
    key = 'home';
    hash = 'aplica';
  }
  if (!isBuilt(key, lang, drafts) || ROUTES[key][lang].path.includes('{slug}')) return undefined;
  const query = link.query === undefined ? '' : `?${link.query}`;
  const anchor = hash === undefined ? '' : `#${hash}`;
  return { href: `${pathFor(key, lang)}${query}${anchor}`, label: link.label };
}

export interface TextPart {
  text: string;
  /** `true` la marcajul „[de completat]” / „[to be completed]”. */
  gap: boolean;
}

/** Desparte un text în bucăți, ca marcajele de completat să poată fi afișate discret, dar vizibil. */
export function splitGaps(value: string): TextPart[] {
  const parts: TextPart[] = [];
  let rest = value;
  for (;;) {
    const lower = rest.toLowerCase();
    let at = -1;
    let len = 0;
    for (const marker of PLACEHOLDERS) {
      const i = lower.indexOf(marker);
      if (i !== -1 && (at === -1 || i < at)) {
        at = i;
        len = marker.length;
      }
    }
    if (at === -1) break;
    if (at > 0) parts.push({ text: rest.slice(0, at), gap: false });
    parts.push({ text: rest.slice(at, at + len), gap: true });
    rest = rest.slice(at + len);
  }
  if (rest !== '') parts.push({ text: rest, gap: false });
  return parts;
}

/** Spațiu fix între număr și €/%/lei, ca unitatea să nu treacă singură pe rândul următor. */
export const nbsp = (value: string): string => value.replace(/(\d) (€|%|lei)/g, '$1 $2');

/** `true` dacă textul e (doar) un marcaj de completat. */
export const isGap = (value: string): boolean => PLACEHOLDERS.includes(value.trim().toLowerCase());

/** Prețul pe lună: număr (sau interval) formatat pentru limbă; separatorul de mii doar de la 5 cifre (ca în `Intl` ro). */
export function formatAmount(lang: RouteLang, price: number, priceMax?: number): string {
  const nf = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'ro-RO');
  return priceMax === undefined || priceMax === price ? nf.format(price) : `${nf.format(price)}–${nf.format(priceMax)}`;
}

/** Luna fotografiei (`AAAA-LL`) în limba paginii, ex. „mai 2026” / „May 2026”. */
export function formatTaken(lang: RouteLang, taken: string): string {
  const [year, month] = taken.split('-').map(Number);
  const name = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ro-RO', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
  return `${name} ${year}`;
}
