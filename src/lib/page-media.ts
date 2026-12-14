// Tipul comun al unei imagini din conținutul paginilor (Incubare, Spații): definiția `media` din `page-schemas.ts` e aceeași
// în ambele colecții, deci componentele comune (`MediaFigure`, `PageHero`) nu depind de o colecție anume.
import type { CollectionEntry } from 'astro:content';

export type PageMedia = CollectionEntry<'spaces-page'>['data']['hero']['image'];
