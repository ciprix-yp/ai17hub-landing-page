# Conținut editorial

Colecții: `pages`, `spaces`, `services`, `packages`, `partners`, `journal`, `incubatees`, `archive`, `incubation-page`, `spaces-page` (schemele: `src/lib/content-schemas.ts`, `src/lib/page-schemas.ts`).

- Un fișier pe limbă: `<cheie>.ro.md` și `<cheie>.en.md`. Cheia este numele fișierului fără sufixul de limbă; nu se scrie în frontmatter.
- Fiecare cheie există în ambele limbi, în aceeași colecție.
- Câmpuri comune: `slug` (kebab-case, fără diacritice, tradus), `title`, `description` (SEO, până la 300 de caractere).
- Dacă cheia coincide cu o cheie din `src/i18n/routes.ts` (în `pages`, `spaces`, `services`), `slug` este ultimul segment al rutei din hartă.
- Imaginile se pun în `src/assets/uploads/` și se referă relativ (`../../assets/uploads/<fișier>`).
- Validarea încrucișată: `validateContent` din `src/lib/content-validate.ts` (rulată de `getContent` din `src/lib/content.ts`).

## Colecțiile `incubation-page` și `spaces-page`

Textul paginilor Incubare și Spații (`incubation.{ro,en}.md`, `spaces.{ro,en}.md`). Cheia fișierului e cheia din `routes.ts` (`incubation`, `spaces`); nu există `slug` (adresa vine din hartă) și nici corp markdown: tot textul stă în frontmatter, în câmpuri structurate, afișate ca text escapat. Schema: `src/lib/page-schemas.ts`.

- Fără HTML (`<` urmat de literă), fără `[[` / `{{`. Placeholder-ul `[de completat]` / `[to be completed]` e permis cât ruta e `preview`; când ruta devine `live` într-o limbă, conținutul acelei limbi nu mai are voie să-l conțină și fiecare pachet trebuie să aibă `price`.
- Linkuri: `{ label, route, hash?, query? }`, cu `route` dintre cheile din `LINKABLE_ROUTES`, `hash` dintre `aplica|parter|supanta|mansarda`, `query` doar `subiect=vizita`. Nu există URL liber.
- Imagini (`media`): `asset` (randare din `src/assets/renders/`, vezi `src/lib/render-ids.js`) SAU `upload`, plus `kind` (`render` | `photo`), `taken` (`AAAA-LL`, doar la fotografii) și `alt` (10–200 de caractere). Legenda („Randare” / „Foto, luna AAAA”) se generează din `kind`/`taken`. La randări, `alt` începe cu „Randare:” (RO) sau „Rendering:” (EN).
- Prețurile sunt numere întregi, EUR pe lună, fără TVA (`price`, opțional `priceMax`); un preț absent înseamnă placeholder în tabel și fără `Offer` în JSON-LD. Spațiu nedespărțit între cifră și unitate: în YAML se scrie ` ` în șirurile cu ghilimele duble.
- Paritate RO/EN (verificată de `validateContent`): id-urile pachetelor și nivelurilor, `price`/`priceMax`, `asset`/`upload`/`kind`/`taken`, țintele linkurilor și numărul de elemente al listelor.
- Conținutul acestor pagini se validează și la build-ul de producție (`scripts/check-content.mjs`), chiar dacă rutele sunt `preview`.

## Colecția `pages`

Pagini de conținut, gestionate din editorul CMS (vezi `docs/cms.md`). Câmpuri: `slug`, `title`, `description`, `image` (opțional, Open Graph), `noindex` (implicit `false`).

README-ul colecției stă aici, nu în `src/content/pages/`: editorul listează orice fișier `*.md` din folderul colecției (și un README), ca intrare fantomă în colecția „Pagini”. Același lucru ar trebui aplicat oricărei colecții gestionate din CMS (restul colecțiilor își păstrează README-ul în folder până intră în editor). Folderul `pages/` rămâne în repo prin `.gitkeep`.
