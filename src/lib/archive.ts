// Arhiva „Evenimente” (evenimente, premii, nominalizări): funcții pure, fără `astro:*`, testabile cu node --test.
//
// Modelare: `kind` = `event` | `award` | `nomination`. Un `award` e prin definiție un premiu câștigat;
// o nominalizare fără premiu e `nomination`. Nu există câmp `won`.
// Datele sunt șiruri ISO `AAAA-LL-ZZ`, fără oră și fus orar; formatarea se face în UTC, ca ziua să nu se mute pe servere UTC.

export const ARCHIVE_KINDS = ['event', 'award', 'nomination'] as const;
export type ArchiveKind = (typeof ARCHIVE_KINDS)[number];
export type ArchiveLang = 'ro' | 'en';

export interface ArchiveEntryLike {
  readonly kind: ArchiveKind;
  /** Data ISO `AAAA-LL-ZZ`. */
  readonly date: string;
  readonly title: string;
  readonly organizer?: string | undefined;
  /** Cheia fișierului (tie-break la aceeași dată). */
  readonly key?: string | undefined;
}

// --- Garda de conținut gol sau placeholder -------------------------------------------------------

const ONLY_FILLER = /^[\s\-–—_.…·*?!]*$/u;
const PLACEHOLDER_WORDS = [
  /\btbd\b/iu,
  /\btodo\b/iu,
  /\blorem\b/iu,
  /\bipsum\b/iu,
  /placeholder/iu,
  /coming\s+soon/iu,
  /(?<!\p{L})[îi]n\s+cur[âa]nd/iu,
  /de\s+completat/iu,
];

/** Adevărat la text gol, doar din spații/„-”/„...” sau care conține un marcaj de tip placeholder (TBD, TODO, „în curând” etc.). */
export function isPlaceholderText(value: string): boolean {
  const s = value.trim();
  return ONLY_FILLER.test(s) || PLACEHOLDER_WORDS.some((re) => re.test(s));
}

const GENERIC_ALT = /^(?:imagine|imaginea|foto|fotografie|fotografia|poză|poza|image|photo|picture|pic|screenshot)(?:\s*\d+)?$/iu;
const FILE_NAME_ALT = /\.(?:jpe?g|png|webp|avif|gif|heic)$/iu;

/** Adevărat la un alt generic: „imagine”, „foto 1”, nume de fișier. (Lungimea minimă se verifică separat, în schemă.) */
export function isGenericAlt(value: string): boolean {
  const s = value.trim();
  return GENERIC_ALT.test(s) || FILE_NAME_ALT.test(s);
}

// --- Date ----------------------------------------------------------------------------------------

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Adevărat doar la o dată calendaristică reală în formatul `AAAA-LL-ZZ` (2026-02-30 nu trece). */
export function isIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const LOCALES: Record<ArchiveLang, string> = { ro: 'ro-RO', en: 'en-US' };

/** RO „24 mai 2026”, EN „May 24, 2026”. Calculat în UTC; aruncă la dată invalidă. */
export function formatArchiveDate(iso: string, lang: ArchiveLang): string {
  if (!isIsoDate(iso)) throw new Error(`Dată invalidă: „${iso}” (se cere AAAA-LL-ZZ)`);
  const [y, mo, d] = iso.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, mo - 1, d)),
  );
}

// --- Sortare și împărțire ------------------------------------------------------------------------

const KIND_RANK: Readonly<Record<ArchiveKind, number>> = { award: 0, nomination: 1, event: 2 };

/**
 * Cronologic descrescător (cele mai noi primele); nu modifică lista primită. La aceeași dată ordinea e deterministă:
 * premiu înaintea nominalizării (apoi eveniment), apoi după `key` (cheia fișierului, crescător, dacă există);
 * la egalitate totală rămâne ordinea de intrare (sortarea e stabilă). Nu verifică dacă data e în viitor.
 */
export function sortArchive<T extends { readonly date: string; readonly kind?: ArchiveKind; readonly key?: string }>(
  entries: readonly T[],
): T[] {
  // ISO `AAAA-LL-ZZ` se ordonează corect lexicografic.
  return [...entries].sort(
    (a, b) =>
      b.date.localeCompare(a.date, 'en') ||
      (a.kind ? KIND_RANK[a.kind] : 0) - (b.kind ? KIND_RANK[b.kind] : 0) ||
      (a.key ?? '').localeCompare(b.key ?? '', 'en'),
  );
}

/** „Premii și nominalizări” (award, nomination) vs „evenimente” (event), fiecare sortat cronologic descrescător. */
export function splitArchive<T extends { readonly kind: ArchiveKind; readonly date: string }>(
  entries: readonly T[],
): { honors: T[]; events: T[] } {
  const sorted = sortArchive(entries);
  return {
    honors: sorted.filter((e) => e.kind === 'award' || e.kind === 'nomination'),
    events: sorted.filter((e) => e.kind === 'event'),
  };
}

/**
 * Valorile pentru `Organization.award` (schema.org: text). Doar `award`; nominalizările NU intră.
 * Format: „Titlu (Organizator, 2026)” sau „Titlu (2026)” când organizatorul lipsește. Cele mai noi primele.
 */
export function awardsForJsonLd(entries: readonly ArchiveEntryLike[]): string[] {
  return sortArchive(entries.filter((e) => e.kind === 'award')).map((e) => {
    const year = e.date.slice(0, 4);
    const organizer = e.organizer?.trim();
    return organizer ? `${e.title} (${organizer}, ${year})` : `${e.title} (${year})`;
  });
}

// --- Fotografii ----------------------------------------------------------------------------------

/** `sizes` pentru o poză portret singură pe card (max. 384 px = `sm:max-w-sm`, altfel lățimea cardului). */
export const PORTRAIT_PHOTO_SIZES = '(min-width: 640px) 384px, calc(100vw - 96px)';

/**
 * Atributul `sizes` al unei poze dintr-un card, după numărul de poze și grila din `ArchiveCard`
 * (containerul de 1200 px cu 24 px padding pe lateral, cardul cu 24 px padding sub 768 px și 32 px de la 768 px, goluri de 12 px):
 * 1 poză = max. 448 px (`sm:max-w-md`) sau lățimea cardului; 2 poze = 2 coloane; 3 și 5 = 2 coloane, de la 768 px 3; 4 = 2 coloane, de la 768 px 4.
 */
export function photoSizes(count: number): string {
  switch (count) {
    case 1:
      return '(min-width: 640px) 448px, calc(100vw - 96px)';
    case 2:
      return '(min-width: 1200px) 538px, (min-width: 768px) calc((100vw - 124px) / 2), calc((100vw - 108px) / 2)';
    case 4:
      return '(min-width: 1200px) 263px, (min-width: 768px) calc((100vw - 148px) / 4), calc((100vw - 108px) / 2)';
    default: // 3 și 5: trei coloane de la 768 px
      return '(min-width: 1200px) 355px, (min-width: 768px) calc((100vw - 136px) / 3), calc((100vw - 108px) / 2)';
  }
}
