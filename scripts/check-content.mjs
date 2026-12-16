// Garda de conținut la build: aplică validarea încrucișată (`validateContent`) pe fișierele din `src/content/<colecție>/`,
// ca o cheie fără perechea de limbă, un slug duplicat, un slug care contrazice harta de rute sau un `kind`/`date`/foto
// diferit între RO și EN (la `archive`, `journal`) să oprească build-ul chiar și când nicio pagină nu citește încă colecția.
// Schema fiecărui câmp rămâne validată de Astro la build.
// Rulare: `node scripts/check-content.mjs [director-conținut]` (implicit `src/content`). Cod de ieșire 1 la erori.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLECTIONS } from '../src/lib/content-schemas.ts';
import { keyFromFilePath, langFromFilePath, validateContent } from '../src/lib/content-validate.ts';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../src/content/', import.meta.url)));
const CONTENT_FILE = /\.(?:ro|en)\.md$/;

/** Frontmatter-ul unui fișier (text între `---`), sau șir gol. */
const frontmatterOf = (text) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';

/** Valoarea scalară a unui câmp din frontmatter (opțional între ghilimele); `undefined` dacă lipsește. */
function scalar(fm, name) {
  const prefix = `${name}:`;
  const line = fm.split(/\r?\n/).find((l) => l.startsWith(prefix));
  return line?.slice(prefix.length).trim().replace(/^["']|["']$/g, '');
}

/** Câmpurile `archive` care trebuie să coincidă în RO și EN: kind, date și fișierele foto (în ordine). */
function archiveParity(fm) {
  const photos = [...fm.matchAll(/^[ \t]*-?[ \t]*image:[ \t]*["']?([^"'\r\n]+?)["']?[ \t]*$/gm)].map((m) => m[1]);
  return { kind: scalar(fm, 'kind') ?? '', date: scalar(fm, 'date') ?? '', photos: photos.join(' | '), article: scalar(fm, 'article') ?? '' };
}

/** Câmpurile `journal` care trebuie să coincidă în RO și EN: poza principală și galeria (căile, în ordine); textele alt/credit diferă. */
function journalParity(fm) {
  // `image:` la rădăcină = poza principală; `image:` indentat (`  - image: …`) = o poză din galerie.
  const gallery = [...fm.matchAll(/^[ \t]+-?[ \t]*image:[ \t]*["']?([^"'\r\n]+?)["']?[ \t]*$/gm)].map((m) => m[1]);
  return { image: scalar(fm, 'image') ?? '', gallery: gallery.join(' | ') };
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
      const fm = frontmatterOf(readFileSync(join(dir, name), 'utf8'));
      const slug = scalar(fm, 'slug');
      if (slug === undefined) {
        errors.push(`${collection}/${name}: lipsește slug în frontmatter.`);
      } else {
        entries.push({
          collection,
          key: keyFromFilePath(name),
          lang: langFromFilePath(name),
          slug,
          ...(collection === 'archive' ? { parity: archiveParity(fm) } : {}),
          ...(collection === 'archive' && scalar(fm, 'article') ? { article: scalar(fm, 'article') } : {}),
          ...(collection === 'journal' ? { parity: journalParity(fm) } : {}),
        });
      }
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
