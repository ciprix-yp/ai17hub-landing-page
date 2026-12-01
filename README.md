# AI17 HUB — Landing Page Pre-Lansare

**Stack**: Astro 7 · Tailwind 4 · GSAP · Lenis · Cloudflare Pages (Functions + D1 opțional) · Resend  
**Domeniu**: ai17hub.ro  
**Dev server**: http://localhost:4321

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
node --test tests/*.test.mjs

# 7. Înainte de deploy, în ordinea asta (aceeași cheie reală în env la ambele):
#    build cu cheia reală -> pnpm check:deploy -> deploy
secret run ai17hub-site -- pnpm build
secret run ai17hub-site -- pnpm check:deploy
```

`pnpm check:deploy` verifică artefactul, nu doar variabila: cade dacă `dist/_astro/*.js` conține
cheia de test Cloudflare sau nu conține valoarea din `PUBLIC_TURNSTILE_SITE_KEY` (nu afișează chei). Oprește și artefactul cu câmpuri `{{…}}` necompletate în vreun `.html`/`.js` din `dist/` și mediul cu `AI17_FIRM_TEST` sau `FIRM_*` (deploy manual: acolo `CF_PAGES` lipsește, iar `firm()` nu mai oprește build-ul). Cere și ca toate câmpurile din `src/lib/firm.js` să fie completate în fișier (fără override din mediu) și numește câmpurile goale.

---

## Formularul de contact

Formularul (`src/components/CaptureForm.astro`) trimite JSON la `POST /api/lead`
(Cloudflare Pages Function: `functions/api/lead.js`, logica în `server/lead.js`).
Serverul verifică hostul și Origin, honeypot-ul (`hp_x7`), validează câmpurile, verifică Cloudflare Turnstile
și trimite prin Resend o notificare către echipă (cu o singură reîncercare la timeout, eroare de rețea sau 5xx).
Corpul cererii poate avea `lang` (`"ro"` sau `"en"`, implicit `ro` dacă lipsește sau e `null`; orice altă valoare dă 400 `invalid` înainte de Turnstile): formularul de pe `/en/` trimite `en`, iar notificarea către echipă rămâne în română și adaugă rândul „Limba formularului”.
La lansare D1 e dezactivat (`LEADS_DB` comentat): **nu există rate limit în aplicație** (îl face regula WAF de mai jos)
și **nu se trimite confirmare către vizitator**; dacă notificarea cade, cererea eșuează (500) și formularul arată contactele.
Cu D1 activ se adaugă: rate limit per IP în aplicație (atomic; cheia e IPv4 sau prefixul IPv6 /64), jurnalul lead-urilor și
confirmarea către vizitator, doar din producție, doar pentru lead salvat, o dată la 24h pe același email normalizat
(litere mici, fără `+tag`, gmail fără puncte) și cel mult 30 pe oră în total.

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
- **WAF** (1 regulă, plan Free): expresia `http.request.uri.path eq "/api/lead"`, numărare per IP, 30 cereri / 10 s, acțiune Block 10 s.
  Fără D1 e singura limitare de volum.
- **Redirecturi** (Bulk Redirects): `www.ai17hub.ro` -> `ai17hub.ro` și `ai17hub-landing-page.pages.dev` -> `ai17hub.ro`.
- **Resend Free** = 100 emailuri/zi, se numără fiecare destinatar; verifică zilnic panoul. La depășire notificarea cade (500).

Variabile (nume în `.env.example`):

- build: `PUBLIC_TURNSTILE_SITE_KEY`
- runtime, secrete (dashboard sau `wrangler pages secret put`): `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`
- runtime, publice (în `wrangler.toml`, secțiunea `[vars]`): `LEAD_NOTIFY_TO`, `LEAD_FROM`

Numele proiectului Pages este `ai17hub-landing-page` (`wrangler.toml`). Cu un `wrangler.toml` care are
`pages_build_output_dir`, dashboard-ul Pages îl tratează ca sursă de adevăr pentru binding-uri:
jurnalul D1 (`LEADS_DB`, `migrations/0001_lead.sql`) trebuie declarat în `wrangler.toml` după
`wrangler d1 create`, nu doar în dashboard. Până atunci e dezactivat; pașii sunt în `wrangler.toml`.
Local: `.dev.vars` (nu se comite) sau `wrangler pages dev dist --binding TURNSTILE_SECRET_KEY=<cheie de test>`.

---

## Datele firmei și textele legale

- Denumirea, sediul, Reg. Com., CUI, capitalul, entitatea Zoho și data publicării se completează într-un singur loc: `src/lib/firm.js`.
- Pe Pages, build-ul de producție (`CF_PAGES=1` și branch `main`) pică dacă un câmp e gol și numește câmpurile lipsă; în orice alt build câmpul gol apare ca `{{NUME_CÂMP}}`.
- Nu scrie o formă juridică în `FIRMA_DENUMIRE` până nu vine CUI-ul clientului.
- `CONSENT_VERSION` din `server/lead.js` trebuie ținut în pas cu `DATA_PUBLICARII`: `confidentialitate-AAAA-LL-ZZ` (un test pică dacă diferă). `CONSENT_VERSION` este comun RO/EN: dacă se schimbă textul politicii în orice limbă, se urcă versiunea și `DATA_PUBLICARII`.
- Pentru teste, `AI17_FIRM_TEST=1` permite suprascrierea câmpurilor din `FIRM_<NUME_CÂMP>`; fără el, suprascrierile sunt ignorate.

## Build pe Cloudflare Pages (de setat de Ciprian)

`pnpm build` rulează întâi `scripts/guard-build.mjs`. Doar pe Cloudflare Pages, la producție
(`CF_PAGES=1` și `CF_PAGES_BRANCH=main`), build-ul pică dacă `PUBLIC_TURNSTILE_SITE_KEY` lipsește sau e cheia
de test. Local, în CI GitHub, pe preview și pe alte branch-uri nu face nimic.

De setat în dashboard: Pages -> proiectul `ai17hub-landing-page` -> Settings -> Variables and Secrets ->
variabila de **build** `PUBLIC_TURNSTILE_SITE_KEY` (cheia publică reală), la mediul **Production**.
(`[vars]` din `wrangler.toml` sunt variabile de runtime, nu de build.) Până o setezi, build-ul de producție
pică intenționat, iar site-ul vechi rămâne live.

---

## Versiunea engleză (`/en/`)

- Textele stau în `src/i18n/ro.json` și `src/i18n/en.json` (aceleași chei; testul `tests/i18n.test.mjs` verifică paritatea). Pagina `/en/` e aceeași pagină, cu `lang="en"`.
- Implicit engleza e **deschisă**. Pentru a o închide fără cod: setează `PUBLIC_EN_ENABLED=0` (la fel `false`, `off`, `no`) în variabilele de **build** Cloudflare Pages și redeploy.
- Închisă: nu se generează nicio pagină `/en/**`, dispar comutatorul de limbă, `hreflang="en"` și intrările `/en/` din sitemap; HTML-ul românesc rămâne cel de dinainte de EN.
- Deschisă, o valoare EN goală oprește build-ul și numește cheia.

---

## Deploy

Deploy-ul se face manual, cu `wrangler pages deploy dist`, doar cu acordul lui Ciprian
(după `pnpm build` și `pnpm check:deploy`).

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
│   ├── WhatsAppButton.astro   # Floating button → Anca Stebingăr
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

Butonul floating conectează direct la **Anca Patricița Stebingăr (+40 746 123 553)**  
cu mesaj predefinit:  
*"Bună! Sunt interesat/ă de AI17 HUB Constanța și aș vrea să aflu mai multe detalii despre proiect și posibilitățile de colaborare."*

Utilizatorul poate modifica mesajul înainte de trimitere.

---

## Faza 2 (după lansare)

- [ ] Conectare n8n webhook pentru email automat la fiecare lead
- [ ] Adăugare pagini complete (Incubare, Parteneri, Lab, Evenimente)
- [ ] Chatbot AI (după EU AI Act — Septembrie 2026)
