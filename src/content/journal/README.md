# journal

Articole. Câmpuri: `slug`, `title`, `description`, `date` (ISO, AAAA-LL-ZZ), `category`, `image` (opțional).

Fișiere: `<slug>.ro.md` și `<slug>.en.md` (cheia = slug-ul, același în ambele limbi pentru perechea hreflang din sitemap). Lista `/jurnal/` și articolele `/jurnal/{slug}/` (EN: `/en/journal/…`) se generează din colecție, cele mai noi primele. `<title>` și subiectul `about` din JSON-LD ale unui articol, când diferă de `title`, stau în `src/lib/journal.ts` (`JOURNAL_SEO`). Corpul markdown se randează cu linkurile externe în filă nouă (`src/lib/external-links.ts`).
