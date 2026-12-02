# Arhitectura site-ului AI17 HUB

Arhitectura a fost propusă de expertul de arhitectură pe 02.12.2026. Deciziile detaliate sunt în `docs/adr/`; aici e imaginea de ansamblu.

## Decizii luate (Ciprian, 02.12.2026) — Acceptat

- Site premium, ~23 de pagini, **tot în RO și EN**.
- Conținutul îl scrie echipa; Anca (clienta) îl revizuiește și îl editează ulterior, inclusiv evenimentele.
- Lead-urile intră în CRM-ul clientului (monday, plan Pro, cont în regiunea UE) și în nurturing (conversie, reactivare, reconversie).
- Conturile sunt pe numele clientului (MASSTUDIO SRL); Deep Logic este administrator.
- Se captează lead-urile de pe WhatsApp.

## Diagrama

```mermaid
flowchart LR
    B[Browser] --> CF[Cloudflare Pages + Functions]
    CF -->|/api/forms/*, /api/hooks/whatsapp, /api/intake/events| D1[(D1, jurisdicție UE)]
    CF --> R2[(R2 UE, PDF-uri incubare)]
    D1 --> OB[outbox]
    OB --> M[monday, regiunea UE]
    EV[Aplicația de evenimente<br/>evenimente.ai17hub.ro] -->|endpoint public, la build| BLD[Build site]
    EV -->|/api/intake/events| CF
    BLD --> CF
    WA[WhatsApp] -->|panou + cod de referință, apoi wa.me; ulterior hook BSP| CF
    CF -->|double opt-in| BR[Brevo, marketing]
    CF -->|tranzacțional| RS[Resend]
    B -.->|/p/*, fără cookie| PL[Plausible]
```

Notificarea la `office@` rămâne paralelă cu fluxul din outbox. n8n nu stă pe drumul critic.

## Principii

- Un singur repo, o hartă de rute unică (`src/i18n/routes.ts`); schema URL-urilor se îngheață înainte de prima pagină nouă.
- O singură intrare pentru lead-uri, cu mai multe surse, validată cu zod și cu pași comuni (Origin, limită de corp, honeypot, Turnstile sau semnătură, rate limit, idempotență).
- Consimțământul se înregistrează append-only; double opt-in înainte de orice marketing.
- Conținutul editorial trece prin Git (PR, CI, porți verzi); nimic confidențial în CMS (repo public).
- Se păstrează pipeline-ul formularului, gărzile de deploy, `_headers`, testele, fonturile.
- Fără pixeli de marketing în V1 (ar aduce banner de cookies).

## Etape

Toate estimările de mai jos sunt **estimare cu încredere scăzută, în zile-executant, fără timpul de conținut**.

| Etapă | Conținut | Estimare |
|---|---|---|
| 0 Fundația | spike-uri, CI, mutarea domeniului, harta de rute, colecțiile, D1/R2 UE (cu OK pe resurse) | ~5–9 zile |
| 1 Lansarea site-ului complet | toate paginile RO+EN, Decap, formularele + PDF, outbox → monday, double opt-in + nurturing de bun venit, analytics, politici, WhatsApp varianta C | ~20–35 zile |
| 1b | AI copywriter, secvențe complete, Google Business Profile | neestimat |
| 2 | reactivare, consimțământul din aplicația de evenimente → nurturing, locuri live, rapoarte, WhatsApp varianta A | neestimat |

## Spike-uri

- **ADR 0002 (CMS):** i18n `multiple_files` cu slug tradus; publish cu porți roșii; CSP pentru `/admin`; widget custom; 30 de minute cu Anca.
- **ADR 0008 (publicare, CI):** mutarea domeniului pe proiectul Pages legat de git (probă pe subdomeniu); costul CPU al upload-ului de 15 MB în Functions.

## Riscuri

- **Cost:** upload-ul de 15 MB poate depăși CPU-ul Functions pe planul gratuit; ar însemna Workers Paid (estimare ~5 USD/lună, de verificat în spike).
- **WhatsApp varianta A:** BSP 360dialog, estimare ~€49/lună, de verificat; depinde de eligibilitatea coexistence în România.
- **Repo public:** ciornele Ancăi sunt vizibile pe branch-uri publice.
- **Dependența de Etapa 2 a aplicației de evenimente** pentru calendarul live (până atunci: arhiva și newsletter).

## Întrebări deschise

- monday CRM sau work management (schimbă doar adaptorul).
- Acces de administrator în monday.
- Eligibilitatea WhatsApp coexistence în România.
- Retenția dosarelor de incubare (propunere 6 luni, de confirmat cu avocatul).
- Alternativele open source pentru nurturing și analytics (în cercetare).

## ADR-uri

| ADR | Titlu | Stare |
|---|---|---|
| [0001](adr/0001-repo-si-structura.md) | Repo și structură | Acceptat |
| [0002](adr/0002-cms.md) | CMS | Propus (spike) |
| [0003](adr/0003-evenimente.md) | Evenimente | Propus |
| [0004](adr/0004-lead-uri.md) | Lead-uri: o singură intrare, mai multe surse | Propus |
| [0005](adr/0005-whatsapp.md) | WhatsApp | Acceptat pe direcție |
| [0006](adr/0006-nurturing.md) | Nurturing | Propus (alternativa open source în evaluare) |
| [0007](adr/0007-analytics.md) | Analytics | Propus (alternativa open source în evaluare) |
| [0008](adr/0008-publicare-ci-securitate.md) | Publicare, CI, securitate | Propus (spike) |
