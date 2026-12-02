# ADR 0004 — Lead-uri: o singură intrare cu mai multe surse

**Stare:** Propus. Depinde de confirmările din „Întrebări deschise” (monday CRM sau work management; acces de administrator) și de spike-ul de cost pentru upload-ul de 15 MB (ADR 0008).

## Context

Lead-urile vin din mai multe surse (formulare, WhatsApp, aplicația de evenimente, introducere manuală) și trebuie să ajungă în CRM-ul clientului (monday, regiunea UE) și în nurturing, cu consimțământ dovedibil.

## Decizie

- Rute exacte: `/api/forms/{contact|incubation|partner|lab|newsletter|venue|whatsapp}`, `/api/hooks/whatsapp`, `/api/intake/events`. Pași comuni: Origin, limită de corp, honeypot, Turnstile (sau semnătură pentru hook-uri), rate limit, idempotență.
- D1 în jurisdicția UE:
  - `contacts`;
  - `contact_points` (email | telefon E.164, UNIQUE kind+value);
  - `leads` (source: site_form | whatsapp | events_app | manual; channel_detail, interest, lang, utm, payload validat zod, UNIQUE(source, external_ref));
  - `consent_events` append-only (channel, lawful_basis, policy_version, hash text, limbă, moment);
  - `outbox`.
- Dedup pe email ȘI telefon; conflict ⇒ marcaj „posibil duplicat”, fără unire automată.
- Din outbox direct în monday (GraphQL; dedup pe coloana „ID site”; backoff până la 72 h; alertă). n8n NU stă pe drumul critic.
- Notificarea la `office@` rămâne paralelă. Dacă D1 cade: notificare sincronă, ca azi.
- PDF-uri pentru incubare: R2 UE privat, doar PDF verificat după semnătură, 10 MB / 5 MB, sincronizat în monday și șters din R2 la 30 de zile, niciodată atașat la email.
- Double opt-in cu token propriu (HMAC, 7 zile) înainte de orice marketing.

## Alternative respinse

Anexa arhitecturii nu enumeră alternative respinse pentru acest ADR (n8n este scos de pe drumul critic, nu respins ca instrument).

## Consecințe

- Abatere asumată: D1 (SQLite), nu Postgres; reversibilă (export mic).
- Retenția dosarelor de incubare este întrebare deschisă (propunere 6 luni, la avocat).
- Upload-ul de 15 MB poate depăși CPU-ul Functions pe planul gratuit (Workers Paid, estimare ~5 USD/lună, de verificat în spike).
