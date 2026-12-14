// Harta unică de rute: cheie -> adresa RO, adresa EN și starea fiecărei variante.
//
// Adresele sunt ÎNGHEȚATE (aprobate). Orice schimbare cere redirect 301 și aprobare explicită;
// `tests/routes.test.mjs` păstrează un snapshot al întregului tabel și pică la orice diferență.
//
// - `live`: pagina există și își generează ruta, intră în sitemap și în hreflang.
// - `preview`: pagina se construiește DOAR când build-ul are „drafts” activ (preview-uri, vezi
//   `resolveDraftPages` din `lib/site-stage.js`); în producție nu se generează, iar paginile `live` nu trimit
//   spre ea (nav, subsol, comutator de limbă, hreflang și sitemap rămân pe `isLive`, strict).
// - `planned`: adresa e rezervată, dar nu se generează nicio rută și nu apare în sitemap.
// - Rutele dinamice au un placeholder `{slug}` (vezi `pathFor`, `keyForPath`).
//
// Fără importuri și fără `astro:*`: fișierul e importat și din `astro.config.mjs` și din `scripts/` (Node simplu,
// la încărcarea configului); „drafts” vine ca parametru. `RouteLang` are aceeași valoare ca `Lang` din `lib/i18n.ts` (structural compatibile),
// ca modulul să rămână fără dependențe circulare.

export type RouteLang = 'ro' | 'en';
export type RouteStatus = 'live' | 'preview' | 'planned';

export interface RouteVariant {
  /** Adresa cu slash final (excepție: 404); `{slug}` marchează segmentul dinamic. */
  readonly path: string;
  readonly status: RouteStatus;
}

export interface RouteEntry {
  readonly ro: RouteVariant;
  readonly en: RouteVariant;
}

const live = (path: string): RouteVariant => ({ path, status: 'live' });
const preview = (path: string): RouteVariant => ({ path, status: 'preview' });
const planned = (path: string): RouteVariant => ({ path, status: 'planned' });

export const ROUTES = {
  home: { ro: live('/'), en: live('/en/') },
  incubation: { ro: preview('/incubare/'), en: preview('/en/incubation/') },
  spaces: { ro: preview('/spatii/'), en: preview('/en/spaces/') },
  venue: { ro: planned('/inchiriere-sali/'), en: planned('/en/venue-rental/') },
  lab: { ro: planned('/digital-lab/'), en: planned('/en/digital-lab/') },
  partners: { ro: planned('/parteneri/'), en: planned('/en/partners/') },
  events: { ro: live('/evenimente/'), en: live('/en/events/') },
  event: { ro: planned('/evenimente/{slug}/'), en: planned('/en/events/{slug}/') },
  about: { ro: planned('/despre/'), en: planned('/en/about/') },
  contact: { ro: planned('/contact/'), en: planned('/en/contact/') },
  privacy: { ro: live('/legal/confidentialitate/'), en: live('/en/legal/privacy/') },
  cookies: { ro: live('/legal/cookies/'), en: live('/en/legal/cookies/') },
  terms: { ro: live('/legal/termeni/'), en: planned('/en/legal/terms/') },
  confirm: { ro: planned('/confirmare/'), en: planned('/en/confirmation/') },
  '404': { ro: live('/404'), en: live('/en/404') },
  journal: { ro: planned('/jurnal/'), en: planned('/en/journal/') },
  article: { ro: planned('/jurnal/{slug}/'), en: planned('/en/journal/{slug}/') },
  'lab-bim': { ro: planned('/digital-lab/modelare-bim/'), en: planned('/en/digital-lab/bim-modeling/') },
  'lab-lidar': { ro: planned('/digital-lab/scanare-lidar/'), en: planned('/en/digital-lab/lidar-scanning/') },
  'lab-urban': { ro: planned('/digital-lab/urban-intelligence/'), en: planned('/en/digital-lab/urban-intelligence/') },
  'lab-energy': { ro: planned('/digital-lab/eficienta-energetica/'), en: planned('/en/digital-lab/energy-efficiency/') },
  community: { ro: planned('/comunitate/'), en: planned('/en/community/') },
} as const satisfies Record<string, RouteEntry>;

export type RouteKey = keyof typeof ROUTES;
export const ROUTE_KEYS = Object.keys(ROUTES) as RouteKey[];
export const ROUTE_LANGS: readonly RouteLang[] = ['ro', 'en'];

export interface RouteParams {
  readonly slug?: string;
}

/** Alternatele hreflang: doar variantele `live`; `x-default` arată spre RO (sau spre EN dacă RO nu e live). */
export interface Alternates {
  ro?: string;
  en?: string;
  'x-default'?: string;
}

const PLACEHOLDER = '{slug}';
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Calea fără slash final (cu excepția rădăcinii), ca `/en` și `/en/` să fie aceeași pagină. */
const trimSlash = (p: string): string => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p);

const isDynamic = (path: string): boolean => path.includes(PLACEHOLDER);

/**
 * `pathFor` pe o hartă dată (exportată pentru teste cu hărți sintetice). Un slug care ar da adresa unei rute
 * statice din aceeași hartă și limbă e respins (ambiguu); lista adreselor statice se deduce din hartă.
 */
export function pathForIn(routes: Readonly<Record<string, RouteEntry>>, key: string, lang: RouteLang, params: RouteParams = {}): string {
  const { path } = routes[key][lang];
  if (!isDynamic(path)) return path;
  const { slug } = params;
  if (slug === undefined || !SLUG_RE.test(slug)) {
    throw new Error(`Ruta "${key}" cere un slug valid (litere mici, cifre, cratimă); primit: ${String(slug)}`);
  }
  const out = path.replace(PLACEHOLDER, slug);
  const collides = Object.values(routes).some((entry) => !isDynamic(entry[lang].path) && trimSlash(entry[lang].path) === trimSlash(out));
  if (collides) throw new Error(`Slug-ul „${slug}” din ruta "${key}" coliziona cu o rută statică (${out})`);
  return out;
}

/** Adresa unei rute; la rutele dinamice cere `params.slug` (litere mici, cifre, cratimă). */
export function pathFor(key: RouteKey, lang: RouteLang, params: RouteParams = {}): string {
  return pathForIn(ROUTES, key, lang, params);
}

export const isDynamicRoute = (key: RouteKey): boolean => isDynamic(ROUTES[key].ro.path);

/** `true` dacă varianta există azi (generează rută, intră în sitemap). */
export const isLive = (key: RouteKey, lang: RouteLang): boolean => ROUTES[key][lang].status === 'live';

/** `true` dacă varianta se construiește: `live`, sau `preview` când build-ul are „drafts” activ. */
export const isBuilt = (key: RouteKey, lang: RouteLang, drafts: boolean): boolean => {
  const { status } = ROUTES[key][lang];
  return status === 'live' || (drafts && status === 'preview');
};

export interface LiveRoute {
  readonly key: RouteKey;
  readonly lang: RouteLang;
  /** Adresa, cu `{slug}` neînlocuit la rutele dinamice. */
  readonly path: string;
}

/** Variantele care se construiesc (`live`, plus `preview` cu „drafts”), pentru generarea rutelor. */
export function builtRoutes(drafts: boolean): LiveRoute[] {
  const out: LiveRoute[] = [];
  for (const key of ROUTE_KEYS) {
    for (const lang of ROUTE_LANGS) {
      if (isBuilt(key, lang, drafts)) out.push({ key, lang, path: ROUTES[key][lang].path });
    }
  }
  return out;
}

/** Toate variantele `live`, pentru sitemap și hreflang. */
export const liveRoutes = (): LiveRoute[] => builtRoutes(false);

/** Perechile hreflang ale unei chei, doar între variantele `live`. */
export function alternatesFor(key: RouteKey, params: RouteParams = {}): Alternates {
  const out: Alternates = {};
  if (isLive(key, 'ro')) out.ro = pathFor(key, 'ro', params);
  if (isLive(key, 'en')) out.en = pathFor(key, 'en', params);
  const def = out.ro ?? out.en;
  if (def !== undefined) out['x-default'] = def;
  return out;
}

export interface MatchedRoute {
  readonly key: RouteKey;
  readonly lang: RouteLang;
  /** Doar la rutele dinamice. */
  readonly slug?: string;
}

/**
 * Inversa lui `pathFor`: cheia, limba și (la rute dinamice) slug-ul unei adrese; `null` dacă nu o recunoaște.
 * Tolerantă la slash final lipsă sau în plus. Nu ține cont de stare (recunoaște și rutele `planned`).
 * Prioritate: două treceri, întâi rutele statice (potrivire exactă), apoi cele dinamice; o rută statică
 * câștigă întotdeauna în fața uneia dinamice cu același prefix.
 */
export function keyForPath(path: string): MatchedRoute | null {
  const target = trimSlash(path);
  for (const key of ROUTE_KEYS) {
    for (const lang of ROUTE_LANGS) {
      if (!isDynamic(ROUTES[key][lang].path) && trimSlash(ROUTES[key][lang].path) === target) return { key, lang };
    }
  }
  for (const key of ROUTE_KEYS) {
    for (const lang of ROUTE_LANGS) {
      const pattern = trimSlash(ROUTES[key][lang].path);
      if (!isDynamic(pattern)) continue;
      const [prefix] = pattern.split(PLACEHOLDER);
      if (!target.startsWith(prefix)) continue;
      const slug = target.slice(prefix.length);
      if (SLUG_RE.test(slug)) return { key, lang, slug };
    }
  }
  return null;
}
