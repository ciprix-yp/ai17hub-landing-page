# archive

Arhiva paginii „Evenimente”: evenimente trecute și premii (tipul `nomination` există în schemă, dar nu e folosit acum). Numele colecției nu se suprapune cu `event`/`events` din harta de rute (rezervate evenimentelor din aplicația de evenimente, ADR 0003).

Câmpuri: `slug`, `title`, `description` (SEO, până la 300 de caractere) și:

- `kind`: `event` | `award` | `nomination`, identic în ambele limbi. `award` = premiu câștigat; `nomination` = doar nominalizare. Nu există câmp `won` (e respins).
- `date`: ISO `AAAA-LL-ZZ`, o zi reală, fără oră sau fus orar, identică în ambele limbi. În YAML se scrie între ghilimele.
- `place`: locul (până la 120 de caractere).
- `summary`: 2–3 rânduri (40–400 de caractere).
- `organizer`: opțional. Se omite dacă sursa nu-l are; nu se inventează.
- `url`: opțional, doar `https`.
- `article`: opțional, slug-ul unui articol din Jurnal (`src/content/journal`). Cardul afișează linkul „Citește despre premiu în Jurnal →” spre articol. Build-ul pică dacă articolul nu există în `journal`, în aceeași limbă; valoarea trebuie să fie identică în RO și EN.
- `photos`: 0–5 elemente `{ image, alt }`. `image` = cale relativă (`../../assets/uploads/<fișier>`); `alt` obligatoriu, minim 10 caractere, descriptiv (nu „imagine”, „foto 1”, nume de fișier).

`kind`, `date`, `article` și lista fotografiilor trebuie să fie identice în RO și EN: o diferență oprește build-ul (`scripts/check-content.mjs`, `getContent`).

Garda de la build: orice text gol sau placeholder (`TBD`, `TODO`, „în curând”, `coming soon`, `lorem`, `placeholder`, „de completat”, doar spații, „-” sau „...”) pică validarea. Nu se adaugă fișiere „draft” sau intrări pregătite: o intrare apare doar când are conținut real.

Funcțiile de sortare, împărțire, `awardsForJsonLd` și formatarea datei: `src/lib/archive.ts`.

## Ordine, poze portret, actualizări

- **Ordinea la aceeași dată**: premiu înaintea nominalizării (apoi eveniment), apoi după cheia fișierului, crescător (`sortArchive`). Ca două intrări de aceeași dată să aibă o ordine voită, cheia poartă un prefix numeric: `romanian-awards-2026-1-office-mixed-use`, `romanian-awards-2026-2-impact-award`.
- **Poză portret singură**: când o intrare are exact o poză și aceasta e mai înaltă decât lată (`height > width` în metadatele imaginii), `ArchiveCard` o randează la raport 3:4, fără decupare, lată de cel mult 384 px (`sm:max-w-sm`; sub 640 px lățimea cardului). Orice altă situație (o poză peisaj, 2–5 poze, set mixt) rămâne pe grila 4:3. Imaginea trebuie să aibă raportul apropiat de 3:4 ca să nu fie tăiată.
- **SHARE Architecture Awards 2026 (`share-awards-2026`)**: premiu câștigat (`kind: award`), categoria „Office, Civic and Community, Commercial and Production”, secțiunea „Ready to Build”, anunțat pe 4 decembrie 2026 la Royal Academy of Arts, Londra. Intrarea are poza principală a articolului din Jurnal, linkul oficial `…/winners-2026/` și `article` spre articolul „Avram Iancu 17 HUB, câștigător la SHARE Architecture Awards 2026”. Când se schimbă, se actualizează împreună: cele două fișiere ale intrării, `public/llms.txt` (linia paginii Evenimente) și testul pe conținutul real din `tests/awards-presence-build.mjs` („conținut real: …”). `Organization.award` din JSON-LD cuprinde doar intrările `award`, deci și SHARE.
