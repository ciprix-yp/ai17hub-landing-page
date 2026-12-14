// Schemele zod ale paginilor Incubare și Spații (colecțiile `incubation-page` și `spaces-page`). Modul pur: fără `astro:content`.
//
// Principii (decizie de arhitectură):
// - Textul paginii stă în frontmatter STRUCTURAT, fără corp markdown: nu există suprafață HTML, câmpurile se afișează ca text escapat.
// - Linkurile sunt câmpuri structurate (cheie de rută din `routes.ts` + ancoră + parametru dintr-o listă închisă), nu URL liber.
// - Imaginile sunt `media`: o randare din `src/assets/renders/` SAU o încărcare, cu tipul ei (randare/foto) și alt obligatoriu;
//   legenda („Randare” / „Foto, luna AAAA”) o generează codul din `kind`/`taken`, deci eticheta nu poate lipsi.
// - Prețurile sunt numere (aceeași cifră în tabel și în JSON-LD); un preț absent înseamnă „se afișează placeholder și nu se emite Offer”.
// - Placeholder-ul `[de completat]` / `[to be completed]` e permis în text; `content-validate.ts` îl respinge când ruta e `live`.
import { z } from 'astro/zod';
import { isGenericAlt } from './archive.ts';
import { PLACEHOLDERS } from './placeholders.js';
import { RENDER_IDS } from './render-ids.js';
import type { RouteKey } from '../i18n/routes.ts';

/** Cheile de rută către care se poate face link din conținut (toate statice; adresa vine din harta de rute). */
export const LINKABLE_ROUTES = ['home', 'incubation', 'spaces', 'venue', 'lab', 'partners', 'events', 'contact'] as const satisfies readonly RouteKey[];
/** Ancorele permise (valori de cod, identice în RO și EN). */
export const LINK_HASHES = ['aplica', 'parter', 'supanta', 'mansarda'] as const;
/** Parametrii de adresă permiși. */
export const LINK_QUERIES = ['subiect=vizita'] as const;
/** Pachetele de incubare, în ordinea afișării. */
export const PACKAGE_IDS = ['open-space', 'small', 'medium', 'large'] as const;
/** Nivelurile clădirii, în ordinea afișării. */
export const LEVEL_IDS = ['parter', 'supanta', 'mansarda'] as const;
/** Nivelurile la care se lucrează (secțiunea „Unde vei lucra”). */
export const WORKPLACE_LEVELS = ['mansarda', 'supanta'] as const;
export const MEDIA_KINDS = ['render', 'photo'] as const;

/** Prefixul căii unei imagini încărcate, așa cum o scrie editorul în frontmatter (`public_folder` din cms/admin/config.yml). */
export const UPLOAD_PREFIX = '../../assets/uploads/';

/**
 * Problema căii brute a unei imagini încărcate sau `undefined` dacă e validă: trebuie să înceapă cu `UPLOAD_PREFIX` și
 * să nu mai conțină segmente `..`, `.` sau goale după el (altfel ar putea ieși din folderul de încărcări).
 */
export function uploadPathProblem(value: string): string | undefined {
  if (!value.startsWith(UPLOAD_PREFIX)) return `imaginea încărcată trebuie să fie în ${UPLOAD_PREFIX} (cale primită în afara folderului)`;
  const rest = value.slice(UPLOAD_PREFIX.length);
  if (rest === '' || rest.includes('\\') || rest.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return `calea imaginii încărcate nu poate conține „..”, „.”, „\\” sau segmente goale după ${UPLOAD_PREFIX}`;
  }
  return undefined;
}

/** Început de etichetă HTML, de comentariu, de declarație sau de instrucțiune (`<a`, `</a`, `<!--`, `<?`). */
const RAW_HTML = /<[A-Za-z/!?]/;
const taken = /^\d{4}-(?:0[1-9]|1[0-2])$/;

/** Text simplu: tăiat la capete, cu limite de lungime, fără HTML și fără marcaje interne (`[[`, `{{`). Placeholder-ul e permis. */
const text = (max: number, min = 1) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !RAW_HTML.test(s), { message: 'fără HTML: nu scrie „<” urmat de o literă sau de „/”, „!”, „?”' })
    .refine((s) => !s.includes('[[') && !s.includes('{{'), { message: 'fără marcaje interne („[[” sau „{{”)' });

const link = z.strictObject({
  label: text(60),
  route: z.enum(LINKABLE_ROUTES),
  hash: z.enum(LINK_HASHES).optional(),
  query: z.enum(LINK_QUERIES).optional(),
});

const stat = z.strictObject({ value: text(24), label: text(80) });

/** Listă cu lungime între `min` și `max`. */
const list = <T extends z.ZodType>(item: T, min: number, max: number) => z.array(item).min(min).max(max);

/** Lista are exact id-urile date, în ordine, fiecare o dată. */
const hasIds = (ids: readonly string[]) => (items: readonly { id: string }[]) => items.length === ids.length && items.every((item, i) => item.id === ids[i]);

/** `image` = funcția `image()` din contextul schemei Astro (sau un înlocuitor în teste). */
export function makePageSchemas<I extends z.ZodType>(image: () => I) {
  const media = z
    .strictObject({
      asset: z.enum(RENDER_IDS as unknown as readonly [string, ...string[]]).optional(),
      // Valoarea brută din frontmatter (șirul) se verifică ÎNAINTE de `image()`, care o transformă în metadate de imagine.
      upload: z
        .preprocess((value, ctx) => {
          const problem = typeof value === 'string' ? uploadPathProblem(value) : undefined;
          if (problem !== undefined) ctx.issues.push({ code: 'custom', message: problem, input: value });
          return value;
        }, image())
        .optional(),
      kind: z.enum(MEDIA_KINDS),
      taken: z.string().regex(taken, 'luna fotografiei în formatul AAAA-LL (ex. 2026-05)').optional(),
      alt: text(200, 10).refine((s) => !isGenericAlt(s), { message: 'alt generic (descrie ce se vede în imagine)' }),
    })
    .refine((m) => (m.asset === undefined) !== (m.upload === undefined), { message: 'exact unul dintre „asset” (randare din repo) și „upload” (imagine încărcată)', path: ['asset'] })
    .refine((m) => m.kind !== 'photo' || m.taken !== undefined, { message: 'fotografia cere luna în care a fost făcută („taken”, AAAA-LL)', path: ['taken'] })
    .refine((m) => m.kind !== 'render' || m.taken === undefined, { message: 'randarea nu are dată („taken”): șterge câmpul', path: ['taken'] });

  const seo = {
    /** Titlul paginii (meta title). */
    title: text(70, 30),
    /** Descrierea paginii (meta description). */
    description: text(160, 70),
  };

  const faq = z.strictObject({
    title: text(80),
    items: list(z.strictObject({ q: text(160), a: text(900), link: link.optional() }), 3, 10),
  });
  const crossroads = (min: number, max: number) => list(z.strictObject({ title: text(60), text: text(200), link }), min, max);

  const incubationPage = z.strictObject({
    ...seo,
    hero: z.strictObject({ eyebrow: text(40), h1: text(120), text: text(300), cta: link, ctaSecondary: link, image: media }),
    facts: list(stat, 3, 4),
    packages: z.strictObject({
      eyebrow: text(40),
      title: text(100),
      /** Legenda tabelului (accesibilitate). */
      caption: text(200),
      /** Nota de sub tabel. */
      note: text(300),
      cta: link,
      items: list(
        z
          .strictObject({
            id: z.enum(PACKAGE_IDS),
            name: text(60),
            audience: text(60),
            location: text(60),
            /** EUR pe lună, fără TVA. Absent = se afișează placeholder și nu se emite Offer. */
            price: z.number().int().min(1).optional(),
            /** Limita de sus, la pachetele cu interval de preț. */
            priceMax: z.number().int().min(1).optional(),
          })
          .refine((p) => p.priceMax === undefined || (p.price !== undefined && p.priceMax >= p.price), {
            message: 'priceMax cere price și trebuie să fie ≥ price',
            path: ['priceMax'],
          }),
        4,
        4,
      ).refine(hasIds(PACKAGE_IDS), { message: `pachetele trebuie să fie, în ordine: ${PACKAGE_IDS.join(', ')}` }),
    }),
    included: z.strictObject({ title: text(80), items: list(text(120), 1, 10) }),
    extras: z.strictObject({
      eyebrow: text(40),
      title: text(100),
      text: text(400),
      items: list(z.strictObject({ title: text(60), text: text(400) }), 0, 6),
    }),
    workplaces: z.strictObject({
      title: text(80),
      items: list(z.strictObject({ level: z.enum(WORKPLACE_LEVELS), text: text(300), image: media }), 1, 3).refine(
        (items) => new Set(items.map((i) => i.level)).size === items.length,
        { message: 'fiecare nivel apare cel mult o dată' },
      ),
      link,
    }),
    steps: z.strictObject({
      eyebrow: text(40),
      title: text(100),
      items: list(z.strictObject({ title: text(60), text: text(300) }), 4, 4),
      note: text(200),
    }),
    apply: z.strictObject({
      eyebrow: text(40),
      title: text(100),
      intro: text(300),
      fallbackTitle: text(100),
      fallbackText: text(300),
      /** Linkul către formularul existent (până la formularul propriu al paginii). */
      cta: link,
    }),
    faq,
    crossroads: crossroads(2, 3),
  });

  const spacesPage = z.strictObject({
    ...seo,
    hero: z.strictObject({ eyebrow: text(60), h1: text(120), text: text(300), cta: link, ctaSecondary: list(link, 0, 2), image: media }),
    building: z.strictObject({ eyebrow: text(40), title: text(120), text: text(700), facts: list(stat, 0, 4) }),
    levels: list(
      z.strictObject({
        id: z.enum(LEVEL_IDS),
        eyebrow: text(60),
        title: text(100),
        text: text(300),
        features: list(text(120), 1, 8),
        audience: list(z.strictObject({ text: text(160), link }), 0, 3),
        gallery: list(media, 1, 5),
      }),
      3,
      3,
    ).refine(hasIds(LEVEL_IDS), { message: `nivelurile trebuie să fie, în ordine: ${LEVEL_IDS.join(', ')}` }),
    facilities: z.strictObject({
      title: text(80),
      rows: list(z.strictObject({ label: text(60), text: text(300), link: link.optional() }), 1, 10),
    }),
    faq,
    visit: z.strictObject({ title: text(80), text: text(300), cta: link }),
    crossroads: crossroads(2, 3),
  });

  return { incubationPage, spacesPage };
}

// --- Paritate RO/EN și goluri -------------------------------------------------------------------------------------------

/** Câmpurile care trebuie să fie identice în RO și EN (structura, nu textul). */
export const PARITY_KEYS: ReadonlySet<string> = new Set(['id', 'level', 'price', 'priceMax', 'asset', 'upload', 'kind', 'taken', 'route', 'hash', 'query']);

/**
 * Câmpurile structurale ale unei pagini, ca `cale -> valoare`: id-uri, prețuri, imagini (`asset`/`upload`/`kind`/`taken`),
 * ținte de link, plus numărul de elemente al fiecărei liste. `fileKey` transformă o imagine încărcată într-un text comparabil.
 */
export function pageParity(data: unknown, fileKey: (value: unknown) => string = String): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      out[`${path}.length`] = String(value.length);
      value.forEach((item, i) => walk(item, `${path}.${i}`));
    } else if (typeof value === 'object' && value !== null) {
      for (const [name, child] of Object.entries(value)) {
        const here = path === '' ? name : `${path}.${name}`;
        if (PARITY_KEYS.has(name) && (typeof child !== 'object' || child === null)) out[here] = String(child);
        else if (name === 'upload') out[here] = fileKey(child);
        else walk(child, here);
      }
    }
  };
  walk(data, '');
  return out;
}

/**
 * Golurile unei pagini: câmpuri text cu placeholder (`[de completat]` / `[to be completed]`) și pachete fără preț.
 * Lista goală = pagina e completă (nu are voie să fie `live` altfel, vezi `validateContent`).
 */
export function pageGaps(data: unknown): string[] {
  const gaps: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (typeof value === 'string') {
      const lower = value.toLowerCase();
      for (const marker of PLACEHOLDERS) if (lower.includes(marker)) gaps.push(`${path}: placeholder „${marker}”`);
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${path}.${i}`));
    } else if (typeof value === 'object' && value !== null) {
      for (const [name, child] of Object.entries(value)) walk(child, path === '' ? name : `${path}.${name}`);
    }
  };
  walk(data, '');
  const items = (data as { packages?: { items?: unknown } } | null)?.packages?.items;
  if (Array.isArray(items)) {
    items.forEach((item: unknown, i) => {
      if (typeof item === 'object' && item !== null && (item as { price?: unknown }).price === undefined) gaps.push(`packages.items.${i}.price: preț lipsă`);
    });
  }
  return gaps;
}
