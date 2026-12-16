# AI17 HUB — Landing Page Pre-Lansare

**Stack**: Astro 7 · Tailwind 4 · GSAP · Lenis · Cloudflare Pages (Functions + D1 opțional) · Resend  
**Domeniu**: ai17hub.ro  
**Dev server**: http://localhost:4321

---

## Stare (12.12.2026)

- **Live pe ai17hub.ro:** landing în RO și EN, formular de contact (Turnstile, Resend, câmp opțional de telefon), pagina Evenimente cu arhivă și premii, politica de confidențialitate din 9 decembrie 2026. Corespunde lui `main` la commit-ul `7de76dd`. Publicarea se face printr-un proces separat de merge: un merge în `main` nu publică domeniul.
- **În `main`, nepublicat ca pagini noi:** fundația site-ului complet (harta de rute, JSON-LD, colecții de conținut, jobul CI `test`, garda `content-guard`) și editorul Decap, activ doar pe un sandbox. Pe producție, `/admin` și `/api/cms/*` răspund 404.
- **Lead-uri:** formularul trimite pe email; salvarea în D1 nu e activată (binding-ul e comentat în `wrangler.toml`).
- **Editor (limite cunoscute):** reparația pentru Safari (PR #28) e îmbinată, dar verificarea în Safari real nu e confirmată; check-urile CI pe PR-urile create din editor nu sunt lămurite; Decap nu validează câmpurile obligatorii din limba EN. Detalii în [`docs/cms.md`](docs/cms.md).
- **Arhitectură și decizii:** [`docs/arhitectura.md`](docs/arhitectura.md), [`docs/adr/`](docs/adr/).

---

## Setup local

```bash
# 1. Instalare dependențe
pnpm install

# 2. Variabile de mediu: .env.example listează doar numele; valorile se pun în Keychain
#    secret set ai17hub-site <VAR>
#    secret run ai17hub-site -- pnpm dev

# 3. Dev server
pnpm dev

# 4. TypeScript check
pnpm astro check

# 5. Build producție (necesită PUBLIC_TURNSTILE_SITE_KEY; local de test: 1x00000000000000000000AA)
pnpm build

# 6. Teste (formular + gardă deploy; folosesc node:sqlite, fără flag-uri pe Node 22.23.4)
pnpm test
node --test tests/*.test.mjs

# 6b. Build-uri de test rulate și singure (sunt importate și din tests/capture-form.test.mjs, deci intră în comanda de mai sus):
#     node tests/legal-build.mjs                    # date firmă, texte legale
#     node tests/events-build.mjs                   # pagina Evenimente: H1, hreflang, breadcrumb, sitemap, antet, CTA (structural)
#     node --test tests/drafts-build.mjs            # paginile `preview` (Incubare, Spații): absente din producție, noindex cu drafts
#     node tests/journal-build.mjs                  # Jurnal (listă + articol, RO + EN): H1, hreflang, JSON-LD Blog/BlogPosting/BreadcrumbList, sitemap
#     node --test tests/awards-presence-build.mjs   # prezența ȘI absența premiilor: copie temporară a proiectului cu arhivă controlată,
#                                                   # fără să atingă src/content/ sau node_modules/.astro (~13 s)
#     pnpm build && node --test tests/nav-height-browser.mjs
#                                                   # în browser real (Chrome/Chromium, CDP, fără dependențe noi; CHROME_PATH dacă nu e găsit):
#                                                   # antetul real nu depășește --nav-h la 320–1440 px, pe /, /en/, /evenimente/, /en/events/.
#                                                   # NU intră în `node --test tests/*.test.mjs` (cere dist/ și browser); NAV_H_REPORT=1 afișează tabelul
#     pnpm build && node --test tests/recognition-browser.mjs
#                                                   # în browser real (aceeași cerință: dist/ și Chrome/Chromium): secțiunea de premii de pe / și /en/ e vizibilă
#                                                   # după un singur scroll pe telefon, e unică și duce la pagina Evenimente. Depinde de conținutul real din
#                                                   # src/content/archive: cere cel puțin un premiu (sau o intrare de tip nomination; fără ele secțiunea nu se randează)

# 7. Înainte de deploy, în ordinea asta (aceeași cheie reală în env la ambele):
#    build cu cheia reală -> pnpm check:deploy -> deploy (vezi „Deploy” mai jos)
secret run ai17hub-site -- pnpm build
secret run ai17hub-site -- pnpm check:deploy
```

`pnpm check:deploy` verifică artefactul, nu doar variabila: cade dacă `dist/_astro/*.js` conține
cheia de test Cloudflare sau nu conține valoarea din `PUBLIC_TURNSTILE_SITE_KEY` (nu afișează chei). Oprește și artefactul cu câmpuri `{{…}}` necompletate în vreun `.html`/`.js` din `dist/` și mediul cu `AI17_FIRM_TEST` sau `FIRM_*` (deploy manual: acolo `CF_PAGES` lipsește, iar `firm()` nu mai oprește build-ul). Cere și ca toate câmpurile din `src/lib/firm.js` să fie completate în fișier (fără override din mediu) și numește câmpurile goale. Cere `dist/en/index.html` (un build fără engleză trece doar cu `ALLOW_NO_EN=1`, dat conștient la rularea lui `check:deploy`) și `functions/api/lead.js` în directorul curent (rulează din rădăcina repo-ului).

---

## Arhitectură

Arhitectura site-ului complet (diagrama, etapele, spike-urile și ADR-urile 0001–0008) este în [`docs/arhitectura.md`](docs/arhitectura.md).

### Harta de rute, JSON-LD și colecțiile de conținut

- **Harta de rute unică** `src/i18n/routes.ts`: fiecare cheie (`home`, `incubation`, `privacy` etc.) are adresa RO, adresa EN și starea per limbă, `live` sau `planned`. Funcții: `pathFor(key, lang, params)`, `alternatesFor(key, params)` (variantele `live` ale cheii, plus `x-default`; `alternateUrl` din `src/lib/i18n.ts` îl folosește și întoarce adresa din cealaltă limbă doar când ambele variante sunt `live`, iar la rutele dinamice și la 404 întoarce `null`: perechile dinamice se rezolvă din conținut), `keyForPath(path)` (invers: din adresă în cheie). Adresele sunt înghețate: `tests/routes.test.mjs` ține un snapshot al întregului tabel, iar orice schimbare de slug cere redirect 301 de la adresa veche. Paginile `planned` nu generează rute și nu intră în sitemap. Hreflang, comutatorul de limbă, sitemap-ul și rutele EN (`src/pages/en/[...slug].astro`) citesc din hartă.
- **JSON-LD**: constructorii (`organization`, `localBusiness`, `breadcrumbList`, `service`, `offer`, `event`, `webSite`) sunt în `src/lib/seo.ts`; `src/lib/contact.ts` este sursa pentru telefonul și emailul din JSON-LD.
- **Colecții de conținut** (`src/content.config.ts`; schemele în `src/lib/content-schemas.ts`): fișiere `src/content/<colecție>/<cheie>.ro.md` și `<cheie>.en.md`, cu `slug` în frontmatter; limba și cheia se iau din numele fișierului, nu din frontmatter. `src/lib/content-validate.ts` verifică ambele limbi pentru fiecare cheie, slug-uri valide și unice, iar la cheile din hartă slug-ul trebuie să coincidă cu cel din hartă; rulează la fiecare `getContent` din `src/lib/content.ts`, care se folosește în pagini în locul lui `getCollection`. Imaginile stau în `src/assets/uploads/` (detalii în `src/content/README.md`).

---

## Formularul de contact

Formularul (`src/components/CaptureForm.astro`) trimite JSON la `POST /api/lead`
(Cloudflare Pages Function: `functions/api/lead.js`, logica în `server/lead.js`).
Serverul verifică hostul și Origin, honeypot-ul (`hp_x7`), validează câmpurile, verifică Cloudflare Turnstile
și trimite prin Resend o notificare către echipă (cu o singură reîncercare la timeout, eroare de rețea sau 5xx).
Corpul cererii poate avea `lang` (`"ro"` sau `"en"`, implicit `ro` dacă lipsește sau e `null`; orice altă valoare dă 400 `invalid` înainte de Turnstile): formularul de pe `/en/` trimite `en`, iar notificarea către echipă rămâne în română și adaugă rândul „Limba formularului”.
Câmpul `phone` e opțional (`src/lib/phone.js`, aceleași reguli la client și la server): lipsă, `null` sau gol înseamnă fără telefon; un format greșit sau un tip non-string dă 400 `phone`. Serverul îl normalizează (`0722 123 456` devine `+40722123456`, `00…` devine `+…`) și îl trece doar în notificarea către echipă (rândul „Telefon”, text simplu); nu se stochează și nu apare în confirmarea către vizitator.
La lansare D1 e dezactivat (`LEADS_DB` comentat): dacă notificarea cade, cererea eșuează (500) și formularul arată
contactele. Cu D1 activ se adaugă jurnalul lead-urilor (detalii și praguri: runbook-ul intern).
**Confirmarea către vizitator** (RO/EN după `lang`, text fix, fără câmpurile lui; `server/confirm-email.js`) pleacă doar în
producție, în fundal (`waitUntil`), după ce notificarea către echipă a reușit; erorile ei nu schimbă răspunsul 200.
Fără D1 nu stocăm nimic: deduplicarea se face prin `Idempotency-Key` la Resend (24 h).

**Oprirea de urgență a confirmării** (notificarea către echipă continuă):

- **Cea mai rapidă:** rollback în Cloudflare Pages (proiectul `ai17hub`) la deploymentul anterior. Readuce împreună codul,
  politica de confidențialitate și textele de pe site.
- **Comutator:** `LEAD_CONFIRM = "off"` (acceptate: `off`, `false`, `0`, `no`; fără diferență de litere) în secțiunea `[vars]`
  din `wrangler.toml`, apoi redeploy pe proiectul `ai17hub`. Cât există `wrangler.toml`, dashboard-ul Pages nu editează
  variabilele. Nu are valoare implicită în fișier.
- Cât confirmarea e oprită, textele „Vei primi și o confirmare pe email.” și cele din politică sunt temporar inexacte.
Endpointul răspunde doar pe calea exactă `/api/lead`; orice altă cale (`/api/lead/`, alte majuscule) primește 404 JSON.

### Medii și valori

- **Mediul se decide după hostul cererii**, fără variabile: `ai17hub.ro` și `www.ai17hub.ro` = producție; orice alt host
  (`*.pages.dev`, localhost) = preview. Producția acceptă doar Origin `https://ai17hub.ro` / `https://www.ai17hub.ro`;
  previewul doar `localhost`, `127.0.0.1`, `[::1]` și `<ceva>.ai17hub-landing-page.pages.dev`.
- **Preview = simulat**: nu trimite niciodată email, nici cu `RESEND_API_KEY` setat; răspunde `{ ok: true, simulated: true }`,
  iar pagina arată „TEST: nimic nu a fost trimis.”. Acceptă doar secretul Turnstile de test; un secret real pe un host de
  preview dă 500 fără apel Turnstile (deploymentul de producție răspunde și pe `<hash>.ai17hub-landing-page.pages.dev`).
- **Production** (Pages -> Settings -> Variables and Secrets): `TURNSTILE_SECRET_KEY` real, `RESEND_API_KEY` dedicată
  (sending access, domeniul ai17hub.ro), `PUBLIC_TURNSTILE_SITE_KEY` real la build. Fără ele cererea dă 500, înainte de Turnstile.
  Widgetul Turnstile se creează cu hostname doar `ai17hub.ro` (și `www.ai17hub.ro`, dacă există); serverul cere ca
  hostname-ul tokenului să fie egal cu hostul cererii și respinge cheia de test.
- **Preview**: `TURNSTILE_SECRET_KEY` = secretul oficial de test (din documentația Cloudflare Turnstile, „Testing”; nu-l scrie în repo),
  **fără** `RESEND_API_KEY`; `PUBLIC_TURNSTILE_SITE_KEY` de test la build (cel de test acceptă orice hostname).
- **WAF, redirecturi, cote Resend**: configurația și pragurile sunt în runbook-ul intern (nu se documentează în repo-ul public).

Variabile (nume în `.env.example`):

- build: `PUBLIC_TURNSTILE_SITE_KEY`
- build, etapa: dedusă din `CF_PAGES_BRANCH` (branch-ul `cms-sandbox` => `preview`, editorul CMS; altfel `production`); `PUBLIC_SITE_STAGE` e doar o suprascriere explicită opțională; vezi `docs/cms.md`
- runtime, pentru CMS: `GITHUB_OAUTH_CLIENT_ID` (public, în `wrangler.toml`, `[vars]`), `GITHUB_OAUTH_CLIENT_SECRET` (secret doar în mediul Production al proiectului `ai17hub-cms`, niciodată în Preview); funcțiile `/api/cms/*` răspund doar pe `https://ai17hub-cms.pages.dev` și cu ambele; vezi `docs/cms.md`
- runtime, secrete (dashboard sau `wrangler pages secret put`): `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`
- runtime, publice (în `wrangler.toml`, secțiunea `[vars]`, repetate în `[env.preview.vars]` fiindcă Pages nu moștenește): `LEAD_NOTIFY_TO`, `LEAD_FROM`
- runtime, opțional (comutator de oprire, vezi „Oprirea de urgență”): `LEAD_CONFIRM`

Site-ul public ai17hub.ro se publică în proiectul Pages `ai17hub`; `name` din `wrangler.toml` (`ai17hub-landing-page`) e alt proiect (vezi „Deploy”). Cu un `wrangler.toml` care are
`pages_build_output_dir`, dashboard-ul Pages îl tratează ca sursă de adevăr pentru binding-uri:
jurnalul D1 (`LEADS_DB`, `migrations/0001_lead.sql`) trebuie declarat în `wrangler.toml` după
`wrangler d1 create`, nu doar în dashboard. Până atunci e dezactivat; pașii sunt în `wrangler.toml`.
Local: `.dev.vars` (nu se comite) sau `wrangler pages dev dist --binding TURNSTILE_SECRET_KEY=<cheie de test>`.

---

## Datele firmei și textele legale

- Denumirea, sediul, Reg. Com., CUI, capitalul, entitatea Zoho și data publicării se completează într-un singur loc: `src/lib/firm.js`.
- Pe Pages, build-ul de producție (`CF_PAGES=1` și branch `main`) pică dacă un câmp e gol și numește câmpurile lipsă; în orice alt build câmpul gol apare ca `{{NUME_CÂMP}}`.
- Sursele datelor firmei sunt în comentariul din `src/lib/firm.js` (ANAF, verificate la 01.12.2026; capitalul de confirmat la ONRC) și se actualizează aici la schimbare. Politicile numesc doar operatorul (`FIRMA_DENUMIRE`), nu brandul.
- `CONSENT_VERSION` din `server/lead.js` trebuie ținut în pas cu `DATA_PUBLICARII`: `confidentialitate-AAAA-LL-ZZ` (un test pică dacă diferă). `CONSENT_VERSION` este comun RO/EN: dacă se schimbă textul politicii în orice limbă, se urcă versiunea și `DATA_PUBLICARII`.
- Pentru teste, `AI17_FIRM_TEST=1` permite suprascrierea câmpurilor din `FIRM_<NUME_CÂMP>`; fără el, suprascrierile sunt ignorate.

## Build pe Cloudflare Pages (de setat de proprietar)

`pnpm build` rulează întâi `scripts/guard-build.mjs`. Doar pe Cloudflare Pages, la producție
(`CF_PAGES=1` și `CF_PAGES_BRANCH=main`), build-ul pică dacă `PUBLIC_TURNSTILE_SITE_KEY` lipsește sau e cheia
de test. Local, în CI GitHub, pe preview și pe alte branch-uri nu face nimic. Pe proiectul `ai17hub-cms` verificările legate de `main` nu se aplică (branch-ul de producție e `cms-sandbox`); o valoare necunoscută în `PUBLIC_SITE_STAGE` oprește totuși build-ul.

De setat în dashboard: Pages -> proiectul `ai17hub-landing-page` -> Settings -> Variables and Secrets ->
variabila de **build** `PUBLIC_TURNSTILE_SITE_KEY` (cheia publică reală), la mediul **Production**.
(`[vars]` din `wrangler.toml` sunt variabile de runtime, nu de build.) Până o setezi, build-ul de producție
pică intenționat, iar site-ul vechi rămâne live.

Atenție: variabila de build și verificările de producție din `guard-build` contează doar pe proiectul legat de git cu branch de producție `main` (`ai17hub-landing-page`; `ai17hub-cms` e și el legat de git, dar are `cms-sandbox`), iar acesta
**nu publică domeniul** `ai17hub.ro`. Publicarea reală (secțiunea „Deploy”) se face manual, pe proiectul
`ai17hub`, fără integrarea Git și deci fără `CF_PAGES`: acolo cheia Turnstile reală vine din Keychain, prin
`secret run ai17hub-site -- pnpm build`, iar `pnpm check:deploy` cu aceeași cheie în env este singura gardă.

---

## Versiunea engleză (`/en/`)

- Textele stau în `src/i18n/ro.json` și `src/i18n/en.json` (aceleași chei; testul `tests/i18n.test.mjs` verifică paritatea). Pagina `/en/` e aceeași pagină, cu `lang="en"`.
- Implicit engleza e **deschisă**. Pentru a o închide fără cod: setează `PUBLIC_EN_ENABLED=0` (la fel `false`, `off`, `no`) în variabilele de **build** Cloudflare Pages și redeploy; `check:deploy` cere atunci `ALLOW_NO_EN=1`.
- Închisă: nu se generează nicio pagină `/en/**`, dispar comutatorul de limbă, `hreflang="en"` și intrările `/en/` din sitemap; HTML-ul românesc rămâne cel de dinainte de EN.
- Deschisă, o valoare EN goală oprește build-ul și numește cheia.

## Pagini în lucru (`preview`)

- Rutele cu starea `preview` din `src/i18n/routes.ts` (azi Incubare și Spații, RO și EN) se construiesc doar cu „drafts”: `AI17_DRAFT_PAGES=1` (local: `AI17_DRAFT_PAGES=1 pnpm dev`), `cms-sandbox` sau un preview Pages pe alt branch decât `main`. `AI17_DRAFT_PAGES=0` le oprește; orice altă valoare oprește build-ul.
- Build-ul de producție (fără `CF_*`, fără flag) nu le conține. Verifici: lipsesc `dist/incubare`, `dist/spatii`, `dist/en/incubation`, `dist/en/spaces`, iar `pnpm check:deploy` trece. Pe un dist cu drafts `check:deploy` pică.
- Paginile au componente proprii (`src/components/IncubationPage.astro`, `src/components/SpacesPage.astro`), construite din blocurile comune din `src/components/page/` și din colecțiile `incubation-page` și `spaces-page`; testele lor de build sunt în `tests/drafts-build.mjs`.
- Paginile au `noindex` și marcajul `ai17-route-status`, nu apar în sitemap și nu sunt legate din paginile `live`. Detalii și pașii de promovare în `live`: [ADR 0008](docs/adr/0008-publicare-ci-securitate.md).

---

## Deploy

Publicarea pe ai17hub.ro se face manual, doar cu acordul proprietarului:

1. Build curat din commitul de pe `main` (director `dist/` nou, cu cheia Turnstile reală), apoi `pnpm check:deploy`.
2. Din **rădăcina repo-ului** (acolo e `functions/`):
   `wrangler pages deploy dist --project-name ai17hub --branch main`.
   Fără `--project-name`/`--branch` se publică în alt proiect (cel din `wrangler.toml`) sau doar ca preview; încărcarea
   prin drag-and-drop în dashboard nu include Functions, deci formularul nu ar merge.
3. Secretele (`TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`) se pun pe proiectul `ai17hub`, nu pe cel din `wrangler.toml`.
4. Control după publicare: `GET https://ai17hub.ro/api/lead` trebuie să răspundă 405 cu corp JSON.

Detaliile operaționale: runbook-ul intern.

---

## Structura proiectului

```
src/
├── layouts/
│   └── BaseLayout.astro      # HTML shell, SEO, Lenis smooth scroll
├── components/
│   ├── NavBar.astro           # Header sticky cu blur la scroll
│   ├── HeroSlideshow.astro    # GSAP Ken Burns pe 15 randări
│   ├── StatsBar.astro         # 1906 / 1M€ / 100+ / 4 — counter animat
│   ├── WhatIsAI17.astro       # Narativ + pull quote + linia infinită SVG
│   ├── FourVerticals.astro    # Grid 2×2 — cele 4 trasee
│   ├── Spaces.astro           # Tab-uri Parter/Supantă/Mansardă
│   ├── Timeline1906.astro     # GSAP ScrollTrigger timeline orizontal
│   ├── CaptureForm.astro      # Formular captare → /api/lead
│   ├── MassStudio.astro       # Social proof + galerie proiecte
│   ├── Footer.astro           # 4 coloane + bara finală
│   ├── WhatsAppButton.astro   # Floating button WhatsApp
│   └── InfiniteLine.astro     # SVG linia verde animată
└── pages/
    ├── index.astro            # Pagina principală
    └── 404.astro              # Pagina 404
functions/api/lead.js          # POST /api/lead (JS pur ESM)
server/lead.js                 # Logica formularului (testabilă)
migrations/                    # Schema D1
public/fonts/                  # Barlow self-hosted (SIL OFL, vezi OFL.txt)
```

---

## WhatsApp

Butonul floating deschide WhatsApp către numărul public de contact al proiectului,  
cu mesaj predefinit:  
*"Bună! Sunt interesat/ă de AI17 HUB Constanța și aș vrea să aflu mai multe detalii despre proiect și posibilitățile de colaborare."*

Utilizatorul poate modifica mesajul înainte de trimitere.

---

## Faza 2 (după lansare)

- [ ] Conectare n8n webhook pentru email automat la fiecare lead
- [ ] Adăugare pagini complete (Incubare, Parteneri, Lab, Evenimente)
- [ ] Chatbot AI (după EU AI Act — Septembrie 2026)
