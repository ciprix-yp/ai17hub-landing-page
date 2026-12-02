# archive

Arhiva paginii „Evenimente”: evenimente trecute, premii, nominalizări. Numele colecției nu se suprapune cu `event`/`events` din harta de rute (rezervate evenimentelor din aplicația de evenimente, ADR 0003).

Câmpuri: `slug`, `title`, `description` (SEO, până la 300 de caractere) și:

- `kind`: `event` | `award` | `nomination`, identic în ambele limbi. `award` = premiu câștigat; `nomination` = doar nominalizare. Nu există câmp `won` (e respins).
- `date`: ISO `AAAA-LL-ZZ`, o zi reală, fără oră sau fus orar, identică în ambele limbi. În YAML se scrie între ghilimele.
- `place`: locul (până la 120 de caractere).
- `summary`: 2–3 rânduri (40–400 de caractere).
- `organizer`: opțional. Se omite dacă sursa nu-l are; nu se inventează.
- `url`: opțional, doar `https`.
- `photos`: 0–5 elemente `{ image, alt }`. `image` = cale relativă (`../../assets/uploads/<fișier>`); `alt` obligatoriu, minim 10 caractere, descriptiv (nu „imagine”, „foto 1”, nume de fișier).

`kind`, `date` și lista fotografiilor trebuie să fie identice în RO și EN: o diferență oprește build-ul (`scripts/check-content.mjs`, `getContent`).

Garda de la build: orice text gol sau placeholder (`TBD`, `TODO`, „în curând”, `coming soon`, `lorem`, `placeholder`, „de completat”, doar spații, „-” sau „...”) pică validarea. Nu se adaugă fișiere „draft” sau intrări pregătite: o intrare apare doar când are conținut real.

Funcțiile de sortare, împărțire, `awardsForJsonLd` și formatarea datei: `src/lib/archive.ts`.
