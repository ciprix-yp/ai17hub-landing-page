# ADR 0005 — WhatsApp

**Stare:** Acceptat pe direcție. Varianta A cere evaluarea costului și confirmarea eligibilității coexistence în România.

## Context

Decizia din 02.12.2026: se captează lead-urile de pe WhatsApp.

## Decizie

- **La lansare, varianta C:** panou opțional la click pe WhatsApp (nume, telefon opțional, interes, informare art. 13, „Continuă fără date” la fel de vizibil), Turnstile invizibil, cod de referință unic, apoi `wa.me` cu codul în mesaj; legarea în CRM se face manual după cod.
- **După lansare, varianta A** (cost de evaluat): WhatsApp Cloud API cu coexistence prin furnizor BSP → `/api/hooks/whatsapp` (semnătura BSP, idempotență pe ID-ul mesajului, lead doar la primul mesaj în 30 de zile, minimizare).
- **Rezervă:** număr nou dedicat (A2).

## Alternative respinse

- Inbox omnichannel plătit.
- Integrarea nativă a CRM-ului (nu există pentru mesaje primite).

## Consecințe

- La lansare, legarea codului de lead în CRM e manuală.
- Varianta A depinde de eligibilitatea WhatsApp coexistence în România (întrebare deschisă) și de costul furnizorului BSP (de evaluat).
