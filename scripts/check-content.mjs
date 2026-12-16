// Garda de conținut la build: aplică validarea încrucișată (`validateContent`) pe fișierele din `src/content/<colecție>/`,
// ca o cheie fără perechea de limbă, un slug duplicat, un slug care contrazice harta de rute, un `kind`/`date`/foto diferit
// între RO și EN (la `archive`; la `journal` poza principală și galeria), id-uri/prețuri/imagini/liste diferite între RO și EN (la paginile Incubare și Spații) sau
// goluri (placeholder-e, prețuri lipsă) pe o rută `live` să oprească build-ul chiar și când nicio pagină nu citește încă colecția.
// Frontmatter-ul se parsează cu `parseFrontmatter` din `astro/markdown` (același parser ca la build și în teste); schema fiecărui
// câmp rămâne validată de Astro la build, iar conținutul paginilor preview se validează și la build-ul de producție (fail-closed).
// Rulare: `node scripts/check-content.mjs [director-conținut]` (implicit `src/content`). Cod de ieșire 1 la erori.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from 'astro/markdown';
import { entryInfo } from '../src/lib/content-entry.ts';
import { COLLECTIONS } from '../src/lib/content-schemas.ts';
import { PAGE_COLLECTIONS, validateContent } from '../src/lib/content-validate.ts';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../src/content/', import.meta.url)));
const CONTENT_FILE = /\.(?:ro|en)\.md$/;

const errors = [];
const entries = [];
for (const collection of COLLECTIONS) {
  const dir = join(root, collection);
  let names = [];
  try {
    if (statSync(dir).isDirectory()) names = readdirSync(dir).filter((n) => CONTENT_FILE.test(n));
  } catch {
    continue; // colecție fără director: nimic de verificat
  }
  for (const name of names) {
    try {
      const { frontmatter } = parseFrontmatter(readFileSync(join(dir, name), 'utf8'));
      // Colecțiile de pagini nu au slug: adresa vine din harta de rute.
      if (!Object.hasOwn(PAGE_COLLECTIONS, collection) && (frontmatter.slug === undefined || frontmatter.slug === null)) {
        errors.push(`${collection}/${name}: lipsește slug în frontmatter.`);
      } else {
        entries.push(entryInfo(collection, name, frontmatter));
      }
    } catch (e) {
      errors.push(`${collection}/${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
errors.push(...validateContent(entries));

if (errors.length > 0) {
  console.error(`check-content: conținut invalid:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
