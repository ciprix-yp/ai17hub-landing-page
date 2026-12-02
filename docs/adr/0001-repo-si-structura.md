# ADR 0001 — Repo și structură

**Stare:** Acceptat

## Context

Site-ul actual e o pagină de pre-lansare; ținta e ~23 de pagini în RO și EN. Perechile de rute legale sunt acum scrise de mână (`LEGAL_*`), iar meniul, comutatorul de limbă, hreflang și sitemap trebuie să rămână consecvente.

## Decizie

- Același repo.
- O hartă de rute unică, `src/i18n/routes.ts` (`{key, ro, en}`), folosită pentru meniu, comutatorul de limbă, hreflang + x-default, sitemap și breadcrumbs. Înlocuiește perechile `LEGAL_*` scrise de mână.
- Slug-uri traduse; textele de interfață rămân în `ro.json`/`en.json`, cu test de paritate.
- Conținutul editorial în Content Collections + zod, câte un fișier pe limbă (`x.ro.md`/`x.en.md`). Colecții: pages, spaces, services, packages, partners, journal, incubatees.
- Flag EN per pagină.
- JSON-LD în `src/lib/seo.ts` (Organization/LocalBusiness cu `@id`, BreadcrumbList, Service, Event).
- Se păstrează pipeline-ul formularului, gărzile de deploy, `_headers`, testele, fonturile.

## Alternative respinse

Anexa arhitecturii nu enumeră alternative respinse pentru acest ADR.

## Consecințe

- Schema URL-urilor se îngheață înainte de prima pagină nouă; schimbările ulterioare cer redirecturi 301.
