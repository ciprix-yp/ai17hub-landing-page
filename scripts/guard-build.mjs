// Garda de build: integrarea Git a Cloudflare Pages construieste fara PUBLIC_TURNSTILE_SITE_KEY daca variabila de
// build nu e setata in dashboard ([vars] din wrangler.toml sunt runtime, nu variabile de build). Un build de
// productie fara cheie ar livra un formular care esueaza mereu; aici pica intentionat, iar site-ul vechi ramane live.
//
// Se aplica DOAR pe Cloudflare Pages, productie (CF_PAGES=1 si CF_PAGES_BRANCH=main). Local, in CI GitHub, pe
// preview si pe alte branch-uri nu face nimic. Nu afiseaza valori de chei.
//
// Etapa (PUBLIC_SITE_STAGE): o valoare necunoscuta (nici production, nici preview) pica oriunde ruleaza garda, prin
// parseStage (fail-closed). Pe Pages productie, orice etapa in afara de production/gol pica (editorul CMS e doar
// pe preview). Nu afiseaza valoarea etapei.
import { parseStage } from '../src/lib/site-stage.js';

const TEST_SITE_KEY = '1x00000000000000000000AA';

let stage;
try {
  stage = parseStage(process.env.PUBLIC_SITE_STAGE);
} catch (error) {
  console.error(`guard-build: ${error.message} Build oprit.`);
  process.exit(1);
}

const onProduction = process.env.CF_PAGES === '1' && process.env.CF_PAGES_BRANCH === 'main';
if (onProduction && stage !== 'production') {
  console.error('guard-build: PUBLIC_SITE_STAGE nu e production pe build-ul de productie (Pages, branch main); scoate variabila din Production. Build de productie oprit.');
  process.exit(1);
}
if (onProduction) {
  const key = (process.env.PUBLIC_TURNSTILE_SITE_KEY ?? '').trim();
  if (key === '') {
    console.error('guard-build: PUBLIC_TURNSTILE_SITE_KEY lipseste din variabilele de build (Pages -> Settings -> Variables, Production). Build de productie oprit.');
    process.exit(1);
  }
  if (key === TEST_SITE_KEY) {
    console.error('guard-build: PUBLIC_TURNSTILE_SITE_KEY este cheia de test Cloudflare; pune cheia reala in Production. Build de productie oprit.');
    process.exit(1);
  }
}
