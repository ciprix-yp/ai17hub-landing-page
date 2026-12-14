# ADR 0008 — Publicare, CI, securitate

**Stare (12.12.2026):** Propus. Spike-ul de mutare a domeniului nu s-a făcut: domeniul rămâne pe proiectul Pages cu upload direct, iar un merge în `main` nu îl publică. Job-ul CI `test` și garda `content-guard` există și sunt check-uri obligatorii pe `main` și pe `cms-sandbox`.

## Context

Domeniul `ai17hub.ro` se publică acum manual pe proiectul Pages `ai17hub`, fără integrarea Git. Site-ul complet cere publicare prin git, CI și porți de securitate.

Proiectele Pages ale repo-ului: `ai17hub` (domeniul public, upload direct), `ai17hub-landing-page` (preview-uri de dezvoltare, legat de git; după mutarea editorului, fără editor și fără secrete OAuth) și `ai17hub-cms` (editorul CMS, production branch `cms-sandbox`; vezi `docs/cms.md`).

## Decizie

- Domeniul mutat pe proiectul Pages legat de git (probă pe subdomeniu, `ai17hub` păstrat 30 de zile ca rollback).
- Job de test obligatoriu, preview pe PR protejat cu Access, smoke după deploy, rollback din Pages + `git revert`.
- Niciun secret configurat de noi în GitHub Actions (acțiunile primesc doar tokenul implicit, cu permisiuni minime: citire, plus `security-events: write` doar pe jobul CodeQL). Singurul workflow cu `pull_request_target` este `content-guard.yml` (vezi ADR 0002); GitHub restricționează implicit acest eveniment pe repo-urile publice (din 2.12.2026), deci politica Actions a repo-ului îl permite doar pentru `content-guard` și trebuie refăcută dacă repo-ul se mută. `ci.yml` rulează pe `pull_request` și pe push în `main` (și `workflow_dispatch`).
- CSP pe zone:
  - public: `'self'` + Turnstile;
  - harta ca imagine statică + link OSM;
  - Calendly ca link (fără embed);
  - video găzduit de noi;
  - `/admin/*` cu CSP separat, în spatele Access.
- Funcția AI: Access + validarea JWT în cod + plafon zilnic + limită de cheltuieli.
- Rate limit atât în WAF, cât și în aplicație (pages.dev ocolește WAF-ul).

## Alternative respinse

Anexa arhitecturii nu enumeră alternative respinse pentru acest ADR.

## Consecințe

- Proiectul vechi `ai17hub` rămâne 30 de zile ca rollback.
- Fără embed-uri terțe (hartă, Calendly) pe zona publică.
- **Pagini `preview` (în lucru).** O rută din `src/i18n/routes.ts` poate avea starea `preview`: pagina există doar în preview-uri, niciodată în producție. Se generează numai când `resolveDraftPages` (`src/lib/site-stage.js`) e adevărat, fail-closed: `AI17_DRAFT_PAGES=1` o pornește (interzis pe producția Pages, branch `main`), `=0` o oprește, orice altă valoare oprește build-ul; fără variabilă, e activă pe branch-ul `cms-sandbox` și pe preview-urile Pages (alt branch decât `main`), dar nu la build local fără flag și nu pe `main`. Pagina primește `noindex` și marcajul `ai17-route-status` din layout (după starea rutei), iese din sitemap, iar un dist cu drafts primește `X-Robots-Tag: noindex` în `_headers`. Paginile `live` nu trimit spre ele (navigare, subsol, comutator de limbă, hreflang și sitemap citesc doar rutele `live`). Procedura de publicare (build local fără `CF_*` și fără flag, apoi `pnpm check:deploy`) nu le conține: `check:deploy` pică dacă `AI17_DRAFT_PAGES` e setat, dacă mediul activează drafts, dacă `dist/` are pagina unei rute ne-`live`, marcajul `ai17-route-status` sau textele `[de completat]` / `[to be completed]`. Verificare automată: `tests/drafts-build.mjs`.
- **Promovarea unei pagini `preview` în `live`:** (1) conținutul final, fără `[de completat]` / `[to be completed]`; (2) în `routes.ts` schimbi `preview(...)` în `live(...)` pentru ambele limbi; (3) actualizezi snapshot-ul din `tests/routes.test.mjs` (și, dacă e cazul, lista din `docs/arhitectura.md`) și lași fișierul propriu al rutei (`src/pages/<adresa>/[...p].astro`, câte unul pe limbă; testul de rute îl cere) sau, dacă pagina trece la catch-all, o muți în `[...slug].astro` (în `en/[...slug].astro` scoți și cheia din `DEDICATED_KEYS`); (4) adaugi linkurile din navigare, subsol și `public/llms.txt`; (5) rulezi testul de placeholder, `tests/drafts-build.mjs` și `check:deploy`.

## Spike necesar

Mutarea domeniului pe proiectul legat de git (probă pe subdomeniu) și costul CPU al upload-ului de 15 MB în Functions (cost de evaluat).
