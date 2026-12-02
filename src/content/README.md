# Conținut editorial

Colecții: `pages`, `spaces`, `services`, `packages`, `partners`, `journal`, `incubatees` (schemele: `src/lib/content-schemas.ts`).

- Un fișier pe limbă: `<cheie>.ro.md` și `<cheie>.en.md`. Cheia este numele fișierului fără sufixul de limbă; nu se scrie în frontmatter.
- Fiecare cheie există în ambele limbi, în aceeași colecție.
- Câmpuri comune: `slug` (kebab-case, fără diacritice, tradus), `title`, `description` (SEO, până la 300 de caractere).
- Dacă cheia coincide cu o cheie din `src/i18n/routes.ts` (în `pages`, `spaces`, `services`), `slug` este ultimul segment al rutei din hartă.
- Imaginile se pun în `src/assets/uploads/` și se referă relativ (`../../assets/uploads/<fișier>`).
- Validarea încrucișată: `validateContent` din `src/lib/content-validate.ts` (rulată de `getContent` din `src/lib/content.ts`).

## Colecția `pages`

Pagini de conținut, gestionate din editorul CMS (vezi `docs/cms.md`). Câmpuri: `slug`, `title`, `description`, `image` (opțional, Open Graph), `noindex` (implicit `false`).

README-ul colecției stă aici, nu în `src/content/pages/`: editorul listează orice fișier `*.md` din folderul colecției (și un README), ca intrare fantomă în colecția „Pagini”. Același lucru ar trebui aplicat oricărei colecții gestionate din CMS (restul colecțiilor își păstrează README-ul în folder până intră în editor). Folderul `pages/` rămâne în repo prin `.gitkeep`.

Notă de probă pentru content-guard (nu se face merge).
