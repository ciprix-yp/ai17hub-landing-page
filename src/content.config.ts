// Colecțiile de conținut (ADR 0001). Fișierele: `src/content/<colecție>/<cheie>.ro.md` și `<cheie>.en.md`.
// Schemele stau în `src/lib/content-schemas.ts` (testabile fără Astro); aici doar le legăm de loader.
// Fiecare colecție e un câmp explicit, ca `entry.data` să aibă tipul schemei ei (nu uniunea tuturor).
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { makeSchemas, type CollectionName } from './lib/content-schemas.ts';

/**
 * `glob` cu `generateId` explicit: altfel Astro ia `slug` din frontmatter drept id și cele două limbi s-ar suprapune.
 * Id = numele fișierului fără `.md` (ex. `incubation.ro`); cheia și limba se derivă din `entry.filePath`.
 * O colecție încă goală produce avertismentul „No files found” al loader-ului (acceptat).
 */
const contentLoader = (name: CollectionName) =>
  glob({ base: `./src/content/${name}`, pattern: '**/*.{ro,en}.md', generateId: ({ entry }) => entry.replace(/\.md$/, '') });

export const collections = {
  'incubation-page': defineCollection({ loader: contentLoader('incubation-page'), schema: ({ image }) => makeSchemas(image)['incubation-page'] }),
  'spaces-page': defineCollection({ loader: contentLoader('spaces-page'), schema: ({ image }) => makeSchemas(image)['spaces-page'] }),
  pages: defineCollection({ loader: contentLoader('pages'), schema: ({ image }) => makeSchemas(image).pages }),
  spaces: defineCollection({ loader: contentLoader('spaces'), schema: ({ image }) => makeSchemas(image).spaces }),
  services: defineCollection({ loader: contentLoader('services'), schema: ({ image }) => makeSchemas(image).services }),
  packages: defineCollection({ loader: contentLoader('packages'), schema: ({ image }) => makeSchemas(image).packages }),
  partners: defineCollection({ loader: contentLoader('partners'), schema: ({ image }) => makeSchemas(image).partners }),
  journal: defineCollection({ loader: contentLoader('journal'), schema: ({ image }) => makeSchemas(image).journal }),
  incubatees: defineCollection({ loader: contentLoader('incubatees'), schema: ({ image }) => makeSchemas(image).incubatees }),
  archive: defineCollection({ loader: contentLoader('archive'), schema: ({ image }) => makeSchemas(image).archive }),
};
