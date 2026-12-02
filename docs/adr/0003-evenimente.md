# ADR 0003 — Evenimente

**Stare:** Propus. Depinde de Etapa 2 a aplicației de evenimente.

## Context

Evenimentele sunt gestionate de aplicația de evenimente (`evenimente.ai17hub.ro`). Site-ul trebuie să le afișeze; echipa clientului lucrează doar în adminul aplicației de evenimente.

## Decizie

- Sursa de adevăr = aplicația de evenimente. Echipa clientului lucrează doar în adminul ei.
- Site-ul citește la build un endpoint public cu listă albă de câmpuri (doar evenimentele publice), printr-un loader Astro cu zod.
- Rebuild prin deploy hook cu debounce + rebuild zilnic. Dacă endpoint-ul cade, build-ul pică (nu se publică un calendar gol).
- JSON-LD Event doar pentru evenimente fizice publice, cu `offers` spre înscrierea din aplicație.
- Înscrierea, biletul și check-in-ul rămân în aplicație.
- Arhiva celor 3 evenimente trecute se importă în aplicație.

## Alternative respinse

Anexa arhitecturii nu enumeră alternative respinse pentru acest ADR.

## Consecințe

- Dependență: Etapa 2 a aplicației de evenimente; până atunci pagina `/evenimente` pornește cu arhiva și newsletter.
- Un endpoint căzut oprește build-ul, în loc să publice un calendar gol.
- Site-ul ține separat colecția editorială `archive` (premii, nominalizări, evenimente externe sau trecute înainte de aplicație, ex. FOMO); se suprapune cu arhiva importată în aplicație doar la FOMO, care se deduplică la Etapa 2.
