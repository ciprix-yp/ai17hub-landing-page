# Ghid: CMS (sandbox)

Decizia și rezultatele spike-ului: [ADR 0002](adr/0002-cms.md).

## Ce este

Editorul Decap CMS, într-un **sandbox**: există doar în build-urile cu `PUBLIC_SITE_STAGE=preview`, pe proiectul Pages `ai17hub-landing-page`. Nimic din el nu ajunge pe `ai17hub.ro`.

## Variabile

Doar în mediul **Preview** al proiectului Pages `ai17hub-landing-page`, setate prin dashboard sau API:

| Variabilă | Tip | Rol |
|---|---|---|
| `PUBLIC_SITE_STAGE=preview` | `plain_text` (build și runtime) | activează editorul și funcțiile `/api/cms/*` |
| `GITHUB_OAUTH_CLIENT_ID` | `plain_text` | client id al GitHub App |
| `GITHUB_OAUTH_CLIENT_SECRET` | `secret_text` | client secret al GitHub App |

`PUBLIC_SITE_STAGE` lipsește (sau `production`) pe Production. Secretele nu se comit; `.env.example` listează doar numele. O valoare necunoscută oprește build-ul.

Atenție: un `wrangler.toml` cu `pages_build_output_dir` poate bloca setarea din dashboard a variabilelor care nu sunt secrete. Verificarea reală este post-deploy (vezi „Verificare după deploy”). Dacă variabila de build nu ajunge, editorul lipsește din `dist/` și `/admin/` dă 404; fallback de verificat: setarea ei pe altă cale (API/CLI) sau un proiect Pages separat pentru sandbox.

## Build local

```sh
PUBLIC_SITE_STAGE=preview PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA pnpm build
```

Rezultatul e în `dist/` (cu `dist/admin/`); se servește cu orice server static. Un server simplu nu aplică `_headers`, deci nici CSP-ul din `public/_headers`.

### Backend local (temporar)

Pentru editare fără GitHub, cu `decap-server`:

1. Într-o **copie locală** a `cms/admin/config.yml` (necomisă) adaugă `local_backend: true`.
2. Pornește proxy-ul fără a adăuga dependențe: `pnpm dlx decap-server@3.11.6` (versiune fixată; ascultă pe `http://localhost:8081`).
3. Servește `dist/` **fără** `_headers`: CSP-ul actual al `/admin/*` nu permite `http://localhost:8081`.

Nu comite `local_backend: true`: un test din `tests/cms-config.test.mjs` pică dacă apare în config.

## Fluxul editorial

1. Editorul se autentifică în `/admin/` (GitHub App).
2. Salvează → Decap creează branch-ul `cms/*` și un PR spre `cms-sandbox`.
3. CI rulează porțile (secrete, semgrep, dependențe, teste, build, validare zod).
4. „Publish” = merge, doar cu check-urile verzi.

Protecții. **Acum:** pe `main` există doar rulesetul `main-shift-left` (0 aprobări obligatorii), fără CODEOWNERS. **Se adaugă:** ruleset pe `cms-sandbox` (se creează după primul merge): PR obligatoriu, check-ul `test`, fără force-push. **Lipsește și se propune:** CODEOWNERS + review obligatoriu pentru cod pe `main`; probele de editor cu un cont GitHub separat, colaborator cu drept de scriere (nu contul proprietarului).

## GitHub App

- Nume: `ai17-cms-test`.
- Callback: `https://cms-sandbox.ai17hub-landing-page.pages.dev/api/cms/callback`.
- Instalată doar pe repo-ul vizat. Permisiuni: `contents`, `pull_requests`, `issues` write; `statuses`, `checks`, `metadata` read.
- Scope-ul nu se trimite. Tokenul de utilizator expiră la 8 ore, după care editorul cere autentificare nouă; nu se stochează refresh token.

## Sandbox vs. producție

- Funcțiile `functions/api/cms/*` se publică și pe producție, dar răspund 404 fără `PUBLIC_SITE_STAGE=preview` (și fără credențiale sau pe o origine nepermisă).
- `scripts/guard-build.mjs` oprește build-ul de producție pe Pages dacă etapa nu e `production`; integrarea `cms-admin` pică dacă `dist/admin` apare într-un build de producție.
- `pnpm check:deploy` oprește artefactul cu `dist/admin`, marcaje `decap-cms`, `/api/cms`, `ai-text`, `cms/admin`, un fișier `config.yml` sau cu `PUBLIC_SITE_STAGE` setat altfel decât `production`.

## Riscuri cunoscute

- Repo-ul e public: ciornele (branch-urile `cms/*`, PR-urile) sunt vizibile.
- `/admin/` este accesibil pe orice host preview `*.ai17hub-landing-page.pages.dev`, până apare Cloudflare Access.
- Tokenul GitHub al sesiunii stă în `localStorage` al editorului.
- Tokenul GitHub App are `contents: write` pe repo-ul care este și sursa producției: risc ridicat, de închis înainte de producție.
- Proiectul Pages construiește preview pentru TOATE branch-urile (`preview_deployment_setting=all`, inclusiv `dependabot/*`): variabilele Preview, inclusiv secretul OAuth, ajung la build-ul și Functions ale oricărui branch. Recomandare: „Branch deployment controls” (doar `cms-sandbox`, `cms/*`) sau un proiect Pages separat pentru sandbox. **Decizie deschisă pentru proprietar, obligatorie înainte de producție.**
- `img-src` din CSP-ul `/admin/*` nu include `https://avatars.githubusercontent.com`: avatarul GitHub poate lipsi (doar cosmetic); se decide după probe.
- Decap listează orice `*.md` din folderul colecției ca intrare; de aceea README-ul colecției `pages` stă în `src/content/README.md` (vezi ADR 0002).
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
# funcțiile OAuth active pe sandbox: 302 spre github.com
curl -sI 'https://cms-sandbox.ai17hub-landing-page.pages.dev/api/cms/auth?provider=github'
# pe producție aceeași cale dă 404
curl -sI 'https://ai17hub.ro/api/cms/auth?provider=github'
# editorul pe sandbox: 200
curl -s -o /dev/null -w '%{http_code}\n' https://cms-sandbox.ai17hub-landing-page.pages.dev/admin/
# CSP-ul nou și o singură valoare COOP (same-origin-allow-popups)
curl -sI https://cms-sandbox.ai17hub-landing-page.pages.dev/admin/ | grep -i -E 'content-security-policy|cross-origin-opener'
# paginile publice păstrează CSP-ul vechi
curl -sI https://cms-sandbox.ai17hub-landing-page.pages.dev/ | grep -i -E 'content-security-policy|cross-origin-opener'
# pe un build de producție, /admin/ trebuie să dea 404
curl -s -o /dev/null -w '%{http_code}\n' https://ai17hub.ro/admin/
```
