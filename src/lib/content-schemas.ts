// Schemele zod ale colecțiilor de conținut (ADR 0001). Modul pur: fără `astro:content`, ca să se poată testa cu node --test.
//
// `key` NU stă în frontmatter: se derivă din numele fișierului (`<key>.ro.md` / `<key>.en.md`), vezi `content-validate.ts`.
// `slug` (tradus) stă în frontmatter, pentru că așa îl scrie Decap (ADR 0002); excepție: colecțiile de pagini
// (`incubation-page`, `spaces-page`), unde adresa vine din harta de rute (vezi `page-schemas.ts`).
// Imaginile vin prin `image()` (furnizat de `astro:content`); testele pasează un înlocuitor.
import { z } from 'astro/zod';
import { ARCHIVE_KINDS, isGenericAlt, isIsoDate, isPlaceholderText } from './archive.ts';
import { makePageSchemas } from './page-schemas.ts';

/** kebab-case, litere mici ASCII, fără diacritice. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slug = z.string().regex(SLUG_PATTERN, 'slug în kebab-case, litere mici, fără diacritice');

export const PACKAGE_UNITS = ['month', 'day', 'hour', 'event'] as const;
export const SERVICE_TYPES = ['bim', 'lidar', 'urban', 'energy'] as const;

/** Text care nu poate fi gol sau placeholder (TBD, TODO, „în curând”, lorem, „...”); garda de la build pentru arhivă. */
const realText = (max: number, min = 1) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !isPlaceholderText(s), { message: 'text gol sau placeholder (TBD, TODO, „în curând”, lorem, „...”)' });

/** Data ISO `AAAA-LL-ZZ`, fără fus orar. YAML nequotat produce `Date`: îl readucem la șir (în UTC). */
const isoDate = z.preprocess(
  (v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString().slice(0, 10) : v),
  z.string().refine(isIsoDate, { message: 'dată invalidă (se cere AAAA-LL-ZZ, o zi reală)' }),
);

export const ARCHIVE_MAX_PHOTOS = 5;
/** Galeria foto a unui articol din Jurnal: cel mult 12 poze. */
export const JOURNAL_MAX_GALLERY = 12;

/** Textul alternativ al unei poze: real (min. 10 caractere), fără placeholder și fără formule generice. */
const altText = realText(200, 10).refine((s) => !isGenericAlt(s), { message: 'alt generic (descrie ce se vede în poză)' });

/** `image` = funcția `image()` din contextul schemei Astro (sau un înlocuitor în teste). */
export function makeSchemas<I extends z.ZodType>(image: () => I) {
  const base = {
    slug,
    title: z.string().min(1),
    /** Descrierea SEO (meta description). */
    description: z.string().min(1).max(300),
  };

  const { incubationPage, spacesPage } = makePageSchemas(image);

  return {
    // Paginile Incubare și Spații: frontmatter structurat, fără `slug` (adresa vine din `routes.ts`) și fără corp (vezi `page-schemas.ts`).
    'incubation-page': incubationPage,
    'spaces-page': spacesPage,
    pages: z.object({
      ...base,
      /** Imaginea Open Graph, opțională. */
      image: image().optional(),
      noindex: z.boolean().default(false),
    }),
    spaces: z.object({
      ...base,
      /** Etajul: 0 = parter, 1 = primul etaj etc. */
      level: z.number().int().min(0),
      capacity: z.number().int().positive().optional(),
      image: image().optional(),
    }),
    services: z.object({
      ...base,
      serviceType: z.enum(SERVICE_TYPES),
      image: image().optional(),
    }),
    // Prețurile sunt în EUR, fără TVA.
    packages: z
      .object({
        ...base,
        price: z.number().nonnegative(),
        /** Limita de sus, la pachetele cu interval de preț. */
        priceMax: z.number().nonnegative().optional(),
        unit: z.enum(PACKAGE_UNITS),
      })
      .refine((p) => p.priceMax === undefined || p.priceMax >= p.price, {
        message: 'priceMax trebuie să fie ≥ price',
        path: ['priceMax'],
      }),
    partners: z.object({
      ...base,
      name: z.string().min(1),
      category: z.string().min(1),
      logo: image().optional(),
      url: z.url({ protocol: /^https$/ }).optional(),
    }),
    journal: z
      .object({
        ...base,
        /** Data ISO (AAAA-LL-ZZ). */
        date: z.coerce.date(),
        category: z.string().min(1),
        /** Poza principală (hero, raport 3:2); cu ea vine obligatoriu `imageAlt`. */
        image: image().optional(),
        imageAlt: altText.optional(),
        /** Legenda (figcaption) a pozei principale. */
        imageCaption: realText(200).optional(),
        /** Galeria foto de sub articol, 0–12 poze; aceleași imagini și aceeași ordine în RO și EN (garda din check-content). */
        gallery: z.array(z.object({ image: image(), alt: altText })).max(JOURNAL_MAX_GALLERY).default([]),
        /** Creditul foto, afișat sub galerie (text real, fără placeholder). */
        credit: realText(120).optional(),
      })
      .refine((p) => p.image === undefined || p.imageAlt !== undefined, {
        message: 'imageAlt e obligatoriu când există image',
        path: ['imageAlt'],
      }),
    incubatees: z.object({
      ...base,
      name: z.string().min(1),
      field: z.string().min(1),
      image: image().optional(),
    }),
    // Arhiva „Evenimente”: evenimente, premii, nominalizări. `award` = premiu câștigat, `nomination` = doar nominalizare
    // (fără câmp `won`). Orice text gol sau placeholder pică build-ul; nu se completează nimic din ce sursa nu are.
    archive: z.object({
      slug,
      title: realText(160),
      description: realText(300),
      kind: z.enum(ARCHIVE_KINDS),
      date: isoDate,
      /** Interzis: premiul câștigat e `kind: award`, nominalizarea e `kind: nomination`. */
      won: z.never({ error: 'câmpul „won” nu există: folosește kind: award (câștigat) sau kind: nomination' }).optional(),
      place: realText(120),
      /** 2–3 rânduri. */
      summary: realText(400, 40),
      /** Opțional: se omite dacă sursa nu-l are. */
      organizer: realText(120).optional(),
      url: z.url({ protocol: /^https$/ }).optional(),
      /** Opțional: slug-ul unui articol din Jurnal; existența lui se verifică la build (`validateContent`). */
      article: slug.optional(),
      photos: z
        .array(z.object({ image: image(), alt: altText }))
        .max(ARCHIVE_MAX_PHOTOS)
        .default([]),
    }),
  };
}

export const COLLECTIONS = ['pages', 'spaces', 'services', 'packages', 'partners', 'journal', 'incubatees', 'archive', 'incubation-page', 'spaces-page'] as const;
export type CollectionName = (typeof COLLECTIONS)[number];
