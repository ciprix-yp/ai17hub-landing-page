# Arhitectura site-ului AI17 HUB

Arhitectura a fost propusă de expertul de arhitectură pe 02.12.2026. Deciziile detaliate sunt în `docs/adr/`; aici e imaginea de ansamblu.

## Stare la 12.12.2026

- **Live:** landing RO+EN, formular cu telefon opțional, pagina Evenimente (commit `7de76dd`).
- **În `main`, nepublicat ca pagini noi:** harta de rute, constructorii JSON-LD, colecțiile de conținut, jobul CI `test` și garda `content-guard`. În harta de rute sunt `live` doar Acasă, Evenimente, Confidențialitate, Cookies, Termeni (RO) și 404; Incubare și Spații sunt `preview` (se construiesc doar în preview-uri, vezi mai jos); restul sunt `planned`.
- **CMS:** Decap funcționează pe sandbox, în Chrome; limitele cunoscute (Safari, check-uri pe PR-urile din editor, validarea EN) sunt în [`cms.md`](cms.md).
- **Lead-uri:** doar pe email; D1 neactivat.
- **Publicare:** domeniul e încă pe proiectul Pages cu upload direct; mutarea pe proiectul legat de git (ADR 0008) nu s-a făcut.
- **Check-uri obligatorii pe PR-uri:** `secrets`, `semgrep`, `semgrep-dist`, `dependencies`, `codeql` (javascript-typescript și actions), `test`, `content-guard`.

## Decizii luate (02.12.2026) — Acceptat

- Site premium, ~23 de pagini, **tot în RO și EN**.
- Conținutul îl scrie echipa; echipa clientului îl revizuiește și îl editează ulterior, inclusiv evenimentele.
- Lead-urile intră în CRM-ul clientului (prin adaptorul CRM) și în nurturing (conversie, reactivare, reconversie).
- Conturile sunt pe numele clientului (MASSTUDIO SRL).
- Se captează lead-urile de pe WhatsApp.

## Diagrama

```mermaid
flowchart LR
    B[Browser] --> CF[Cloudflare Pages + Functions]
    CF -->|/api/forms/*, /api/hooks/whatsapp, /api/intake/events| D1[(D1, jurisdicție UE)]
    CF --> R2[(R2 UE, PDF-uri incubare)]
    D1 --> OB[outbox]
    OB --> M[CRM-ul clientului, prin adaptor]
    EV[Aplicația de evenimente<br/>evenimente.ai17hub.ro] -->|endpoint public, la build| BLD[Build site]
    EV -->|/api/intake/events| CF
    BLD --> CF
    WA[WhatsApp] -->|panou + cod de referință, apoi wa.me; ulterior hook BSP| CF
    CF -->|double opt-in| BR[Brevo, marketing]
    CF -->|tranzacțional| RS[Resend]
    B -.->|/p/*, fără cookie| PL[Plausible]
```

Notificarea la `office@` rămâne paralelă cu fluxul din outbox. n8n nu stă pe drumul critic.

## Principii

- Un singur repo, o hartă de rute unică (`src/i18n/routes.ts`); schema URL-urilor se îngheață înainte de prima pagină nouă.
- O singură intrare pentru lead-uri, cu mai multe surse, validată cu zod și cu pași comuni (Origin, limită de corp, honeypot, Turnstile sau semnătură, rate limit, idempotență).
- Consimțământul se înregistrează append-only; double opt-in înainte de orice marketing.
- Conținutul editorial trece prin Git (PR, CI, porți verzi); nimic confidențial în CMS (repo public).
- Se păstrează pipeline-ul formularului, gărzile de deploy, `_headers`, testele, fonturile.
- Fără pixeli de marketing în V1 (ar aduce banner de cookies).

## Harta de rute, JSON-LD și conținut

- **Harta de rute** `src/i18n/routes.ts`: cheie, adresa RO, adresa EN și starea per limbă (`live`, `preview` sau `planned`), cu `pathFor`, `alternatesFor` și `keyForPath` (statice înaintea celor dinamice). `isLive` e strict (doar `live`) și rămâne baza pentru navigare, subsol, comutatorul de limbă, hreflang și sitemap; `isBuilt(cheie, limbă, drafts)` și `builtRoutes(drafts)` adaugă rutele `preview` doar când build-ul are „drafts”. „Drafts” se rezolvă fail-closed în `resolveDraftPages` (`src/lib/site-stage.js`): `AI17_DRAFT_PAGES=0` oprește, `=1` pornește (interzis pe productia Pages, branch `main`), orice altă valoare oprește build-ul; fără variabilă, „drafts” e activ doar pe branch-ul `cms-sandbox` și pe preview-urile Pages (alt branch decât `main`), niciodată la build local sau pe `main`. `scripts/guard-build.mjs` și `scripts/check-deploy.mjs` pică la valori necunoscute, la flag pe `main`, la o pagină `preview` ajunsă în `dist/`, la marcajul `ai17-route-status` și la marcajele `[de completat]` / `[to be completed]` (`src/lib/placeholders.js`). `alternateUrl` folosește `alternatesFor` și întoarce `null` pentru 404, rute dinamice (perechile lor vin din conținut), limbă nepotrivită sau când vreuna din variante e `planned`. Adresele sunt înghețate printr-un snapshot în `tests/routes.test.mjs`; orice schimbare cere redirect 301. Paginile `planned` nu generează rute și nu intră în sitemap. Hreflang, comutatorul de limbă, sitemap-ul și rutele EN citesc din hartă.
- **JSON-LD**: constructorii din `src/lib/seo.ts`; datele de contact public vin din `src/lib/contact.ts`.
- **Colecțiile de conținut** (`src/content.config.ts`, `src/lib/content-schemas.ts`, `src/lib/content-validate.ts`, `src/lib/content.ts`): fișiere `<cheie>.ro.md` și `<cheie>.en.md`, cu `slug` în frontmatter; limba și cheia derivă din numele fișierului. Validatorul (chei în ambele limbi, slug-uri valide, unice și egale cu cele din hartă) rulează prin `getContent`. Imaginile stau în `src/assets/uploads/`.

## Etape

Toate estimările de mai jos sunt **estimare cu încredere scăzută, în zile-executant, fără timpul de conținut**.

| Etapă | Conținut | Estimare |
|---|---|---|
| 0 Fundația | spike-uri, CI, mutarea domeniului, harta de rute, colecțiile, D1/R2 UE | ~5–9 zile |
| 1 Lansarea site-ului complet | toate paginile RO+EN, Decap, formularele + PDF, outbox → CRM, double opt-in + nurturing de bun venit, analytics, politici, WhatsApp varianta C | ~20–35 zile |
| 1b | AI copywriter, secvențe complete, Google Business Profile | neestimat |
| 2 | reactivare, consimțământul din aplicația de evenimente → nurturing, locuri live, rapoarte, WhatsApp varianta A | neestimat |

## Spike-uri

- **ADR 0002 (CMS):** i18n `multiple_files` cu slug tradus; publish cu porți roșii; CSP pentru `/admin`; widget custom; sesiune scurtă de probă cu editorul.
- **ADR 0008 (publicare, CI):** mutarea domeniului pe proiectul Pages legat de git (probă pe subdomeniu); costul CPU al upload-ului de 15 MB în Functions.

## Arhiva din site (colecția `archive`)

Pagina `/evenimente/` are și o arhivă editorială, ținută în site, în colecția `archive` (`src/content/archive/`, fișiere `<cheie>.ro.md` / `.en.md`): premii câștigate, nominalizări și evenimente externe sau anterioare aplicației. Secțiunea „Premii și nominalizări” apare pe pagina Evenimente și (compact) pe pagina principală doar cât există intrări; premiile câștigate intră în `award` din JSON-LD.
Nu se suprapune cu aplicația de evenimente (ADR 0003) decât prin FOMO (24 mai 2026), care există acum în `archive` și, la importul arhivei celor trei evenimente trecute, și în aplicație; la Etapa 2 se decide unde rămâne și se deduplică. Rutele `events` / `event` rămân cele din ADR 0003; colecția are nume propriu (`archive`) tocmai ca să nu intre în conflict cu ele.

## Riscuri

- **Cost:** upload-ul de 15 MB poate depăși CPU-ul Functions pe planul gratuit; cost de evaluat în spike.
- **WhatsApp varianta A:** prin furnizor BSP, cost de evaluat; depinde de eligibilitatea coexistence în România.
- **Repo public:** ciornele editoriale sunt vizibile pe branch-uri publice.
- **Dependența de Etapa 2 a aplicației de evenimente** pentru calendarul live (până atunci: arhiva și newsletter).

## Întrebări deschise

- Eligibilitatea WhatsApp coexistence în România.
- Retenția dosarelor de incubare: de stabilit cu avocatul.
- Alternativele open source pentru nurturing și analytics (în cercetare).

## ADR-uri

| ADR | Titlu | Stare |
|---|---|---|
| [0001](adr/0001-repo-si-structura.md) | Repo și structură | Acceptat |
| [0002](adr/0002-cms.md) | CMS | Propus; spike făcut, sandbox funcțional în Chrome, defecte deschise (12.12) |
| [0003](adr/0003-evenimente.md) | Evenimente | Propus |
| [0004](adr/0004-lead-uri.md) | Lead-uri: o singură intrare, mai multe surse | Propus; telefon live, lead-uri doar pe email, D1 neactivat (12.12) |
| [0005](adr/0005-whatsapp.md) | WhatsApp | Acceptat pe direcție |
| [0006](adr/0006-nurturing.md) | Nurturing | Propus (alternativa open source în evaluare) |
| [0007](adr/0007-analytics.md) | Analytics | Propus (alternativa open source în evaluare) |
| [0008](adr/0008-publicare-ci-securitate.md) | Publicare, CI, securitate | Propus; spike de mutare nefăcut; `pull_request_target` doar pentru `content-guard` (12.12) |
