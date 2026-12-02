// Schemele zod ale colecțiilor de conținut (ADR 0001). Modul pur: fără `astro:content`, ca să se poată testa cu node --test.
//
// `key` NU stă în frontmatter: se derivă din numele fișierului (`<key>.ro.md` / `<key>.en.md`), vezi `content-validate.ts`.
// `slug` (tradus) stă în frontmatter, pentru că așa îl scrie Decap (ADR 0002).
// Imaginile vin prin `image()` (furnizat de `astro:content`); testele pasează un înlocuitor.
import { z } from 'astro/zod';

/** kebab-case, litere mici ASCII, fără diacritice. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slug = z.string().regex(SLUG_PATTERN, 'slug în kebab-case, litere mici, fără diacritice');

export const PACKAGE_UNITS = ['month', 'day', 'hour', 'event'] as const;
export const SERVICE_TYPES = ['bim', 'lidar', 'urban', 'energy'] as const;

/** `image` = funcția `image()` din contextul schemei Astro (sau un înlocuitor în teste). */
export function makeSchemas<I extends z.ZodType>(image: () => I) {
  const base = {
    slug,
    title: z.string().min(1),
    /** Descrierea SEO (meta description). */
    description: z.string().min(1).max(300),
  };

  return {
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
    journal: z.object({
      ...base,
      /** Data ISO (AAAA-LL-ZZ). */
      date: z.coerce.date(),
      category: z.string().min(1),
      image: image().optional(),
    }),
    incubatees: z.object({
      ...base,
      name: z.string().min(1),
      field: z.string().min(1),
      image: image().optional(),
    }),
  };
}

export const COLLECTIONS = ['pages', 'spaces', 'services', 'packages', 'partners', 'journal', 'incubatees'] as const;
export type CollectionName = (typeof COLLECTIONS)[number];
