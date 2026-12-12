// Integrare Astro: publica editorul CMS in dist/admin/, DOAR pe etapa `preview`.
// Sursele nu stau in public/, ca sa nu ajunga in productie din greseala.
//
// - production: nu copiaza nimic; daca dist/admin exista oricum (ex. public/admin aparut din greseala), build-ul pica.
// - preview: copiaza cms/admin/** in dist/admin/ (arunca daca directorul sursa lipseste) si bundle-ul Decap din
//   node_modules/decap-cms/dist/ in dist/admin/decap/ (doar ce serveste editorul: decap-cms.js, chunk-urile
//   `<n>.decap-cms.js`, fisierele .wasm si licenta; fara .map si fara duplicatul `cms.js`). Daca pachetul lipseste,
//   build-ul arunca: un preview fara editor nu are rost. `dir` vine din hook, deci merge si cu --outDir.
// Pachetul NU se importa din cod: doar se copiaza.
// - preview: sandbox-ul nu se indexeaza. Deploy-ul de productie al proiectului `ai17hub-cms` nu primeste
//   `X-Robots-Tag` de la Cloudflare (doar preview-urile il primesc). Deci dist/_headers primeste, la sfarsit, un bloc
//   `/*` cu `X-Robots-Tag: noindex, nofollow` (regulile care se potrivesc se cumuleaza; numele de antet e nou, deci
//   nu intra in conflict cu `! Header` din regulile `/admin/*`). robots.txt NU se schimba: un `Disallow: /` ar
//   impiedica crawler-ul sa citeasca pagina, deci sa vada antetul noindex (URL-ul ar putea ramane indexat fara
//   continut). Doar antetul. Productia ramane neatinsa (public/ copiat ca atare).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';

const DEFAULT_SOURCE = fileURLToPath(new URL('../cms/admin/', import.meta.url));

/** Limita Cloudflare Pages pe fisier: 25 MiB. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Blocul adaugat la dist/_headers pe preview. */
export const NOINDEX_HEADERS_BLOCK = '/*\n  X-Robots-Tag: noindex, nofollow\n';

/** Adauga blocul noindex la sfarsitul dist/_headers (il creeaza daca lipseste); idempotent: nu-l adauga a doua oara. */
export async function writeNoindex(distDir) {
  const headersPath = join(distDir, '_headers');
  // Citire directa, fara verificare prealabila de existenta (evita o conditie de cursa): lipsa fisierului (ENOENT) = gol,
  // orice alta eroare (de ex. EISDIR) se arunca mai departe.
  const existing = await readFile(headersPath, 'utf8').catch((error) => {
    if (error?.code === 'ENOENT') return '';
    throw error;
  });
  if (existing.includes(NOINDEX_HEADERS_BLOCK)) return;
  const separator = existing === '' ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  await writeFile(headersPath, `${existing}${separator}# Sandbox CMS: nu se indexeaza (vezi scripts/cms-admin-integration.mjs).\n${NOINDEX_HEADERS_BLOCK}`);
}

/** Ce din bundle serveste editorul: intrarea, chunk-urile ei, wasm-urile si licenta. */
export const DECAP_FILE = /^(?:decap-cms\.js|\d+\.decap-cms\.js|[0-9a-f]+\.wasm|decap-cms\.js\.LICENSE\.txt)$/;

/** Directorul dist/ al pachetului decap-cms, rezolvat prin Node (nu prin calea .pnpm). Arunca daca lipseste. */
export function resolveDecapDist() {
  let pkgJson;
  try {
    pkgJson = createRequire(import.meta.url).resolve('decap-cms/package.json');
  } catch {
    throw new Error('cms-admin: pachetul decap-cms lipseste din node_modules (ruleaza pnpm install); un build preview nu are rost fara editor.');
  }
  return join(dirname(pkgJson), 'dist');
}

/**
 * @param {import('../src/lib/site-stage.js').SiteStage} stage
 * @param {{ sourceDir?: string, decapDist?: string }} [options] sourceDir: sursa editorului (implicit cms/admin/);
 *   decapDist: bundle-ul Decap (implicit rezolvat din node_modules). Schimbate doar de teste.
 */
export function cmsAdminIntegration(stage, { sourceDir = DEFAULT_SOURCE, decapDist } = {}) {
  return {
    name: 'cms-admin',
    hooks: {
      /** @param {{ dir: URL }} params */
      'astro:build:done': async ({ dir }) => {
        const target = join(fileURLToPath(dir), 'admin');
        if (stage !== 'preview') {
          if (existsSync(target)) {
            throw new Error('cms-admin: dist/admin exista intr-un build de productie; editorul CMS nu are voie in productie. Scoate-l (public/admin?) si reconstruieste.');
          }
          return;
        }
        const bundle = decapDist ?? resolveDecapDist();
        if (!existsSync(join(bundle, 'decap-cms.js'))) {
          throw new Error('cms-admin: lipseste decap-cms.js din pachetul decap-cms; reinstaleaza dependentele.');
        }
        if (!existsSync(sourceDir)) {
          throw new Error('cms-admin: lipseste directorul cms/admin/ (index.html, config.yml, validare.js, widgets.js); un build preview nu are rost fara editor.');
        }
        await cp(sourceDir, target, { recursive: true });
        const decapTarget = join(target, 'decap');
        const root = resolve(bundle);
        await cp(root, decapTarget, { recursive: true, filter: (src) => resolve(src) === root || DECAP_FILE.test(relative(root, src)) });
        const copied = readdirSync(decapTarget);
        const biggest = Math.max(...copied.map((name) => statSync(join(decapTarget, name)).size));
        if (biggest >= MAX_FILE_BYTES) {
          throw new Error(`cms-admin: un fisier din bundle-ul Decap depaseste 25 MiB (${biggest} octeti), limita Cloudflare Pages.`);
        }
        await writeNoindex(fileURLToPath(dir));
        console.log(`cms-admin: ${copied.length} fisiere Decap in dist/admin/decap (cel mai mare ${(biggest / 1048576).toFixed(1)} MiB)`);
      },
    },
  };
}
