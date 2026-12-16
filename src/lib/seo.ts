// Constructori JSON-LD (schema.org): funcții pure care întorc obiecte. Serializarea se face cu `serializeJsonLd`.
//
// - Datele firmei vin din firm.js, contactul din contact.ts, textele paginii din i18n; nimic nu e scris de mână în layout.
// - Doar `localBusiness` e emis azi de BaseLayout; restul constructorilor sunt gata pentru paginile viitoare.
// - Evenimentele sunt DOAR fizice (Place + OfflineEventAttendanceMode); online sau mixt sunt respinse.
import { firm } from './firm.js';
import { CONTACT_EMAIL, CONTACT_TELEPHONE } from './contact.ts';
import { t, EN_ENABLED, type Lang } from './i18n.ts';
import { pathFor, type RouteKey } from '../i18n/routes.ts';

export const SITE_ORIGIN = 'https://ai17hub.ro';
export const ORGANIZATION_ID = `${SITE_ORIGIN}/#organization`;
export const BUSINESS_ID = `${SITE_ORIGIN}/#business`;
const WEBSITE_ID = `${SITE_ORIGIN}/#website`;

export type JsonLdValue = string | number | boolean | null | JsonLdValue[] | { [key: string]: JsonLdValue };
export type JsonLdNode = { [key: string]: JsonLdValue };

const CONTEXT = 'https://schema.org';
const OFFLINE_MODE = 'https://schema.org/OfflineEventAttendanceMode';
// ISO 8601 cu oră și fus orar obligatoriu (Z sau ±HH:MM).
const ISO_WITH_TZ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** JSON pentru un <script type="application/ld+json">: `<` devine `<`, ca un text din date să nu poată închide scriptul. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function homeUrl(lang: Lang): string {
  return lang === 'en' ? `${SITE_ORIGIN}/en/` : `${SITE_ORIGIN}/`;
}

/** Operatorul juridic (fără @context: se folosește și imbricat). */
function legalOperator(): JsonLdNode {
  return { '@type': 'Organization', name: firm('FIRMA_DENUMIRE') };
}

/** Operatorul juridic al hub-ului, cu `@id` stabil. */
export function organization(lang: Lang = 'ro'): JsonLdNode {
  return {
    '@context': CONTEXT,
    '@type': 'Organization',
    '@id': ORGANIZATION_ID,
    name: firm('FIRMA_DENUMIRE'),
    legalName: firm('FIRMA_DENUMIRE'),
    vatID: firm('FIRMA_CUI'),
    address: { '@type': 'PostalAddress', streetAddress: firm('FIRMA_SEDIU', lang) },
  };
}

export interface LocalBusinessOptions {
  /** Engleza deschisă? Implicit comutatorul de build. Doar atunci `@id` e comun și limbile sunt ambele. */
  enEnabled?: boolean;
  /** Premiile CÂȘTIGATE (`awardsForJsonLd`), ca șiruri. Cheia `award` apare doar când lista nu e goală. */
  awards?: readonly string[];
}

/**
 * Hub-ul (un singur obiect pe pagină). `@id` apare doar când EN e deschis: două pagini descriu aceeași entitate.
 * `LocalBusiness` e subtip de `Organization`, deci `award` (proprietate a lui `Organization`) se pune pe acest nod; nu se
 * emite un al doilea nod Organization (operatorul juridic rămâne `parentOrganization`, fără premii).
 */
export function localBusiness(lang: Lang, { enEnabled = EN_ENABLED, awards = [] }: LocalBusinessOptions = {}): JsonLdNode {
  return {
    '@context': CONTEXT,
    '@type': 'LocalBusiness',
    ...(enEnabled ? { '@id': BUSINESS_ID } : {}),
    name: t(lang, 'meta.schemaName'),
    // Cele trei forme ale numelui, ca motoarele să le lege de aceeași entitate.
    alternateName: ['AI17 HUB', 'Avram Iancu 17'],
    description: t(lang, 'meta.schemaDescription'),
    slogan: t(lang, 'hero.tagline'),
    // Fișiere din public/ (verificate în teste).
    image: `${SITE_ORIGIN}/og-image.jpg`,
    logo: `${SITE_ORIGIN}/logo.jpg`,
    url: homeUrl(lang),
    // Limbile firmei, nu ale paginii: ambele când EN e deschis, doar româna când e închis.
    knowsLanguage: enEnabled ? ['ro', 'en'] : 'ro',
    knowsAbout:
      lang === 'en'
        ? ['Business incubation', 'Building information modeling (BIM)', 'LiDAR', 'Urban intelligence', 'Energy efficiency']
        : ['Incubare de afaceri', 'Building information modeling (BIM)', 'LIDAR', 'Urban Intelligence', 'Eficiență energetică'],
    telephone: CONTACT_TELEPHONE,
    email: CONTACT_EMAIL,
    address: {
      '@type': 'PostalAddress',
      streetAddress: t(lang, 'meta.schemaStreet'),
      addressLocality: t(lang, 'meta.schemaLocality'),
      addressCountry: 'RO',
    },
    ...(awards.length > 0 ? { award: [...awards] } : {}),
    parentOrganization: legalOperator(),
  };
}

export interface BreadcrumbItem {
  name: string;
  /** URL absolut. */
  url: string;
}

export function breadcrumbList(items: readonly BreadcrumbItem[]): JsonLdNode {
  if (items.length === 0) throw new Error('breadcrumbList: lista nu poate fi goală');
  return {
    '@context': CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => {
      if (item.name.trim() === '' || item.url.trim() === '') throw new Error(`breadcrumbList: elementul ${i + 1} are nume sau url gol`);
      return { '@type': 'ListItem', position: i + 1, name: item.name, item: item.url };
    }),
  };
}

/** Acasă → pagina curentă (`key` din harta de rute, fără `{slug}`), cu adrese absolute în limba paginii. */
export function pageBreadcrumbs(lang: Lang, key: RouteKey, pageName: string): JsonLdNode {
  return breadcrumbList([
    { name: t(lang, 'breadcrumb.home'), url: `${SITE_ORIGIN}${pathFor('home', lang)}` },
    { name: pageName, url: `${SITE_ORIGIN}${pathFor(key, lang)}` },
  ]);
}

export type OfferUnit = 'month' | 'day' | 'hour' | 'event';

/** Coduri UN/CEFACT ale unităților de preț; `event` (preț per eveniment) nu are cantitate de referință. */
const UNIT_CODES: Readonly<Record<Exclude<OfferUnit, 'event'>, string>> = { month: 'MON', day: 'DAY', hour: 'HUR' };

export interface OfferInput {
  name?: string;
  /** Prețul (sau minimul, dacă există `priceMax`) per unitate, fără TVA. */
  price: number;
  /** Maximul unui interval de preț; fără el rămâne `price`. */
  priceMax?: number;
  /** Unitatea la care se raportează prețul. Implicit `month`. */
  unit?: OfferUnit;
  /** Cod ISO 4217. Implicit EUR. */
  currency?: string;
  url?: string;
}

/** Ofertă per lună/zi/oră/eveniment; prețul e FĂRĂ TVA (`valueAddedTaxIncluded: false`). */
export function offer({ name, price, priceMax, unit = 'month', currency = 'EUR', url }: OfferInput): JsonLdNode {
  if (!Number.isFinite(price) || price < 0) throw new Error('offer: prețul trebuie să fie un număr >= 0');
  if (priceMax !== undefined && (!Number.isFinite(priceMax) || priceMax < price)) {
    throw new Error('offer: priceMax trebuie să fie un număr >= price');
  }
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('offer: moneda trebuie să fie cod ISO 4217 (ex. EUR)');
  if (unit !== 'event' && !Object.hasOwn(UNIT_CODES, unit)) throw new Error('offer: unit trebuie să fie month, day, hour sau event');
  const amount: JsonLdNode = priceMax === undefined ? { price } : { minPrice: price, maxPrice: priceMax };
  return {
    '@type': 'Offer',
    ...(name === undefined ? {} : { name }),
    ...(url === undefined ? {} : { url }),
    priceSpecification: {
      '@type': 'UnitPriceSpecification',
      ...amount,
      priceCurrency: currency,
      valueAddedTaxIncluded: false,
      ...(unit === 'event' ? {} : { referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: UNIT_CODES[unit], unitText: unit } }),
    },
  };
}

export interface ServiceInput {
  name: string;
  description: string;
  /** `@id` al serviciului (ex. `<url pagină>#service`). */
  id?: string;
  url?: string;
  offers?: readonly JsonLdNode[];
}

/** Serviciu oferit de hub (nodul LocalBusiness de pe aceeași pagină, referit prin `@id`). */
export function service({ name, description, id, url, offers }: ServiceInput): JsonLdNode {
  if (name.trim() === '') throw new Error('service: name nu poate fi gol');
  return {
    '@context': CONTEXT,
    '@type': 'Service',
    ...(id === undefined ? {} : { '@id': id }),
    name,
    description,
    ...(url === undefined ? {} : { url }),
    provider: { '@id': BUSINESS_ID },
    ...(offers === undefined || offers.length === 0 ? {} : { offers: [...offers] }),
  };
}

export interface EventLocation {
  name: string;
  /** Adresa poștală: text sau PostalAddress. */
  address: string | { streetAddress: string; addressLocality?: string; postalCode?: string; addressCountry?: string };
  /** URL-ul paginii locului (opțional); locul rămâne fizic. */
  url?: string;
}

export interface EventInput {
  name: string;
  /** ISO 8601 cu fus orar, ex. `2026-12-31T20:00:00+02:00` sau `...Z`. */
  startDate: string;
  endDate?: string;
  location: EventLocation;
  description?: string;
  url?: string;
  image?: string;
  offers?: readonly JsonLdNode[];
}

/** Ziua există în lună (an bisect inclus), ora 00-23 sau exact 24:00:00, minutele/secundele sub 60. */
function isCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?/.exec(value);
  if (m === null) return false;
  const [year, month, day, hour, minute] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const second = m[6] === undefined ? 0 : Number(m[6]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth) return false;
  if (minute > 59 || second > 59) return false;
  if (hour === 24) return minute === 0 && second === 0 && (m[7] === undefined || Number(m[7]) === 0);
  return hour <= 23;
}

function checkDate(field: string, value: unknown): string {
  if (typeof value !== 'string' || !ISO_WITH_TZ.test(value) || !isCalendarDate(value) || Number.isNaN(Date.parse(value))) {
    throw new Error(`event: ${field} trebuie să fie ISO 8601 cu fus orar (ex. 2026-12-31T20:00:00+02:00), primit: ${String(value)}`);
  }
  return value;
}

/** Eveniment FIZIC. Aruncă o eroare clară la name gol, dată fără fus orar, location lipsă sau încercare de online/mixt. */
export function event(input: EventInput): JsonLdNode {
  // Intrarea poate veni din conținut netipat: verificările sunt la runtime.
  const raw: Readonly<Record<string, unknown>> = { ...input };
  if (typeof raw.name !== 'string' || raw.name.trim() === '') throw new Error('event: name nu poate fi gol');
  const startDate = checkDate('startDate', raw.startDate);
  const endDate = raw.endDate === undefined ? undefined : checkDate('endDate', raw.endDate);
  if (endDate !== undefined && Date.parse(endDate) < Date.parse(startDate)) throw new Error('event: endDate e înainte de startDate');
  if (raw.eventAttendanceMode !== undefined) throw new Error('event: sunt acceptate doar evenimentele fizice (fără eventAttendanceMode)');
  const loc = raw.location;
  if (typeof loc !== 'object' || loc === null) throw new Error('event: location lipsește');
  const place: Readonly<Record<string, unknown>> = { ...loc };
  // Orice `@type` explicit e respins (VirtualLocation etc.); un `url` simplu pe un loc fizic e legitim și se păstrează.
  if (place['@type'] !== undefined) {
    throw new Error('event: location trebuie să fie un loc fizic (name + address); online/VirtualLocation nu e acceptat');
  }
  if (typeof place.name !== 'string' || place.name.trim() === '') throw new Error('event: location.name lipsește');
  const address = place.address;
  let postal: JsonLdNode;
  if (typeof address === 'string' && address.trim() !== '') {
    postal = { '@type': 'PostalAddress', streetAddress: address };
  } else if (typeof address === 'object' && address !== null && typeof (address as { streetAddress?: unknown }).streetAddress === 'string') {
    // Câmpuri copiate explicit: un `@type` străin sau alte chei din intrare nu ajung în ieșire.
    const a = address as Readonly<Record<string, unknown>>;
    postal = { '@type': 'PostalAddress', streetAddress: a.streetAddress as string };
    for (const field of ['addressLocality', 'postalCode', 'addressCountry'] as const) {
      const v = a[field];
      if (typeof v === 'string' && v !== '') postal[field] = v;
    }
  } else {
    throw new Error('event: location.address lipsește');
  }
  return {
    '@context': CONTEXT,
    '@type': 'Event',
    name: raw.name,
    startDate,
    ...(endDate === undefined ? {} : { endDate }),
    eventAttendanceMode: OFFLINE_MODE,
    location: { '@type': 'Place', name: place.name, ...(typeof place.url === 'string' && place.url !== '' ? { url: place.url } : {}), address: postal },
    ...(input.description === undefined ? {} : { description: input.description }),
    ...(input.url === undefined ? {} : { url: input.url }),
    ...(input.image === undefined ? {} : { image: input.image }),
    ...(input.offers === undefined || input.offers.length === 0 ? {} : { offers: [...input.offers] }),
  };
}

/** Site-ul, în limba paginii; editorul e operatorul juridic. */
export function webSite(lang: Lang): JsonLdNode {
  return {
    '@context': CONTEXT,
    '@type': 'WebSite',
    '@id': lang === 'en' ? `${WEBSITE_ID}-en` : WEBSITE_ID,
    url: homeUrl(lang),
    name: t(lang, 'meta.siteName'),
    inLanguage: lang,
    publisher: { '@id': ORGANIZATION_ID },
  };
}

/** Editorul/autorul articolelor: operatorul juridic, cu `@id` stabil (același ca în `organization`). */
function publisherNode(): JsonLdNode {
  return { '@type': 'Organization', '@id': ORGANIZATION_ID, name: firm('FIRMA_DENUMIRE') };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function checkDay(fn: string, value: unknown): string {
  if (typeof value !== 'string' || !DAY.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
    throw new Error(`${fn}: datePublished trebuie să fie o zi reală AAAA-LL-ZZ, primit: ${String(value)}`);
  }
  return value;
}

function checkText(fn: string, field: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${fn}: ${field} nu poate fi gol`);
  return value;
}

export interface BlogPostingInput {
  lang: Lang;
  headline: string;
  description: string;
  /** Ziua publicării, `AAAA-LL-ZZ` (fără oră); `dateModified` e aceeași zi. */
  datePublished: string;
  /** URL absolut al articolului. */
  url: string;
  /** Subiectul articolului (ex. un premiu): `name` și, opțional, `url` oficial. */
  about?: { name: string; url?: string };
  /** URL-uri absolute ale pozelor; cheia `image` apare doar când lista nu e goală. */
  images?: readonly string[];
}

/** Articol de jurnal (`BlogPosting`), cu `@context` propriu (script separat). */
export function blogPosting({ lang, headline, description, datePublished, url, about, images = [] }: BlogPostingInput): JsonLdNode {
  const day = checkDay('blogPosting', datePublished);
  return {
    '@context': CONTEXT,
    '@type': 'BlogPosting',
    headline: checkText('blogPosting', 'headline', headline),
    description: checkText('blogPosting', 'description', description),
    datePublished: day,
    dateModified: day,
    inLanguage: lang,
    url: checkText('blogPosting', 'url', url),
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    author: publisherNode(),
    publisher: publisherNode(),
    ...(about === undefined ? {} : { about: { '@type': 'Thing', name: about.name, ...(about.url === undefined ? {} : { url: about.url }) } }),
    ...(images.length > 0 ? { image: [...images] } : {}),
  };
}

export interface BlogPostRef {
  headline: string;
  datePublished: string;
  url: string;
}

export interface BlogInput {
  lang: Lang;
  name: string;
  description: string;
  /** URL absolut al listei. */
  url: string;
  posts: readonly BlogPostRef[];
}

/** Lista jurnalului (`Blog`), cu articolele în `blogPost`. */
export function blog({ lang, name, description, url, posts }: BlogInput): JsonLdNode {
  return {
    '@context': CONTEXT,
    '@type': 'Blog',
    name: checkText('blog', 'name', name),
    description: checkText('blog', 'description', description),
    url: checkText('blog', 'url', url),
    inLanguage: lang,
    publisher: publisherNode(),
    blogPost: posts.map((p) => ({
      '@type': 'BlogPosting',
      headline: checkText('blog', 'headline', p.headline),
      datePublished: checkDay('blog', p.datePublished),
      url: checkText('blog', 'url', p.url),
    })),
  };
}

/** Acasă → Jurnal → articol, cu adrese absolute în limba paginii. */
export function articleBreadcrumbs(lang: Lang, listName: string, articleName: string, articleSlug: string): JsonLdNode {
  return breadcrumbList([
    { name: t(lang, 'breadcrumb.home'), url: `${SITE_ORIGIN}${pathFor('home', lang)}` },
    { name: listName, url: `${SITE_ORIGIN}${pathFor('journal', lang)}` },
    { name: articleName, url: `${SITE_ORIGIN}${pathFor('article', lang, { slug: articleSlug })}` },
  ]);
}
