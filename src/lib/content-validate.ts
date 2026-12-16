// Validări pure peste lista intrărilor de conținut (fără runtime Astro). Mesajele de eroare sunt în română.
//
// `key` = numele fișierului fără `.ro.md` / `.en.md`; `lang` = sufixul din numele fișierului. Nici una nu vine din frontmatter.
import { ROUTES, isDynamicRoute, type RouteKey, type RouteLang, type RouteStatus } from '../i18n/routes.ts';
import { SLUG_PATTERN } from './content-schemas.ts';

export type ContentLang = RouteLang;

const FILE_RE = /(?:^|\/)([^/]+)\.(ro|en)\.md$/;

/** Limba din numele fișierului (`*.ro.md` / `*.en.md`); aruncă la orice alt nume. */
export function langFromFilePath(filePath: string): ContentLang {
  const m = FILE_RE.exec(filePath);
  if (!m) throw new Error(`Nume de fișier de conținut invalid: „${filePath}” (se cere <cheie>.ro.md sau <cheie>.en.md)`);
  return m[2] as ContentLang;
}

/** Cheia stabilă: numele fișierului fără sufixul de limbă; aruncă la nume invalid sau la cheie care nu e kebab-case. */
export function keyFromFilePath(filePath: string): string {
  const m = FILE_RE.exec(filePath);
  if (!m) throw new Error(`Nume de fișier de conținut invalid: „${filePath}” (se cere <cheie>.ro.md sau <cheie>.en.md)`);
  if (!SLUG_PATTERN.test(m[1])) {
    throw new Error(`Cheie invalidă în numele fișierului „${filePath}”: „${m[1]}” (kebab-case, litere mici, fără puncte)`);
  }
  return m[1];
}

export interface ContentEntryInfo {
  readonly collection: string;
  readonly key: string;
  readonly lang: ContentLang;
  /** Lipsește la colecțiile de pagini (`PAGE_COLLECTIONS`): adresa lor vine din harta de rute. */
  readonly slug?: string;
  /**
   * Câmpuri care trebuie să fie identice în RO și EN pentru aceeași cheie (ex. `kind`, `date`, fișierele foto la `archive`;
   * id-uri, prețuri, imagini și număr de elemente la paginile din `PAGE_COLLECTIONS`).
   * Se compară doar când ambele variante o au; altfel colecția nu are astfel de câmpuri.
   */
  readonly parity?: Readonly<Record<string, string>>;
  /** Golurile unei pagini (placeholder-e, prețuri lipsă); o pagină `live` într-o limbă nu are voie să le aibă în acea limbă. */
  readonly gaps?: readonly string[];
  /** Doar la `archive`: slug-ul articolului din Jurnal la care trimite intrarea (trebuie să existe în `journal`, în aceeași limbă). */
  readonly article?: string;
}

/** Colecțiile de pagini: cheile fișierelor sunt chei din harta de rute (singurele permise), iar adresa vine de acolo. */
export const PAGE_COLLECTIONS: Readonly<Record<string, readonly RouteKey[]>> = {
  'incubation-page': ['incubation'],
  'spaces-page': ['spaces'],
};

/** Colecțiile ale căror chei pot coincide cu o cheie din harta de rute; slug-ul lor trebuie să fie cel din hartă. */
const ROUTED_COLLECTIONS: ReadonlySet<string> = new Set(['pages', 'spaces', 'services']);

/** Starea unei rute într-o limbă (implicit din `ROUTES`); injectabilă ca testele să poată folosi o hartă sintetică. */
export type RouteStatusOf = (key: string, lang: ContentLang) => RouteStatus | undefined;
const routeStatusFromMap: RouteStatusOf = (key, lang) => (Object.hasOwn(ROUTES, key) ? ROUTES[key as RouteKey][lang].status : undefined);

const file = (e: ContentEntryInfo): string => `${e.collection}/${e.key}.${e.lang}.md`;

/** Ultimul segment al rutei (`/incubare/` -> `incubare`); `undefined` la rădăcină (`/`, `/en/`). */
function lastSegment(path: string): string | undefined {
  const segs = path.split('/').filter(Boolean);
  const last = segs[segs.length - 1];
  return last === 'en' && segs.length === 1 ? undefined : last;
}

/** Slug-ul unei intrări: cel din frontmatter, sau (la colecțiile de pagini) cel derivat din harta de rute. */
function slugOf(e: ContentEntryInfo): string | undefined {
  if (e.slug !== undefined) return e.slug;
  if (!Object.hasOwn(PAGE_COLLECTIONS, e.collection) || !Object.hasOwn(ROUTES, e.key)) return undefined;
  return lastSegment(ROUTES[e.key as RouteKey][e.lang].path);
}

/** Erorile specifice colecțiilor de pagini: cheie nepermisă și goluri pe o rută `live`. */
function pageEntryErrors(e: ContentEntryInfo, statusOf: RouteStatusOf): string[] {
  if (!Object.hasOwn(PAGE_COLLECTIONS, e.collection)) return [];
  const allowed = PAGE_COLLECTIONS[e.collection];
  if (!allowed.includes(e.key as RouteKey)) {
    return [`${file(e)}: cheie nepermisă în colecția „${e.collection}” (se acceptă doar: ${allowed.join(', ')}; cheia e cea din harta de rute).`];
  }
  if (statusOf(e.key, e.lang) === 'live' && e.gaps !== undefined && e.gaps.length > 0) {
    return [`${file(e)}: ruta „${e.key}” e live în ${e.lang.toUpperCase()}, dar conținutul are goluri (completează înainte de lansare): ${e.gaps.join('; ')}.`];
  }
  return [];
}

/** Întoarce lista erorilor (goală = valid). */
export function validateContent(entries: readonly ContentEntryInfo[], statusOf: RouteStatusOf = routeStatusFromMap): string[] {
  const errors: string[] = [];
  const seen = new Map<string, ContentEntryInfo>();
  const slugs = new Map<string, ContentEntryInfo>();

  for (const e of entries) {
    // (b) duplicate cheie+limbă
    const id = `${e.collection}\0${e.key}\0${e.lang}`;
    if (seen.has(id)) errors.push(`${file(e)}: cheie duplicată (același key și aceeași limbă în colecția „${e.collection}”).`);
    else seen.set(id, e);

    // (e) colecțiile de pagini: doar cheile permise; o pagină cu rută `live` nu are goluri în limba respectivă
    errors.push(...pageEntryErrors(e, statusOf));

    const slug = slugOf(e);
    if (slug === undefined) continue;

    // (b) slug duplicat per colecție și limbă
    const sid = `${e.collection}\0${e.lang}\0${slug}`;
    const other = slugs.get(sid);
    if (other && other.key !== e.key) {
      errors.push(`${file(e)}: slug „${slug}” duplicat, folosit și de ${file(other)}.`);
    } else if (!other) slugs.set(sid, e);

    if (!SLUG_PATTERN.test(slug)) {
      errors.push(`${file(e)}: slug „${slug}” invalid (kebab-case, litere mici, fără diacritice).`);
    }

    // (c) slug-ul din harta de rute, la intrările care corespund unei chei de rută
    if (ROUTED_COLLECTIONS.has(e.collection) && Object.hasOwn(ROUTES, e.key)) {
      const key = e.key as RouteKey;
      if (!isDynamicRoute(key)) {
        const expected = lastSegment(ROUTES[key][e.lang].path);
        if (expected !== undefined && slug !== expected) {
          errors.push(`${file(e)}: slug „${slug}” diferă de cel din harta de rute („${expected}”, ${ROUTES[key][e.lang].path}).`);
        }
      }
    }
  }

  // (e) `archive.article` trebuie să fie slug-ul unui articol existent din `journal`, în aceeași limbă
  const journalSlugs = new Set(entries.filter((e) => e.collection === 'journal').map((e) => `${e.lang}\0${e.slug}`));
  for (const e of entries) {
    if (e.collection === 'archive' && e.article && !journalSlugs.has(`${e.lang}\0${e.article}`)) {
      errors.push(`${file(e)}: câmpul „article” trimite la „${e.article}”, dar nu există un articol cu acest slug în colecția „journal” (${e.lang.toUpperCase()}).`);
    }
  }

  // (a) fiecare cheie în ambele limbi, în aceeași colecție
  const langs = new Map<string, Set<ContentLang>>();
  const byLang = new Map<string, Partial<Record<ContentLang, ContentEntryInfo>>>();
  for (const e of entries) {
    const k = `${e.collection}\0${e.key}`;
    langs.set(k, (langs.get(k) ?? new Set()).add(e.lang));
    byLang.set(k, { ...byLang.get(k), [e.lang]: e });
  }
  // (d) câmpurile care trebuie să coincidă între limbi (kind, date, fotografiile la `archive`)
  for (const pair of byLang.values()) {
    const { ro, en } = pair;
    // Jurnal: slug identic în RO și EN (sitemap-ul leagă perechea de articole doar așa, vezi astro.config.mjs).
    if (ro && en && ro.collection === 'journal' && ro.slug !== en.slug) {
      errors.push(`${file(en)}: slug-ul „${en.slug}” diferă de cel RO („${ro.slug}”) la cheia „${en.key}” din colecția „journal”; articolele din Jurnal au același slug în ambele limbi (altfel sitemap-ul nu leagă perechea RO/EN).`);
    }
    if (!ro?.parity || !en?.parity) continue;
    for (const field of new Set([...Object.keys(ro.parity), ...Object.keys(en.parity)])) {
      const [a, b] = [ro.parity[field], en.parity[field]];
      if (a !== b) {
        errors.push(`${file(en)}: câmpul „${field}” diferă între RO („${a ?? 'lipsește'}”) și EN („${b ?? 'lipsește'}”) la cheia „${en.key}” din colecția „${en.collection}”; trebuie să fie identic în ambele limbi.`);
      }
    }
  }
  for (const [k, set] of langs) {
    const [collection, key] = k.split('\0');
    for (const lang of ['ro', 'en'] as const) {
      if (!set.has(lang)) {
        const missing = `${collection}/${key}.${lang}.md`;
        errors.push(`${missing}: lipsește varianta ${lang.toUpperCase()} a cheii „${key}” din colecția „${collection}” (există doar ${[...set].join(', ').toUpperCase()}).`);
      }
    }
  }
  return errors;
}

/** Aruncă o eroare cu toate problemele găsite, dacă există. */
export function assertValidContent(entries: readonly ContentEntryInfo[]): void {
  const errors = validateContent(entries);
  if (errors.length > 0) throw new Error(`Conținut invalid:\n- ${errors.join('\n- ')}`);
}
