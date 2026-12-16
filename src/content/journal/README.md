# journal

Articole. Câmpuri: `slug`, `title`, `description`, `date` (ISO, AAAA-LL-ZZ), `category`, plus, opțional, poza și galeria:

- `image`: poza principală (hero, raport 3:2, afișată sub titlu și în cardul din listă; devine și `og:image` și `BlogPosting.image`). Dacă există, `imageAlt` e obligatoriu.
- `imageAlt`: textul alternativ al pozei principale (min. 10 caractere, nu generic: „imagine”, „foto 1”, nume de fișier).
- `imageCaption`: legenda (figcaption) a pozei principale.
- `gallery`: listă `{ image, alt }`, 0–12 poze, afișată sub corpul articolului (cu `alt` real, ca la `archive.photos`).
- `credit`: creditul foto, un text real (fără placeholder), afișat sub galerie.

Imaginile stau în `src/assets/uploads/<articol>/` (JPEG, fără EXIF/GPS, latura lungă max. 2400 px) și se referă cu căi relative, ca la `archive`. Paritatea RO↔EN: `image` și lista `gallery` (căile, numărul și ordinea) trebuie să fie identice în ambele limbi, iar `scripts/check-content.mjs` oprește build-ul la orice diferență; diferă doar textele (`imageAlt`, `imageCaption`, `alt`, `credit`).

Fișiere: `<slug>.ro.md` și `<slug>.en.md` (cheia = slug-ul, același în ambele limbi pentru perechea hreflang din sitemap). Lista `/jurnal/` și articolele `/jurnal/{slug}/` (EN: `/en/journal/…`) se generează din colecție, cele mai noi primele. `<title>` și subiectul `about` din JSON-LD ale unui articol, când diferă de `title`, stau în `src/lib/journal.ts` (`JOURNAL_SEO`). Corpul markdown se randează cu linkurile externe în filă nouă (`src/lib/rehype-external-links.js`, rulează după `rehype-sanitize`, vezi `src/lib/markdown-options.js`). Colecția nu e definită în Decap (`cms/admin/config.yml`).
