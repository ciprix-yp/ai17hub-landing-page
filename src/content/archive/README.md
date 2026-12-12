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

## Ordine, poze portret, actualizări

- **Ordinea la aceeași dată**: premiu înaintea nominalizării (apoi eveniment), apoi după cheia fișierului, crescător (`sortArchive`). Ca două intrări de aceeași dată să aibă o ordine voită, cheia poartă un prefix numeric: `romanian-awards-2026-1-office-mixed-use`, `romanian-awards-2026-2-impact-award`.
- **Poză portret singură**: când o intrare are exact o poză și aceasta e mai înaltă decât lată (`height > width` în metadatele imaginii), `ArchiveCard` o randează la raport 3:4, fără decupare, lată de cel mult 384 px (`sm:max-w-sm`; sub 640 px lățimea cardului). Orice altă situație (o poză peisaj, 2–5 poze, set mixt) rămâne pe grila 4:3. Imaginea trebuie să aibă raportul apropiat de 3:4 ca să nu fie tăiată.
- **SHARE Architecture Awards 2026 (`share-awards-2026`)**: intrarea e scrisă la prezent/viitor („finalist”, „câștigătorii se anunță”). După ceremonia din 4 decembrie 2026 (Royal Academy of Arts, Londra) se actualizează împreună: cele două fișiere ale intrării (`kind` devine `award` doar dacă proiectul câștigă; altfel textul se rescrie la trecut), `public/llms.txt` (linia paginii Evenimente) și testul pe conținutul real din `tests/awards-presence-build.mjs` („conținut real: …”). `Organization.award` din JSON-LD cuprinde doar intrările `award`.
