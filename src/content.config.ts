// Colecțiile de conținut (ADR 0001). Fișierele: `src/content/<colecție>/<cheie>.ro.md` și `<cheie>.en.md`.
// Schemele stau în `src/lib/content-schemas.ts` (testabile fără Astro); aici doar le legăm de loader.
import { readdirSync } from 'node:fs';
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import type { Loader } from 'astro/loaders';
import { COLLECTIONS, makeSchemas, type CollectionName } from './lib/content-schemas.ts';

const PATTERN = '**/*.{ro,en}.md';
const FILE = /\.(ro|en)\.md$/;

/**
 * `glob` cu două particularități:
 * - `generateId` explicit: altfel Astro ia `slug` din frontmatter drept id și cele două limbi s-ar suprapune.
 *   Id = numele fișierului fără `.md` (ex. `incubation.ro`); cheia și limba se derivă din `entry.filePath`.
 * - colecția goală (încă fără conținut) nu mai emite avertismentul „No files found” al loader-ului.
 */
function contentLoader(name: CollectionName): Loader {
  const base = `./src/content/${name}`;
  const hasFiles = (): boolean => {
    try {
      return readdirSync(base, { recursive: true }).some((f) => FILE.test(String(f)));
    } catch {
      return false;
    }
  };
  const inner = glob({ base, pattern: PATTERN, generateId: ({ entry }) => entry.replace(/\.md$/, '') });
  return {
    name: `content-${name}`,
    load: async (ctx) => {
      if (!hasFiles()) {
        ctx.store.clear();
        return;
      }
      await inner.load(ctx);
    },
  };
}

const collection = (name: CollectionName) =>
  defineCollection({ loader: contentLoader(name), schema: ({ image }) => makeSchemas(image)[name] });

export const collections = Object.fromEntries(COLLECTIONS.map((n) => [n, collection(n)])) as {
  [K in CollectionName]: ReturnType<typeof collection>;
};
