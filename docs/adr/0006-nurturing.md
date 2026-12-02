# ADR 0006 — Nurturing

**Stare:** Propus. Alternativa open source este în evaluare (cercetare în curs).

## Context

Decizia din 02.12.2026: lead-urile intră în nurturing (conversie, reactivare, reconversie), în RO și EN.

## Decizie

- Brevo pentru marketing (UE); Resend doar tranzacțional, pe cont AI17 separat.
- Contactele intră doar după double opt-in (vezi ADR 0004).
- Dezabonarea vine prin webhook → registru → monday.
- Secvențe: conversie per traseu, reactivare, reconversie, în RO și EN.

## Alternative respinse

Nicio alternativă respinsă încă; alternativa open source este în evaluare.

## Consecințe

- Nurturing-ul depinde de registrul de consimțământ din ADR 0004.
- Secvențele complete vin în Etapa 1b; la lansare (Etapa 1) există doar double opt-in și nurturing de bun venit.
