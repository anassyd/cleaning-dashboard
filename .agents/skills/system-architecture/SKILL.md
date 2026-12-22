---
name: system-architecture
description: Architecture method for the Cleaning Plan Manager (Expo mobile + Fastify API + Supabase Postgres/Auth/Storage + React/Vite dashboard) — module boundaries, where logic lives (SQL function vs Fastify service vs client), data flow, RLS-first security layering, monorepo layout, and ADRs. Use for architectural decisions, new modules, structural refactors, or evaluating a technology choice against the spec-mandated stack.
---

# System Architecture

The source of truth is `docs/Cleaning_Plan_Task.pdf`. The approved design is in `docs/architecture/` (`SYSTEM_ARCHITECTURE.md`, `DECISIONS.md`). This skill is the *method* for keeping new work consistent with it.

## Reference architecture
```mermaid
flowchart LR
  subgraph Mobile[mobile/ — Expo]
    R[Expo Router screens] --> H[Feature hooks<br/>TanStack Query]
    R --> Q[(expo-sqlite scan queue)]
    H --> C[API client]
    C --> S[(SecureStore tokens)]
  end
  subgraph Dash[dashboard/ — React + Vite]
    P[Pages] --> DC[API client]
    P --> SB[supabase-js: auth + Realtime]
  end
  C -- HTTPS JSON + Bearer --> F
  DC -- HTTPS JSON + Bearer --> F
  subgraph API[backend/ — Fastify]
    F[Plugins: helmet · cors · rate-limit ·<br/>Zod · auth app_role · errors] --> RT[Route modules]
    RT --> SV[Services<br/>request-scoped Supabase client]
  end
  SV -- "user JWT → RLS · rpc()" --> DB[(Supabase Postgres<br/>tables · RLS · SECURITY DEFINER fns · audit chain)]
  SV --> ST[(Storage: private bucket)]
  SB --> AU[Supabase Auth]
```

## Principles
1. **The spec stack is fixed:** Expo, Fastify, Supabase, React/Vite/Tailwind, Zod, SecureStore. No ORM. Any deviation is a *Proposed* ADR awaiting the user's approval.
2. **Contract first:** `API_SPECIFICATION.md` + `shared/` Zod schemas. Mobile, dashboard and backend build against it in parallel.
3. **Put each piece of logic in the right layer:**
   | Concern | Lives in |
   |---|---|
   | Invariants that need atomicity (scan + audit, idempotency, QR rotation, the hash chain) | **Postgres SECURITY DEFINER functions** |
   | Who can see or modify which rows | **RLS policies** (+ Fastify guards as the first layer) |
   | HTTP concerns, validation, file handling (multipart, CSV/PDF), orchestration across Auth/Storage | **Fastify services/routes** |
   | Offline capture, retry, UX state | **Mobile** (queue + sync engine) |
   | Presentation, admin workflows | **Dashboard** |
4. **RLS first:** the backend uses a request-scoped Supabase client carrying the caller's JWT. The service-role client is the exception and must be justified (seed, Auth-admin operations).
5. **Computed, not stored:** schedule occurrence status (due/done/overdue/missed) is derived from schedules + scans in the facility timezone.
6. **Stateless API:** no in-memory sessions, so the API scales horizontally.
7. **Honest security claims:** the audit chain is tamper-*evident* for application roles, not tamper-*proof* against database owners (see `AUDIT_LOG_DESIGN.md` §7).

## Module boundaries (backend)
`auth` · `rooms` · `schedules` · `scans` · `reports` · `audit` · `staff` · `health`. A module never imports another module's internals. Shared helpers go in `src/lib/`, and contract types go in `shared/`.

## ADR template (`docs/architecture/DECISIONS.md (new entry D-NN)`)
```markdown
# NNNN. <Title>
Status: Proposed | Accepted | Superseded by NNNN   ·   Date: YYYY-MM-DD
## Context
## Decision
## Alternatives considered
## Consequences (positive / negative / follow-ups)
```
Approved cross-cutting decisions are summarised in `docs/architecture/DECISIONS.md`. Link the ADRs from there.

## Review checklist
- [ ] Traces to the spec or an approved decision. Invents nothing.
- [ ] Logic is placed in the right layer (table above).
- [ ] RLS covers the new tables and functions. No `anon` access.
- [ ] Fits the spec stack. No unapproved dependency.
- [ ] Failure modes are considered: offline, expired session, rotated QR, clock skew, concurrent retries.
- [ ] `docs/architecture/` is updated.
