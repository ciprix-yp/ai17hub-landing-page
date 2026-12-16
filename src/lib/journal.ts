// Funcții pure pentru Jurnal (fără runtime Astro, ca să se poată testa cu node --test).

/** Ziua publicării ca `AAAA-LL-ZZ`, în UTC (frontmatter-ul `date: "2026-12-16"` ajunge `Date` la miezul nopții UTC). */
export function journalDay(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new Error('journalDay: dată invalidă');
  return date.toISOString().slice(0, 10);
}

/** Cele mai noi primele; la aceeași zi, după cheia fișierului (crescător), ca ordinea să fie deterministă. Nu modifică lista. */
export function sortJournal<T extends { readonly date: Date; readonly key: string }>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => b.date.getTime() - a.date.getTime() || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export interface JournalSeo {
  /** `<title>` al articolului, pe limbă; fără el se folosește `title` din frontmatter. */
  readonly metaTitle?: { readonly ro: string; readonly en: string };
  /** Subiectul articolului (`about` din JSON-LD) și linkul lui oficial. */
  readonly about?: { readonly name: string; readonly url: string };
}

/** Particularități SEO per articol, pe cheia fișierului (frontmatter-ul nu are aceste câmpuri). */
export const JOURNAL_SEO: Readonly<Record<string, JournalSeo>> = {
  'avram-iancu-17-hub-castigator-share-architecture-awards-2026': {
    metaTitle: {
      ro: 'Avram Iancu 17 HUB câștigă la SHARE Architecture Awards 2026',
      en: 'Avram Iancu 17 HUB Wins at SHARE Architecture Awards 2026',
    },
    about: { name: 'SHARE Architecture Awards 2026', url: 'https://awards.share-architects.com/winners-2026/' },
  },
};

export function journalSeo(key: string): JournalSeo {
  return Object.hasOwn(JOURNAL_SEO, key) ? JOURNAL_SEO[key]! : {};
}
