// Garda de conținut la build: aplică validarea încrucișată (`validateContent`) pe fișierele din `src/content/<colecție>/`,
// ca o cheie fără perechea de limbă, un slug duplicat sau un slug care contrazice harta de rute să oprească build-ul
// chiar și când nicio pagină nu citește încă colecția. Schema fiecărui câmp rămâne validată de Astro la build.
// Rulare: `node scripts/check-content.mjs [director-conținut]` (implicit `src/content`). Cod de ieșire 1 la erori.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLECTIONS } from '../src/lib/content-schemas.ts';
import { keyFromFilePath, langFromFilePath, validateContent } from '../src/lib/content-validate.ts';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../src/content/', import.meta.url)));
const CONTENT_FILE = /\.(?:ro|en)\.md$/;

/** `slug` din frontmatter (valoare scalară, opțional între ghilimele); `undefined` dacă lipsește. */
function slugOf(text) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const m = fm && /^slug:[ \t]*["']?([^"'\r\n]*?)["']?[ \t]*$/m.exec(fm[1]);
  return m?.[1];
}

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
      const slug = slugOf(readFileSync(join(dir, name), 'utf8'));
      if (slug === undefined) errors.push(`${collection}/${name}: lipsește slug în frontmatter.`);
      else entries.push({ collection, key: keyFromFilePath(name), lang: langFromFilePath(name), slug });
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
}
errors.push(...validateContent(entries));

if (errors.length > 0) {
  console.error(`check-content: conținut invalid:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
