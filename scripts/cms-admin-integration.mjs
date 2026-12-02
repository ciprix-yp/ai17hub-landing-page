// Integrare Astro: publica editorul CMS (sursele din cms/admin/) in dist/admin/, DOAR pe etapa `preview`.
// Sursele nu stau in public/, ca sa nu ajunga in productie din greseala.
//
// - production: nu copiaza nimic; daca dist/admin exista oricum (ex. public/admin aparut din greseala), build-ul pica.
// - preview: copiaza cms/admin/** in dist/admin/ (daca directorul sursa exista). `dir` vine din hook, deci merge
//   si cu --outDir.
import { existsSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const DEFAULT_SOURCE = fileURLToPath(new URL('../cms/admin/', import.meta.url));

/**
 * @param {import('../src/lib/site-stage.js').SiteStage} stage
 * @param {{ sourceDir?: string }} [options] sourceDir: director sursa (implicit cms/admin/; schimbat doar de teste)
 */
export function cmsAdminIntegration(stage, { sourceDir = DEFAULT_SOURCE } = {}) {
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
        if (!existsSync(sourceDir)) return;
        await cp(sourceDir, target, { recursive: true });
      },
    },
  };
}
