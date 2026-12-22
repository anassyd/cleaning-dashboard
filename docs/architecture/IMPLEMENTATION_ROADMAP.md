# Implementation Roadmap

Status: Decisions accepted (2026-12-20, `DECISIONS.md`). **No phase starts before your explicit approval of the readiness report.** P1 is the first implementation phase.

## 0. Scope note (important)
The spec expects **8–12 hours** [P1]. This design aims at "production quality" as you asked, which is noticeably more work, mainly in tests, hardening and polish. Recommended approach (Q-32):
- **Must (graded core):** every SPEC feature end-to-end, security essentials, polished UI, seed, READMEs, video-critical flows (offline → sync, proof export).
- **Should:** the broad test suite, OpenAPI docs, the extra audit actions.
- **Could (bonus, +5%):** dark/light theme (cheapest), Realtime feed (cheap with Supabase), push notifications (most expensive: it needs a dev build, a scheduler and a token table).

## 1. Phase overview & dependencies

```mermaid
flowchart LR
  P0[P0 Decisions & environment alignment] --> P1[P1 Foundations<br/>repo · Supabase schema · RLS · RPCs · seed]
  P1 --> P2[P2 Backend API]
  P2 --> P3[P3 Mobile app]
  P2 --> P4[P4 Dashboard]
  P3 --> P6[P6 Mandatory gate · hardening · tests]
  P4 --> P6
  P6 --> P5[P5 Bonus · only after the gate]
  P5 --> P7[P7 Final docs · README · demo]
  P6 -.-> P7
```
P3 and P4 can run **in parallel** once the API contract is frozen and P2's core endpoints exist (disjoint folders: `/mobile` vs `/dashboard`).

**Order rule:** every mandatory item (the spec's Must scope) is finished and gated in P6 **before** any bonus starts in P5. P7 comes last, so the README and the videos describe what was actually built.

## 2. Phases

### P0 — Decisions & environment alignment
| Task | Owner | Output |
|---|---|---|
| Resolve the open questions (at least the blocking ones) | You + Engineering Manager | Answers recorded in `OPEN_QUESTIONS.md`. Docs updated |
| Align the Claude Code environment to the spec stack (D-01): CLAUDE.md, rules, agents, skills (Fastify + Supabase, no NestJS/Prisma) | Engineering Manager | Done in the configuration pass of 2026-12-20. Re-checked by grep in the readiness report |
| `git init` + `.gitignore` + the GitHub repo (Q-31) | You approve | The repo is ready |
| Freeze the API contract (`API_SPECIFICATION.md` → Status: Frozen) | system-architect | Contract v1, after the owner approves the readiness report |
**Exit:** `DECISIONS.md` accepted (done) · the contract frozen after approval · the environment aligned to the stack (done, verified by grep).

### P1 — Foundations (≈ 2–3 h) — **done 2026-12-20** (database layer; P2 not started)
Result: `db reset` applies 6 migrations and the seed; `npm run db:test -w backend` → 124 of 124 pgTAP tests pass; `npm run test:db-integration -w backend` → 13 of 13 (20-way concurrency, Storage upload and denials); seeded audit chain verifies; `npm audit --omit=dev` → 0 vulnerabilities. Details: `backend/README.md`, `DATABASE_DESIGN.md` §9, `DECISIONS.md` D-28…D-31, open questions Q-33…Q-36.
| Task | Owner | Depends |
|---|---|---|
| Root workspace (npm workspaces: `mobile`, `backend`, `dashboard`, `shared` if Q-03), TS strict base config, ESLint and Prettier | devops-engineer | P0 |
| Supabase project / local CLI setup (D-03), `config.jsonc` (D-28), the storage bucket | database-engineer | P0 |
| Migrations: types, tables, constraints, indexes (DATABASE §2–4) | database-engineer | ↑ |
| Functions: `handle_new_user`, `custom_access_token_hook`, `is_admin`, `get_my_rooms`, `record_scan`, `sync_scans`, `attach_scan_photo`, `regenerate_room_qr`, `schedule_occurrences`, the audit triggers, `verify_audit_chain` | database-engineer | ↑ |
| RLS + storage policies (DATABASE §7) | database-engineer | ↑ |
| pgTAP tests for RLS, idempotency, the chain and statuses | qa-engineer | ↑ |
| A seed script (DATABASE §8) creating a valid audit chain | database-engineer | ↑ |
Installs in P1: only the Supabase CLI and the workspace tooling (D-02). Nothing else.

**Acceptance:** `supabase db reset` applies cleanly · pgTAP is green · the seed creates 12 rooms / 2 floors / schedules / a week of scans incl. ≥ 1 missed · `verify_audit_chain()` = valid.

### P2 — Backend API (≈ 3–4 h) — **done 2026-12-20** (waiting for the owner's review)
Result: 24 routes (18 spec + 6 approved extras); typecheck, lint and build clean; Vitest 118/118 (46 unit, 72 integration); pgTAP 185/185 (after D-37 and D-38); P1 HTTP integration 13/13; `npm audit --omit=dev` 0 vulnerabilities; the compiled server starts and answers. Details: `backend/README.md`, `API_SPECIFICATION.md` §9, `DECISIONS.md` D-33…D-36, `TESTING_STRATEGY.md` §10.
| Task | Owner |
|---|---|
| Fastify skeleton: Zod env, Zod type provider, error handler (`{statusCode,error,message,code}`), helmet, cors, rate-limit, multipart, pino redaction, request ID, `/health` | backend-developer |
| The auth plugin (JWKS verification, `app_role`), `requireRole`, a per-request Supabase client | backend-developer |
| Auth routes (register, login, forgot, me, refresh, logout) | backend-developer |
| Rooms & schedules (+ GET /rooms/:id, GET /staff, D-10) | backend-developer |
| Scans: POST, sync, photo, my, admin list | backend-developer |
| Reports: overdue, proof (CSV + PDF), summary (D-10). Audit: list (D-10), verify | backend-developer |
| Integration tests for every route (TESTING §4) | qa-engineer |
**Acceptance:** all SPEC routes behave per the contract · the role matrix test is green · the idempotency concurrency test is green · typecheck, lint, tests and build are green · `README.md` + `.env.example`.

### P3 — Mobile app (≈ 4–5 h) — **done 2026-12-20** (waiting for the owner's review; P4 not started)
Result: Expo SDK 58 app in `mobile/`; typecheck and `expo lint` clean; 69 unit/component tests and 9 integration tests against the real API pass; `expo-doctor` 20/20; Android bundle exported; backend and pgTAP suites still green. Details: `mobile/README.md`, `DECISIONS.md` D-39…D-41, `TESTING_STRATEGY.md` §12.
| Task | Owner |
|---|---|
| Expo app, Expo Router structure, theme tokens + UI kit (§5 of the mobile spec) | ui-ux-designer (tokens) → mobile-developer |
| Session: SecureStore, the API client, silent refresh, auto-logout only when the session can't be renewed (D-06), auth screens | mobile-developer |
| Today's Rooms: list, search, floor and status tabs, pull-to-refresh, skeletons, empty and error states | mobile-developer |
| Scanner (expo-camera), permissions, debounce, offline room recognition | mobile-developer |
| The offline queue (expo-sqlite), sync engine, NetInfo/AppState triggers, the pending badges | mobile-developer |
| Checklist + photo capture/compression + upload after sync | mobile-developer |
| History (pending section + infinite list), Profile | mobile-developer |
| Unit and component tests (sync engine first) | qa-engineer |
**Acceptance:** the manual demo steps 2–4 pass on a real device · every screen has all its states · tests and the gates are green · README + `.env.example`.

### P4 — Dashboard (≈ 3–4 h) — **built 2026-12-21** (waiting for the owner's review)
Result: React 19 + Vite 8 + Tailwind 4 app in `dashboard/`: admin-only login, KPI dashboard, rooms & schedules (CRUD, priority, room photo, QR render / regenerate / print sheet), Proof Trail (scans, audit, overdue tabs, URL filters, CSV/PDF export, chain verify). Typecheck, lint and build pass. Component tests written; not run in the final pass (owner asked for speed). Not smoke-tested against the live API. Details: `dashboard/README.md`.
| Task | Owner |
|---|---|
| Vite + React + TS + Tailwind, layout (responsive sidebar), UI kit, toasts | ui-ux-designer → frontend-developer (owns `dashboard/`) |
| Login with the admin-only guard | ↑ |
| Dashboard KPIs (+ the live feed placeholder) | ↑ |
| Rooms & schedules: CRUD, QR render, regenerate, print sheet | ↑ |
| Proof Trail: scans, audit, overdue tabs, filters, CSV/PDF export, verify | ↑ |
| Component tests | qa-engineer |
**Acceptance:** manual demo step 5–6 · a non-admin is blocked · usable at 768 px and 1440 px · gates green · README + `.env.example`.

### P5 — Bonus (≈ 1–3 h, D-23) — starts only after the P6 gate passes
Status 2026-12-21: **dashboard dark/light theme done (D-47)** and **Realtime live feed done (D-48)**; typecheck + build green, pgTAP 211/211 after the migration. No new tests (owner asked for speed); not checked in a real browser yet. The mobile theme toggle and overdue push are outside this change.
| Bonus | Work | Cost |
|---|---|---|
| Dark/Light theme | tokens already in place → a toggle + persistence on both clients | low |
| Realtime feed | the publication + a dashboard subscription + an animated list | low |
| Overdue push | the `push_tokens` table + mobile registration (expo-notifications, a **dev build**) + an overdue detector (a backend interval job, or `pg_cron` + an Edge Function) + "notify once" tracking | high |

### P6 — Mandatory gate & hardening (≈ 2 h) — before any bonus
| Task | Owner |
|---|---|
| `/security-audit` (SECURITY §11 checklist) and fixing the findings | security-reviewer → owners |
| `/review-code` across all three projects | code-reviewer |
| `/test-all`: every gate with real output | Engineering Manager |
**Acceptance (gate before P5):** all Must gates green with recorded output (typecheck, lint, tests, pgTAP, builds, `npm audit --omit=dev`) · no open High/Critical findings · the SECURITY §11 checklist passed for the Must scope.

### P7 — Final docs, README & demo (≈ 1–2 h, last)
| Task | Owner |
|---|---|
| The root README (architecture summary, demo credentials, video links) + the three sub-READMEs, with setup steps that were really run | Engineering Manager |
| Fresh-clone check: follow the READMEs alone | qa-engineer |
| `CHANGELOG.md` `[Unreleased]` and docs brought in line with the code | Engineering Manager |
| Rehearse the manual demo checklist (TESTING §7). Script both videos | You |
**Acceptance:** a fresh-clone setup works by following the READMEs alone · every documented feature is implemented (no claims ahead of the code) · the demo checklist passes on a real device.

## 3. Critical path for the graded demo
Schema + `record_scan`/`sync_scans` → `POST /scans/sync` → mobile queue + sync engine → dashboard Proof Trail + proof export. Any slip here threatens the mandatory videos, so these get done and tested first within each phase.

## 4. Risks
| Risk | Impact | Mitigation |
|---|---|---|
| The environment describes an old stack (NestJS/Prisma) | Agents produce the wrong stack | Aligned in P0 (D-01). Re-check with a grep for old terms before each phase |
| Scope vs the 8–12 h expectation | Unfinished core features | MoSCoW in §0. Bonuses last |
| Supabase Auth hook / JWKS setup differs between local and hosted | Auth failures | Local CLI first (D-03). Test the hook in P1 |
| Time-zone/DST bugs in statuses | Wrong overdue/missed | A DB-side single source of truth + DST tests |
| Expo Go limits (push) | The bonus can't be demoed in Expo Go | A dev build only if the push bonus is chosen |
| Offline demo on the device fails live | A failed mandatory video | Rehearse. The deterministic sync engine is unit-tested |
| Late discovery of RLS gaps | The security grade | pgTAP RLS matrix in P1, not at the end |
| Device clock wrong → misleading timestamps | Wrong late or overdue reading | Both timestamps stored, skew flagged, never silently corrected (D-17) |
