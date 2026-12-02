# ADR 0007 — Analytics

**Stare:** Propus. Alternativa open source este în evaluare (cercetare în curs).

## Context

Site-ul are nevoie de măsurare fără bannere de cookies.

## Decizie

- Plausible fără cookie, prin proxy pe domeniul nostru (`/p/*`), fără banner.
- Pixelii de marketing (Meta, LinkedIn) nu intră în V1.

## Alternative respinse

- Pixelii de marketing în V1: ar aduce banner de cookies.
- Alternativa open source este în evaluare, nu respinsă.

## Consecințe

- Fără banner de cookies în V1.
- Fără retargeting prin pixeli în V1.
