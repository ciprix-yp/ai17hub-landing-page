# ADR 0008 — Publicare, CI, securitate

**Stare:** Propus. Lipsește spike-ul (vezi mai jos).

## Context

Domeniul `ai17hub.ro` se publică acum manual pe proiectul Pages `ai17hub`, fără integrarea Git. Site-ul complet cere publicare prin git, CI și porți de securitate.

## Decizie

- Domeniul mutat pe proiectul Pages legat de git (probă pe subdomeniu, `ai17hub` păstrat 30 de zile ca rollback).
- Job de test obligatoriu, preview pe PR protejat cu Access, smoke după deploy, rollback din Pages + `git revert`.
- Niciun secret configurat de noi în GitHub Actions (acțiunile primesc doar tokenul implicit, cu permisiuni minime: citire, plus `security-events: write` doar pe jobul CodeQL). Niciun workflow nu folosește `pull_request_target`; `ci.yml` rulează pe `pull_request` și pe push în `main` (și `workflow_dispatch`).
- CSP pe zone:
  - public: `'self'` + Turnstile;
  - harta ca imagine statică + link OSM;
  - Calendly ca link (fără embed);
  - video găzduit de noi;
  - `/admin/*` cu CSP separat, în spatele Access.
- Funcția AI: Access + validarea JWT în cod + plafon zilnic + limită de cheltuieli.
- Rate limit atât în WAF, cât și în aplicație (pages.dev ocolește WAF-ul).

## Alternative respinse

Anexa arhitecturii nu enumeră alternative respinse pentru acest ADR.

## Consecințe

- Proiectul vechi `ai17hub` rămâne 30 de zile ca rollback.
- Fără embed-uri terțe (hartă, Calendly) pe zona publică.

## Spike necesar

Mutarea domeniului pe proiectul legat de git (probă pe subdomeniu) și costul CPU al upload-ului de 15 MB în Functions (posibil Workers Paid, estimare ~5 USD/lună, de verificat).
