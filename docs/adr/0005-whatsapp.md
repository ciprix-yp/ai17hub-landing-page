# ADR 0005 — WhatsApp

**Stare:** Acceptat pe direcție. Varianta A cere OK pe cost și confirmarea eligibilității coexistence în România.

## Context

Decizia din 02.12.2026: se captează lead-urile de pe WhatsApp.

## Decizie

- **La lansare, varianta C:** panou opțional la click pe WhatsApp (nume, telefon opțional, interes, informare art. 13, „Continuă fără date” la fel de vizibil), Turnstile invizibil, cod de referință unic, apoi `wa.me` cu codul în mesaj; legarea în monday se face manual după cod.
- **După lansare, varianta A** (cu OK pe cost): WhatsApp Cloud API cu coexistence prin BSP (360dialog, estimare ~€49/lună, de verificat) → `/api/hooks/whatsapp` (semnătura BSP, idempotență pe ID-ul mesajului, lead doar la primul mesaj în 30 de zile, minimizare).
- **Rezervă:** număr nou dedicat (A2).

## Alternative respinse

- Inbox omnichannel plătit.
- Integrarea monday (nu există pentru mesaje primite).

## Consecințe

- La lansare, legarea codului de lead în monday e manuală.
- Varianta A depinde de eligibilitatea WhatsApp coexistence în România (întrebare deschisă) și de costul BSP (de verificat).
