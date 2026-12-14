# Ghid: CMS (sandbox)

Decizia și rezultatele spike-ului: [ADR 0002](adr/0002-cms.md).

## Ce este

Editorul Decap CMS, într-un **sandbox**: există doar în build-urile branch-ului `cms-sandbox` (etapa `preview`), pe proiectul Pages propriu `ai17hub-cms`, la `https://ai17hub-cms.pages.dev`. Nimic din el nu ajunge pe `ai17hub.ro`. Până la 12.12.2026 sandbox-ul era pe proiectul `ai17hub-landing-page`, la `https://cms-sandbox.ai17hub-landing-page.pages.dev`; acea origine nu mai e permisă.

## Proiectul Pages al editorului (`ai17hub-cms`)

Cele trei proiecte Pages ale repo-ului:

| Proiect | Rol |
|---|---|
| `ai17hub` | domeniul public `ai17hub.ro`, upload direct (manual), fără editor |
| `ai17hub-landing-page` | preview-uri de dezvoltare; după mutare (vezi „Mutarea pe proiectul `ai17hub-cms`”): fără editor și fără secrete OAuth |
| `ai17hub-cms` | editorul CMS (sandbox) |

Setările lui `ai17hub-cms`:

- **Repo:** același (`ciprix-yp/ai17hub-landing-page`), legat prin git.
- **Production branch:** `cms-sandbox`. Build-ul de producție al proiectului primește etapa `preview` (din `CF_PAGES_BRANCH`), deci conține `/admin/`.
- **Preview-uri:** dezactivate complet (`preview_deployment_setting=none`). Un branch de preview poate declara în `wrangler.toml` legături spre alte resurse ale contului (R2, servicii, KV/D1, Workers AI), iar sandbox-ul nu are încă pagini care randează conținutul din editor, deci preview-urile n-au valoare acum; se reconsideră când apar colecțiile randate. Production se construiește doar din `cms-sandbox`. Secretul OAuth nu se pune în Preview, la niciun proiect.
- **Origine:** `https://ai17hub-cms.pages.dev` (exact, https, fără port, fără slash final). E singura origine pe care funcțiile `/api/cms/*` răspund (în afară de localhost, pentru dezvoltare).
- **Aliasul de branch** (`cms-sandbox.ai17hub-cms.pages.dev`) și URL-urile cu hash ale deployment-urilor dau 404 pe `/api/cms/*`, fiindcă originea se verifică exact. `/admin/` e însă accesibil și pe acele URL-uri; autentificarea nu merge acolo.
- **Secretul OAuth** stă doar în mediul **Production** al acestui proiect (vezi „Variabile și etapă”).
- **Fără indexare:** build-ul sandbox pune `X-Robots-Tag: noindex, nofollow` pe toate căile (bloc `/*` adăugat la sfârșitul lui `dist/_headers`, idempotent). `robots.txt` rămâne cel din `public/`: un `Disallow: /` ar împiedica crawler-ul să citească pagina, deci să vadă antetul `noindex`, iar URL-ul ar putea rămâne indexat fără conținut; de aceea doar antetul. Se face doar pe etapa `preview` (`scripts/cms-admin-integration.mjs`); `pnpm check:deploy` respinge un `dist` cu o linie de antet `X-Robots-Tag` în `_headers`, ca să nu ajungă în producție.
- **Formularul de contact nu funcționează pe sandbox** (nu are secrete Turnstile/Resend, iar originea e respinsă): `isSameOrigin` din `server/lead.js` acceptă doar domeniul de producție, localhost și `<subdomeniu>.ai17hub-landing-page.pages.dev`.
- **`guard-build`:** verificările legate de `main` nu se aplică (acolo branch-ul de producție e `cms-sandbox`); o valoare necunoscută în `PUBLIC_SITE_STAGE` oprește totuși build-ul.
- **Secretul și build-ul Production:** secretul OAuth e disponibil și la build-ul Production, deci în `cms-sandbox` nu se adaugă dependențe care nu sunt deja în `main`.

## Stare la 12.12.2026

**Ce merge în sandbox** (sursele: PR #22, #24, #27 și testele automate; autentificarea în browser real: Chrome):

- `/admin/` se încarcă sub CSP-ul de pe `/admin/*`; autentificarea prin GitHub App în Chrome se încheie și editorul primește tokenul.
- Fluxul editorial: salvare → branch `cms/*` și PR spre `cms-sandbox` → check-uri → „Publish” = merge.
- Pe producție, `/admin` și `/api/cms/*` răspund 404.

**Limite cunoscute (deschise):**

1. **Safari/WebKit.** Popup-ul de autentificare rămâne deschis, iar editorul pe ecranul de login. Cauza: pagina de succes din `server/cms-oauth.js` cere `event.source === window.opener`, iar în WebKit `source` e popup-ul însuși. Reparația (handshake după `event.origin` și conținut) e îmbinată în `main` prin PR #28 (`280e9fc`). Verificarea în Safari real, pe HTTPS, pe sandbox, e în curs la proprietar și nu e încă confirmată: până atunci, Safari rămâne neverificat.
2. **Check-urile pe PR-urile create din editor.** Pe PR-ul de probă #29 (`cms/pages/proba-editor`), rulările apar în GitHub cu ~17 minute după commit (commit 16:38Z, rulări 16:55Z, 2.12), iar `ci` și `security` au eșuat. Dacă pornesc de la sine la fiecare salvare din Decap, și de ce au întârziat, nu s-a lămurit. Până atunci, un PR din editor nu trebuie considerat verificat fără să se vadă toate check-urile obligatorii.
3. **Validarea EN.** Decap nu validează câmpurile obligatorii din limba non-implicită (issue decap-cms #5112). Acoperită prin validarea proprie din editor (vezi „Validarea din editor”): verificată în cod și în browser, cu backend local și `test-repo`; neprobată pe sandbox cu GitHub real.
4. **Protecții pentru editori.** Controlul deploy-urilor pe branch e rezolvat prin proiectul Pages separat. Rămân de făcut înainte de orice editor cu drept de scriere (vezi „Protecții” și „Riscuri cunoscute”): restricția de actualizare pe branch-urile non-`cms/**`, regenerarea client secret-ului GitHub App la mutare (vezi „Mutarea pe proiectul `ai17hub-cms`”) și revocarea tokenurilor de utilizator emise în teste.
5. **PR-ul de probă #29** e deschis și trebuie închis fără merge.

## Mutarea pe proiectul `ai17hub-cms` (o singură dată)

Ordinea contează; nimeni nu depinde de editorul vechi, deci nu e nevoie de o fereastră de coexistență. Secretul OAuth nu se pune în Preview, la niciun proiect.

1. Proiectul `ai17hub-cms` e creat și construit din `cms-sandbox` (preview-uri dezactivate, fără secrete în Preview).
2. (proprietarul) În GitHub App: se adaugă callback-ul nou `https://ai17hub-cms.pages.dev/api/cms/callback` și se generează un client secret nou (cel vechi rămâne valid până la pasul 7). Valoarea nouă o păstrează proprietarul în managerul lui de secrete (`secret set ai17hub-cms GITHUB_OAUTH_CLIENT_SECRET`).
3. Secretul nou se pune în Production al `ai17hub-cms`. Comanda se rulează dintr-un director fără `wrangler.toml`, cu wrangler fixat la o versiune (niciodată nefixat), cu valoarea citită într-o variabilă și verificată ca nevidă, nu ca argument:

   ```sh
   cd "$(mktemp -d)"
   read -rs v   # lipește valoarea, apoi Enter
   if [ -n "$v" ]; then
     printf %s "$v" | WRANGLER_SEND_METRICS=false npx --yes wrangler@4.171.0 pages secret put GITHUB_OAUTH_CLIENT_SECRET --project-name ai17hub-cms --env production
   else
     echo 'valoare goală'
   fi
   unset v
   ```

4. Imediat după pasul 3, pe `ai17hub-landing-page`:
   - se șterge din Preview (dashboard sau API, `env_vars` cu valoarea `null`, într-un PATCH separat, apoi un GET de verificare) doar `GITHUB_OAUTH_CLIENT_SECRET` (și din Production, dacă apare acolo); `GITHUB_OAUTH_CLIENT_ID` vine din `wrangler.toml` și dispare din Preview odată cu pasul 5;
   - preview-urile se limitează printr-o listă de permisiuni, nu prin excluderi: `preview_deployment_setting: "custom"` (în dashboard: „Preview branch: Custom branches”), împreună cu `preview_branch_includes: ["feat/*","fix/*","docs/*","chore/*","test/*","refactor/*","perf/*","style/*","ci/*"]`, `preview_branch_excludes: []`, trimițând întreaga configurație existentă `source.config` (nimic nu se resetează prin omisiune). Un GET de după verifică: `source.config.preview_deployment_setting == "custom"` și lista trimisă. Motiv: doar branch-urile de dezvoltare primesc preview; branch-urile editorului și ale dependențelor nu. Branch-urile cu alte prefixe nu primesc preview pe proiectul vechi, intenționat.
5. PR-ul cu schimbarea se îmbină în `main`, apoi `main` se sincronizează în `cms-sandbox` (PR); asta construiește `ai17hub-cms` cu codul nou și cu secretul.
6. Probe: comenzile din „Verificare după deploy” și un login real în `/admin/` pe noua origine (inclusiv Safari).
7. (proprietarul) În GitHub App: se șterg client secret-ul vechi și callback-ul vechi.
8. (proprietarul) Se revocă tokenurile de utilizator emise înainte: „Revoke all user tokens”, dacă App-ul îl are; altfel Settings → Applications → Authorized GitHub Apps → revocare per cont de test.

Până sunt bifați pașii 4 și 7–8, descrierea proiectului vechi („fără editor, fără secrete OAuth”) e o stare-țintă, nu un fapt împlinit.

## Variabile și etapă

Cu `pages_build_output_dir` în `wrangler.toml`, fișierul e sursa de adevăr: variabilele plain din dashboard (`PUBLIC_SITE_STAGE`, `GITHUB_OAUTH_CLIENT_ID`) nu ajung la build și nu se mai iau în seamă. De aceea etapa nu depinde de ele.

**Etapa de build** (`resolveStage` din `src/lib/site-stage.js`):

1. `PUBLIC_SITE_STAGE` explicit și nevid are prioritate: `production` sau `preview`; orice altă valoare oprește build-ul (fără a afișa valoarea).
2. Altfel, `CF_PAGES_BRANCH === 'cms-sandbox'` (comparație exactă) => `preview`.
3. Altfel => `production`.

**Check-ul „Cloudflare Pages” pe `main`.** `pnpm build` rulează întâi `scripts/guard-build.mjs`. O valoare necunoscută în `PUBLIC_SITE_STAGE` oprește build-ul oriunde rulează garda (`resolveStage` aruncă). Pe build-ul de producție al Cloudflare Pages (`CF_PAGES=1` și `CF_PAGES_BRANCH=main`), garda oprește build-ul și când etapa rezolvată nu e `production`, sau când `PUBLIC_TURNSTILE_SITE_KEY` lipsește ori e cheia de test (detalii în README, „Build pe Cloudflare Pages”). Regulă de citire: un roșu intenționat are jurnalul build-ului oprit la o linie `guard-build: …`; dacă jurnalul se oprește în altă parte, eșecul e de altă natură. Garda există tocmai ca acel build să pice în loc să livreze o variantă greșită; un check „Cloudflare Pages” roșu pe commit-urile din `main` ale proiectului legat de git poate deci fi intenționat. Domeniul nu se publică din acest proiect, ci manual, pe proiectul `ai17hub`, până la mutarea din [ADR 0008](adr/0008-publicare-ci-securitate.md). Pe `ai17hub-cms` garda nu face nimic: branch-ul de producție al proiectului e `cms-sandbox`, deci `CF_PAGES_BRANCH` nu e `main`. Din cod nu se poate confirma care condiție a oprit un build anume (asta se vede în jurnalul build-ului din Cloudflare).

**Runtime** (funcțiile `/api/cms/*`): nu citesc nicio variabilă de etapă. Răspund doar dacă originea cererii (din `request.url`) e exact `https://ai17hub-cms.pages.dev` (sau localhost / 127.0.0.1, pentru dezvoltare) ȘI există `GITHUB_OAUTH_CLIENT_ID` și `GITHUB_OAUTH_CLIENT_SECRET` nevide. Altfel 404, identic indiferent de cauză. Asta vale pentru `auth`, `callback` și `rewrite`.

| Variabilă | Unde | Rol |
|---|---|---|
| `GITHUB_OAUTH_CLIENT_ID` | public, în `wrangler.toml`, `[vars]` (nu și în `[env.preview.vars]`) | client id al GitHub App `ai17-cms-test` |
| `GITHUB_OAUTH_CLIENT_SECRET` | secret pe Pages, DOAR în mediul Production al proiectului `ai17hub-cms`; nu în repo | client secret al GitHub App |
| `PUBLIC_SITE_STAGE` | opțional | suprascriere explicită a etapei, de ex. la build local |

`[env.preview.vars]` repetă doar `LEAD_NOTIFY_TO` și `LEAD_FROM` (Pages nu moștenește `[vars]`); preview-urile nu primesc nimic legat de OAuth (verificat în `tests/cms-oauth.test.mjs`).

**Regulă:** secretul OAuth nu se pune niciodată în mediul Preview și nici pe alt proiect Pages (`ai17hub`, `ai17hub-landing-page`). Se pune cu comanda din pasul 3 al secțiunii „Mutarea pe proiectul `ai17hub-cms`” (valoarea pe stdin, nu ca argument). După schimbarea secretului e nevoie de un deployment nou al branch-ului `cms-sandbox`, ca Functions să-l vadă.

Local, ambele variabile OAuth se pun în `.dev.vars`. Secretele nu se comit; `.env.example` listează doar numele.

## Build local

```sh
PUBLIC_SITE_STAGE=preview PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA pnpm build
```

Rezultatul e în `dist/` (cu `dist/admin/`); se servește cu orice server static. Un server simplu nu aplică `_headers`, deci nici CSP-ul din `public/_headers`.

### Backend local (temporar)

Pentru editare fără GitHub, cu `decap-server`:

1. Într-o **copie locală** a `cms/admin/config.yml` (necomisă) adaugă `local_backend: true`.
2. Pornește proxy-ul fără a adăuga dependențe: `pnpm dlx decap-server@3.11.6` (versiune fixată; ascultă pe `http://localhost:8081`).
   `decap-server` oferă doar `publish_mode: simple` (răspunde `"publish_modes":["simple"]`); în copia locală a config-ului pune `publish_mode: simple`. Fluxul „Salvează” (editorial workflow) se poate proba cu `backend: { name: test-repo }`, în memorie.
3. Servește `dist/` **fără** `_headers`: CSP-ul actual al `/admin/*` nu permite `http://localhost:8081`.

Nu comite `local_backend: true`: un test din `tests/cms-config.test.mjs` pică dacă apare în config.

## Fluxul editorial

1. Editorul se autentifică în `/admin/` (GitHub App).
2. Salvează → Decap creează branch-ul `cms/*` și un PR spre `cms-sandbox`.
3. CI rulează porțile (secrete, semgrep, dependențe, teste, build, validare zod).
4. „Publish” = merge, doar cu check-urile verzi.

### Validarea din editor

Decap nu validează câmpurile obligatorii din limba non-implicită (EN) și nici `pattern` pe `description` (widget custom `ai-text`); aplică totuși `pattern` pe `slug` EN (widget string, valoare nevidă), cu eroare inline (issue decap-cms #5112). Fără o verificare proprie, o pagină EN fără `description` se salvează și cade abia la build, cu eroarea schemei zod.

- **Ce face:** `cms/admin/validare.js` înregistrează un listener `preSave` (`CMS.registerEventListener`). Decap îl rulează în `backend.persistEntry`, înaintea oricărei scrieri, atât la „Salvează” din fluxul editorial, cât și la publicare directă; o excepție oprește salvarea, iar mesajul apare în notificarea de eroare. Se verifică, în **ambele** limbi, câmpurile obligatorii `slug`, `title`, `description` și `body` (un câmp gol sau doar cu spații e lipsă; abatere intenționată: schema zod acceptă o valoare din spații, editorul nu, deci e mai strict), plus `pattern`-ul lui `slug` și limita de 1–300 de caractere a lui `description`. `image` și `noindex` rămân opționale.
- **Mesajul:** `A eșuat persistarea intrării: <Câmp> — <LIMBĂ>: <motiv>`, cu toate problemele în același mesaj, separate prin „;”. Exemplu: `A eșuat persistarea intrării: Descriere (SEO) — EN: câmp obligatoriu`. Prefixul vine din Decap.
- **Coerența:** regulile din `validare.js` copiază etichetele și `pattern`-urile din `config.yml`; `tests/cms-validare.test.mjs` verifică paritatea cu `config.yml` și cu schema zod `pages` (aceleași câmpuri obligatorii, aceleași verdicte pe valori-limită, cu excepția valorilor din spații, vezi mai sus). O colecție nouă în editor cere reguli noi în `validare.js` (fără ele, nu se validează nimic pe colecția respectivă).
- **Fără build:** `tests/content-files.test.mjs` validează frontmatter-ul tuturor fișierelor din `src/content/**` (scheme zod, perechea ro/en, slug-uri) și, la eșec, numește fișierul, limba și câmpul. Rulează în `node --test tests/*.test.mjs`, deci un PR din editor cu un câmp lipsă pică într-un singur test cu cauza clară.
- **La upgrade de Decap:** `tests/cms-validare.test.mjs` verifică în bundle-ul real (`node_modules/decap-cms/dist/decap-cms.js`) că `preSave` e eveniment permis și că `persistEntry` îl rulează înaintea scrierii; dacă forma se schimbă, testul pică cu trimitere aici. Reverifică atunci mecanismul (excepția din `preSave` oprește salvarea) cu o probă în browser. Dacă `registerEventListener` lipsește, `validare.js` scrie `console.error` și editorul rămâne fără validare.
- **Limită:** verificarea e în browser; nu apără împotriva unui commit făcut direct în repo. Acolo rămân testul de mai sus și build-ul.

### Protecții

- **Rulesete:** `main-shift-left` (pe `main`) și `cms-sandbox-shift-left` (pe `cms-sandbox`): PR obligatoriu, fără force-push, check-uri obligatorii. Ambele rulesete cer deja `content-guard` printre check-urile obligatorii (alături de `secrets`, `semgrep`, `semgrep-dist`, `dependencies`, `codeql`, `test`).
- **`content-guard`** (`.github/workflows/content-guard.yml`, `scripts/content-guard.mjs`): dacă autorul PR-ului nu e mentenant SAU branch-ul începe cu `cms/` SAU branch-ul se numește exact `cms-sandbox` (fără diferență între litere mari și mici; `cms-sandbox-x` nu intră aici), PR-ul poate atinge doar `src/content/**/*.md` și imagini `png`, `jpg`, `jpeg`, `webp`, `avif`, `gif` în `src/assets/uploads/**` (SVG exclus: poate conține script). Fiecare imagine nouă sau modificată are cel mult 5 MB (5 · 1024 · 1024 octeți; exact 5 MB trece, cu un octet în plus pică); mărimea se citește cu `git cat-file -s` pe blob-ul din diff, iar dacă nu se poate citi, garda pică. O redenumire apare ca ștergere plus adăugare, deci o imagine mare redenumită pică la fel. Fișierele șterse nu se măsoară. Astfel, și PR-ul de sincronizare `cms-sandbox` → `main` al mentenantului poate conține doar conținut. Restricția după nume se aplică oricum, indiferent de autor sau de fork (în `head.ref` e doar numele branch-ului, iar un autor care nu e mentenant e restricționat oricum). Garda rulează din branch-ul implicit (`main`), nu din baza PR-ului (verificat pe o rulare reală pentru un PR cu baza `cms-sandbox`: checkout `main`), deci regula se aplică PR-urilor spre `cms-sandbox` imediat după îmbinarea în `main`. Redenumirile se verifică pe ambele căi (veche și nouă). Se resping symlink-urile, submodulele, fișierele executabile, căile cu `../` și orice în `.github/**` sau în afara conținutului. Mentenanții `ciprix-yp` și `dependabot[bot]` pe branch-uri obișnuite trec fără restricție.
- **De ce `pull_request_target`:** workflow-ul și scriptul vin din branch-ul implicit (`main`), deci nu pot fi modificate în același PR (cu `pull_request` ar rula varianta din PR). Siguranță: doar `contents: read`, fără secrete, checkout-ul e al branch-ului implicit (`main`), codul PR-ului nu se execută niciodată (se citește doar cu `git diff`), iar valorile controlate de atacator trec doar prin `env:`.
- **De ce nu CODEOWNERS:** autorul unic nu își poate aproba propriile PR-uri, deci un review obligatoriu ar bloca însuși PR-urile mentenantului.
- **Limite cunoscute** (nu sunt rezolvate; unele cer configurare):
  - Garda decide după **autorul PR-ului**, nu după cine împinge commit-uri: un colaborator cu drept de scriere poate împinge cod pe branch-ul unui PR deschis de un mentenant (inclusiv `dependabot/*`) și garda trece. Atenuarea reală e de configurare: ruleset „Restrict updates” pe branch-urile care nu sunt `cms/**`, cu bypass doar pentru mentenant și Dependabot. Azi singurul colaborator e proprietarul. **Decizie de luat înainte de a adăuga un editor cu drept de scriere.**
  - Check-ul `content-guard` e potrivit după nume și `integration_id` 15368 (GitHub Actions): un workflow adăugat într-un PR de un colaborator cu scriere poate publica un job cu același nume. Aceeași slăbiciune o au toate check-urile obligatorii; controlul real e cine poate face merge.
  - Garda nu validează conținutul (HTML brut în markdown: **închis**, vezi mai jos); limita de 5 MB se aplică doar imaginilor din `src/assets/uploads/**` (fișierele `.md` nu au limită), fără limită agregată pe PR și fără limită în pixeli; restricția pe `cms/*` și `cms-sandbox` se face după numele branch-ului, nu după proveniență (mentenantul poate trimite același conținut sub alt nume de branch); un cont de mentenant compromis trece; repo-ul public face ciornele vizibile.
  - `base...head` folosește un singur merge-base (istoric criss-cross: caz exotic).
  - **Închis: HTML brut în markdown.** Procesorul markdown e `unified` (în Astro 7 implicit e Sätteri, care nu rulează pluginuri rehype), cu `remarkRehype.allowDangerousHtml: false`, fără Shiki și cu pluginurile rehype `rehypeMarkdownHeadingIds` (id-uri pe titluri) și, ultimul, `rehype-sanitize` (`src/lib/markdown-options.js`, schema în `src/lib/markdown-sanitize.js`). Etichete permise: `p br hr strong em del a ul ol li blockquote h2 h3 h4 table thead tbody tr th td img code pre sup`; fără `h1`, `script`, `style`, `iframe`, `input`, `details`; fără `class` și `style`; `href` doar `http`, `https`, `mailto`, `tel` sau adrese relative; `src` de imagine doar adrese relative (fără protocol; CSP `img-src 'self' data:` ar bloca oricum imaginile externe). Teste: `tests/markdown-sanitize.test.mjs` (schema, pipeline-ul real prin `createRenderer` ca în Astro, ordinea din config), `tests/content-files.test.mjs` (HTML brut și reguli de scriere în `src/content/**/*.md`, cu numele fișierului), `tests/set-html-allowlist.test.mjs` (`set:html` doar pe JSON) și scanarea `dist` din `tests/legal-build.mjs` (siguranță generală și id-uri unice pe pagină; nu dovedește singură sanitizarea).
  - **Id-uri de titluri: prefix `md-`.** Titlurile `##`–`####` primesc `id="md-<slug>"` (slug unic per document); `headings[].slug` din `render()` are același prefix. `id` nu e permis pe nicio altă etichetă, iar niciun id static din `src/**/*.astro` nu are voie să înceapă cu `md-` (test). Astfel un titlu „Aplica” nu poate suprascrie `#aplica` din pagină. Ancorele interne către titlurile din conținut se scriu deci `#md-<slug>` (ex. `[vezi mai jos](#md-aplica)`).
  - **Reguli de scriere pentru conținut** (verificate de `content-files`): fără HTML brut (nici autolink `<https://…>`: scrie `https://…` sau `[text](https://…)`), fără note de subsol `[^x]`, scheme de link cu litere mici (`https:`, `mailto:`, `tel:`), fără link sau imagine care începe cu `//` (adresa `//host` e oprită de `content-files` și de CSP, nu de schema de sanitizare), titluri de la `##` (H1 e titlul paginii), imagini doar din `src/assets/uploads/` (cale `../../assets/uploads/nume.jpg`). Imaginile de tip referință (`![a][ref]`) nu sunt verificate; schema le taie oricum dacă nu sunt relative.
  - **Regulă pentru paginile care randează markdown:**
    - doar `render(entry)` / `<Content />` din colecții; fără `set:html` sau `innerHTML` pe conținut; fără MDX;
    - frontmatter-ul (titluri, descrieri, rezumate) nu trece prin sanitizare: se afișează doar ca text (`{valoare}` în `.astro`);
    - mai multe intrări randate pe aceeași pagină pot da id-uri duplicate (`md-aplica` în două documente): se evită sau se prefixează la nivel de pagină;
    - orice relaxare a schemei, a CSP-ului (`img-src`) sau a `image.domains` cere review de securitate.
  - **Cache:** build-urile Cloudflare Pages pornesc curat, dar local `node_modules/.astro` poate păstra conținut randat cu pluginurile vechi; după o schimbare de plugin sau de schemă se șterge `node_modules/.astro` înainte de build.
- Probele de editor se fac cu un cont GitHub separat, colaborator cu drept de scriere (nu contul proprietarului).

## GitHub App

- Nume: `ai17-cms-test`.
- Callback: `https://ai17hub-cms.pages.dev/api/cms/callback`.
- La mutarea pe `ai17hub-cms`: client secret-ul se regenerează, noul se pune ca secret Production pe `ai17hub-cms`, iar cel vechi și callback-ul vechi se șterg din setările App-ului (pașii în „Mutarea pe proiectul `ai17hub-cms`”).
- Instalată doar pe repo-ul vizat. Permisiuni: `contents`, `pull_requests`, `issues` write; `statuses`, `checks`, `metadata` read.
- Scope-ul nu se trimite. Tokenul de utilizator expiră la 8 ore, după care editorul cere autentificare nouă; nu se stochează refresh token.

## Sandbox vs. producție

- Funcțiile `functions/api/cms/*` se publică și pe producție, dar răspund 404 (identic) pe orice origine în afară de cea a editorului (`ai17hub-cms.pages.dev`) / localhost și fără ambele credențiale OAuth. Nu depind de `PUBLIC_SITE_STAGE`.
- Paginile `preview` (Incubare, Spații) se construiesc pe `cms-sandbox` și pe preview-urile Pages (`AI17_DRAFT_PAGES`, vezi [ADR 0008](adr/0008-publicare-ci-securitate.md)); sandbox-ul CMS le conține deci, cu `noindex`, iar `check:deploy` pică pe el oricum.
- `scripts/guard-build.mjs` oprește build-ul de producție pe Pages (branch `main`) dacă etapa rezolvată nu e `production`; integrarea `cms-admin` pică dacă `dist/admin` apare într-un build de producție.
- Sandbox-ul e `noindex` prin antet (doar pe etapa `preview`); `robots.txt` și, pe producție, `_headers` rămân cele din `public/`.
- `pnpm check:deploy` oprește artefactul cu o linie de antet `X-Robots-Tag` în `_headers`, cu `dist/admin`, marcaje `decap-cms`, `/api/cms`, `ai-text`, `cms/admin`, un fișier `config.yml`, sau dacă etapa rezolvată din mediu nu e `production` (`PUBLIC_SITE_STAGE=preview`, valoare necunoscută sau `CF_PAGES_BRANCH=cms-sandbox`).

## Riscuri cunoscute

- Repo-ul e public: ciornele (branch-urile `cms/*`, PR-urile) sunt vizibile.
- Regula că mentenantul nu se autentifică în sandbox cu contul principal rămâne valabilă.
- `/admin/` există și pe aliasul de branch și pe URL-urile cu hash ale deployment-urilor lui `ai17hub-cms` (autentificarea dă 404 acolo, pentru că originea nu e cea permisă).
- `/admin/` există doar în build-urile branch-ului `cms-sandbox`, dar acolo e accesibil oricui cunoaște adresa, până apare Cloudflare Access (autentificarea GitHub e necesară doar pentru a salva).
- Tokenul GitHub al sesiunii stă în `localStorage` al editorului.
- Tokenul GitHub App are `contents: write` pe repo-ul care este și sursa producției: risc ridicat, de închis înainte de producție.
- Preview-urile proiectului `ai17hub-cms` sunt dezactivate, deci un branch `cms/*` împins de un editor nu rulează Functions și nu poate citi secretul. Dacă preview-urile se reactivează, mediul Preview trebuie să rămână fără secrete.
- Secretul OAuth e disponibil și la build-ul Production: în `cms-sandbox` nu se adaugă dependențe care nu sunt deja în `main`.
- Cloudflare Access pe `ai17hub-cms.pages.dev` rămâne cerut înainte de editori externi.
- `img-src` din CSP-ul `/admin/*` include `https://avatars.githubusercontent.com` (avatarul GitHub); paginile publice nu.
- Decap listează orice `*.md` din folderul colecției ca intrare; de aceea README-ul colecției `pages` stă în `src/content/README.md` (vezi ADR 0002).
- **Paginile Incubare și Spații** (`incubation-page`, `spaces-page`): câte o colecție `folder` cu frontmatter structurat, fără `body`, `slug` sau `noindex`, cu `create: false` și `delete: false`. Adresa vine din `src/i18n/routes.ts`, iar indexarea din starea rutei. Schema: `src/lib/page-schemas.ts`; `tests/cms-config.test.mjs` verifică recursiv că cheile, opțiunile `select`, limitele listelor și flagurile `i18n` din `config.yml` coincid cu schema zod.
- **`i18n` pe câmpuri imbricate** (verificat în sursa `decap-cms-core` 3.21, `decap-cms-widget-list` 3.7, `decap-cms-widget-object` 3.8): flagul nu se moștenește, deci fiecare câmp îl are (textele `true`, structura `duplicate`). În EN, câmpurile `duplicate` din obiecte sunt dezactivate și se copiază din RO. Elementele unei liste sunt randate fără flagurile de limbă: sunt editabile în ambele limbi, iar structura (id, preț, imagine, linkuri, număr de elemente) trebuie ținută la fel manual; paritatea o verifică `validateContent` (build și CI). Listele cu lungime fixă au `allow_add/allow_remove/allow_reorder: false`. Neprobat într-un editor real.
- Endpoint-ul `/api/cms/rewrite` este un stub (întoarce textul prefixat cu `[stub]`, fără cereri externe).

## Ce lipsește pentru producție

- Cloudflare Access pe `/admin/*` și `/api/cms/*`.
- Aplicația (GitHub App) în organizația clientului; acum este contul de test.
- Repo-ul și ruleset-ul clientului; actualizarea `base_url`, `repo` și `branch` din `cms/admin/config.yml`.
- Funcția AI reală: Access + validarea JWT + plafon de utilizare (ADR 0008).
- Teste cu editori reali.
- Politica pentru cheile de pagini cu slug diferit pe limbi (se creează manual, vezi ADR 0002).
- Decizia dacă `decap-cms` rămâne în `dependencies` sau se mută.

## Verificare după deploy

```sh
# Atenție: pe sandbox, /api/cms/auth răspunde doar la GET; un HEAD (`curl -I`) dă 405, deci se folosește GET cu antetele afișate.
# (Pe producție și pe alte origini răspunsul e 404, indiferent de metodă.)
# funcțiile OAuth active pe sandbox: 302 cu Location spre https://github.com/login/oauth/authorize
curl -s -o /dev/null -D - 'https://ai17hub-cms.pages.dev/api/cms/auth?provider=github' | grep -i -E '^(HTTP|location)'
# redirect_uri din Location trebuie să fie https://ai17hub-cms.pages.dev/api/cms/callback (url-encoded)
# pe producție, pe aliasul de branch al proiectului și pe proiectul de preview-uri de dezvoltare: 404
curl -s -o /dev/null -w '%{http_code}\n' 'https://ai17hub.ro/api/cms/auth?provider=github'
curl -s -o /dev/null -w '%{http_code}\n' 'https://cms-sandbox.ai17hub-cms.pages.dev/api/cms/auth?provider=github'
curl -s -o /dev/null -w '%{http_code}\n' 'https://ai17hub-landing-page.pages.dev/api/cms/auth?provider=github'
# editorul pe sandbox: 200
curl -s -o /dev/null -w '%{http_code}\n' https://ai17hub-cms.pages.dev/admin/
# CSP-ul editorului și o singură valoare COOP (same-origin-allow-popups)
curl -sI https://ai17hub-cms.pages.dev/admin/ | grep -i -E 'content-security-policy|cross-origin-opener'
# paginile publice ale sandbox-ului păstrează CSP-ul obișnuit
curl -sI https://ai17hub-cms.pages.dev/ | grep -i -E 'content-security-policy|cross-origin-opener'
# sandbox-ul nu se indexează: antet noindex (robots.txt rămâne cel public, ca antetul să fie citit)
curl -sI https://ai17hub-cms.pages.dev/ | grep -i 'x-robots-tag'
# pe producție, /admin/ trebuie să dea 404 și nicio linie X-Robots-Tag (așteptat: 0)
curl -s -o /dev/null -w '%{http_code}\n' https://ai17hub.ro/admin/
curl -sI https://ai17hub.ro/ | grep -ci x-robots-tag
```
