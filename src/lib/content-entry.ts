// Informațiile unei intrări de conținut pentru `validateContent`, calculate dintr-un frontmatter deja parsat. Modul pur, comun pentru
// `getContent` (build Astro), `scripts/check-content.mjs` și `tests/content-files.test.mjs`: o singură definiție a paritații RO/EN.
import { keyFromFilePath, langFromFilePath, PAGE_COLLECTIONS, type ContentEntryInfo } from './content-validate.ts';
import { pageGaps, pageParity } from './page-schemas.ts';

/** Data ca `AAAA-LL-ZZ` (YAML nequotat produce `Date`), restul ca text. */
export const asText = (value: unknown): string => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? ''));

/** Câmpurile `archive` care trebuie să coincidă în RO și EN: tipul, data și fișierele foto (în ordine). */
function archiveParity(data: Record<string, unknown>, fileKey: (value: unknown) => string): Record<string, string> {
  const photos = Array.isArray(data.photos) ? data.photos.map((p: { image?: unknown } | null) => fileKey(p?.image)) : [];
  return { kind: asText(data.kind), date: asText(data.date), photos: photos.join(' | '), article: typeof data.article === 'string' ? data.article : '' };
}

/** Câmpurile `journal` care trebuie să coincidă în RO și EN: poza principală și galeria (căile, în ordine); textele alt/credit diferă. */
function journalParity(data: Record<string, unknown>, fileKey: (value: unknown) => string): Record<string, string> {
  const gallery = Array.isArray(data.gallery) ? data.gallery.map((g: { image?: unknown } | null) => fileKey(g?.image)) : [];
  return { image: data.image === undefined ? '' : fileKey(data.image), gallery: gallery.join(' | ') };
}

/**
 * Intrarea pentru `validateContent`. `filePath` = calea sau numele fișierului (`<cheie>.<limbă>.md`); `data` = frontmatter-ul parsat;
 * `fileKey` transformă o imagine încărcată (obiect Astro sau cale) într-un text comparabil între limbi. Aruncă la nume de fișier invalid.
 */
export function entryInfo(collection: string, filePath: string, data: Record<string, unknown>, fileKey: (value: unknown) => string = (v) => String(v ?? '')): ContentEntryInfo {
  const base = { collection, key: keyFromFilePath(filePath), lang: langFromFilePath(filePath) };
  if (Object.hasOwn(PAGE_COLLECTIONS, collection)) return { ...base, parity: pageParity(data, fileKey), gaps: pageGaps(data) };
  const article = collection === 'archive' && typeof data.article === 'string' && data.article !== '' ? data.article : undefined;
  return {
    ...base,
    slug: asText(data.slug),
    ...(collection === 'archive' ? { parity: archiveParity(data, fileKey) } : {}),
    ...(article ? { article } : {}),
    ...(collection === 'journal' ? { parity: journalParity(data, fileKey) } : {}),
  };
}
