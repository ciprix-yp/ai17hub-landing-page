// Acces la colecții cu validarea încrucișată (chei în ambele limbi, slug-uri unice, slug-uri din harta de rute,
// câmpuri identice RO/EN la `archive`). Paginile de conținut trebuie să folosească `getContent`, nu `getCollection` direct.
import { getCollection } from 'astro:content';
import { assertValidContent, keyFromFilePath, langFromFilePath, type ContentLang } from './content-validate.ts';
import { COLLECTIONS, type CollectionName } from './content-schemas.ts';
import { sortJournal } from './journal.ts';

/**
 * Cheia unei imagini pentru paritatea RO/EN. `image.src` ar înregistra imaginea ca referită și ar emite în `dist/` fișierul
 * original (ex. un JPG de ~170 KB nefolosit, lângă variantele WebP); de aceea citim sursa brută, netrackuită, pe care Astro o
 * expune sub `Symbol.for('astro:image-asset:raw-src')` (vezi `getUntrackedImage` în astro/dist/assets/utils/image-asset.js).
 * Fără simbol (alt tip de valoare), cădem pe `src`.
 */
const RAW_SRC = Symbol.for('astro:image-asset:raw-src');
function imageKey(image: unknown): string {
  if (typeof image !== 'object' || image === null) return String(image ?? '');
  const raw = (image as Record<symbol, unknown>)[RAW_SRC];
  return String(raw ?? (image as { src?: unknown }).src ?? '');
}

/** Câmpurile `archive` care trebuie să coincidă în RO și EN: tipul, data și fișierele foto (în ordine). */
function archiveParity(data: unknown): Record<string, string> | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { kind, date, photos, article } = data as { kind?: unknown; date?: unknown; photos?: unknown; article?: unknown };
  const files = Array.isArray(photos) ? photos.map((p: { image?: unknown }) => imageKey(p.image)) : [];
  return { kind: String(kind), date: String(date), photos: files.join(' | '), article: typeof article === 'string' ? article : '' };
}

/** Intrările unei colecții într-o limbă, cu `key` derivat din fișier; aruncă dacă conținutul nu e coerent. */
export async function getContent<C extends CollectionName>(name: C, lang: ContentLang) {
  const infos = [];
  const mine = [];
  for (const c of COLLECTIONS) {
    for (const entry of await getCollection(c)) {
      const filePath = entry.filePath;
      if (filePath === undefined) throw new Error(`Intrarea „${entry.id}” din colecția „${c}” nu are filePath (loader fără fișiere?)`);
      const parity = c === 'archive' ? archiveParity(entry.data) : undefined;
      const article = c === 'archive' ? (entry.data as { article?: string }).article : undefined;
      const info = { collection: c, key: keyFromFilePath(filePath), lang: langFromFilePath(filePath), slug: entry.data.slug, ...(parity ? { parity } : {}), ...(article ? { article } : {}) };
      infos.push(info);
      if (c === name && info.lang === lang) mine.push({ key: info.key, lang, entry });
    }
  }
  assertValidContent(infos);
  return mine as { key: string; lang: ContentLang; entry: Awaited<ReturnType<typeof getCollection<C>>>[number] }[];
}

/** Arhiva „Evenimente” într-o limbă: datele fiecărei intrări plus `key` (cheia fișierului, pentru tie-break la sortare). */
export async function getArchive(lang: ContentLang) {
  return (await getContent('archive', lang)).map(({ key, entry }) => ({ ...entry.data, key }));
}

/** Articolele Jurnalului într-o limbă, cele mai noi primele; `entry` rămâne pentru `render()` (corpul markdown). */
export async function getJournal(lang: ContentLang) {
  return sortJournal((await getContent('journal', lang)).map(({ key, entry }) => ({ ...entry.data, key, entry })));
}

export type ArchiveItem = Awaited<ReturnType<typeof getArchive>>[number];
