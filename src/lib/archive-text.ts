// Textele de interfață ale arhivei, comune cardului din pagina Evenimente și secțiunii de pe pagina principală.
import type { ArchiveKind } from './archive.ts';
import { t, type Lang } from './i18n.ts';

/** Eticheta tipului intrării („Eveniment” / „Premiu” / „Nominalizare”). */
export function kindLabel(lang: Lang, kind: ArchiveKind): string {
  switch (kind) {
    case 'award':
      return t(lang, 'events.kindAward');
    case 'nomination':
      return t(lang, 'events.kindNomination');
    default:
      return t(lang, 'events.kindEvent');
  }
}
