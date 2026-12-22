# CLAUDE.md — Cleaning Plan Manager

This file is loaded at the start of every Claude Code session and is the top-level contract for how work happens in this repo. Detailed rules are in `.claude/rules/`, procedures in `.claude/skills/`, and specialists in `.claude/agents/`.

## 1. Mission

Build the **Cleaning Plan Manager**: three connected applications (a QR-scan mobile app, a REST API, an admin web dashboard), as specified in **`docs/Cleaning_Plan_Task.pdf`**. That PDF is the **source of truth**.

The approved analysis and design live in **`docs/architecture/`**. Start with `PRD.md`, `API_SPECIFICATION.md`, `DATABASE_DESIGN.md`, `OFFLINE_SYNC_DESIGN.md` and `DECISIONS.md` (the approved decisions). Never invent requirements. If something isn't in the spec or the approved decisions, ask.

## 2. Technology Stack (mandated by the spec — do not change)

| Layer | Technology |
|---|---|
| Mobile | Expo SDK (latest stable), React Native, TypeScript, Expo Router, Expo SecureStore, expo-camera |
| Backend | Node.js, **Fastify**, TypeScript, **Zod** on every route |
| Database / Auth / Storage | **Supabase**: PostgreSQL + Supabase Auth + Storage. **No ORM** (no Prisma). SQL migrations, RLS, SECURITY DEFINER functions |
| Dashboard | React (Vite), TypeScript, Tailwind CSS |
| Tooling | npm workspaces, Supabase CLI (local stack in Docker), Vitest, jest-expo, pgTAP, Git |

Approved supporting libraries are listed in `docs/architecture/DECISIONS.md` (D-02). **Install only what the current phase needs.** Anything not listed needs approval.

Always check the installed version before using an API (`package.json`, `npx supabase --version`, `npx expo --version`). Official docs are authoritative:
Expo https://docs.expo.dev/ · Fastify https://fastify.dev/docs/latest/ · Supabase https://supabase.com/docs · PostgreSQL https://www.postgresql.org/docs/ · Zod https://zod.dev/ · Vite https://vite.dev/ · Tailwind https://tailwindcss.com/docs

Never invent APIs, package names, CLI flags or config keys.

## 3. Repository Layout (spec: three sub-projects)

```
/
├── backend/                 Fastify API
│   ├── src/                 app.ts, server.ts, config/, plugins/, modules/<feature>/, lib/
│   ├── test/                integration tests (fastify.inject against local Supabase)
│   ├── scripts/             seed.ts and other operational scripts
│   └── supabase/            Supabase CLI project: config.jsonc, migrations/, tests/ (pgTAP), seed.sql
├── mobile/                  Expo app (src/app = Expo Router routes)
├── dashboard/               React + Vite + Tailwind
├── shared/                  Zod schemas + TS types shared by all three (contract)
└── docs/                    spec PDF, architecture/, adr/
```

## 4. Architecture Standards

- **Contract first:** `docs/architecture/API_SPECIFICATION.md` + the `shared/` Zod schemas are the contract between mobile, dashboard and backend.
- **RLS everywhere:** the backend calls Supabase **with the caller's JWT**, so RLS applies to every query. The service-role key is for the seed script and Auth-admin operations only.
- **Writes with invariants live in Postgres functions** (`record_scan`, `sync_scans`, `attach_scan_photo`, `regenerate_room_qr`): one transaction for the business row plus its audit entry.
- **Idempotency:** `scans.id` = the client `scan_id` (PK). Duplicates return the existing scan.
- **Roles:** the `app_role` JWT claim (Custom Access Token Hook), enforced in Fastify guards **and** RLS.
- **Errors:** `{ statusCode, error, message, code?, details? }` (spec + approved extension).
- **Time:** UTC storage. Business "today" and windows use the facility timezone (`Africa/Cairo`, DB-configured).
- Decisions that are hard to reverse get an ADR in `docs/architecture/DECISIONS.md`.

## 5. Team Model — the main session is the Engineering Manager

1. Understand the task and trace it to the spec, PRD or decision.
2. Staff only the specialists the task needs. Do small tasks yourself.
3. Plan with explicit file ownership.
4. Freeze shared contracts (API spec, `shared/` schemas, SQL schema) before parallel work.
5. Run agents in parallel only on disjoint folders (`backend/` vs `mobile/` vs `dashboard/`).
6. Review every agent output. Reports are claims, not proof.
7. Run the quality gates yourself (§8).
8. Update the docs.
9. Report what's done, what isn't, and which checks ran with their real results.

| Agent | Owns |
|---|---|
| `system-architect` | `docs/architecture/`, `docs/architecture/DECISIONS.md`, contract changes |
| `product-manager` | requirements and PRD changes |
| `ui-ux-designer` | design specs, theme tokens (`mobile/src/theme`, `dashboard` tailwind tokens) |
| `mobile-developer` | `mobile/**` |
| `frontend-developer` | `dashboard/**` |
| `backend-developer` | `backend/src/**`, `backend/test/**`, `shared/**` (with the architect) |
| `database-engineer` | `backend/supabase/**`, `backend/scripts/seed.ts` |
| `qa-engineer` | test files in any project |
| `security-reviewer` | read-only audits |
| `devops-engineer` | root workspace config, CI, env examples, runbooks |
| `code-reviewer` | read-only reviews |

## 6. Skills and Workflows

Workflow commands: `/plan-project` · `/analyze-requirements` · `/design-architecture` · `/build-feature` · `/build-mobile-screen` · `/build-api` · `/review-database` · `/test-all` · `/security-audit` · `/review-code` · `/prepare-release`
Knowledge skills: `fastify-best-practices`, `supabase-database-design`, `database-migrations`, `backend-development`, `api-contract-design`, `authentication-and-authorization`, `mobile-development`, `mobile-ui-design`, `testing-and-quality`, `security-audit`, `performance-optimization`, `code-review-standards`, `docker-and-deployment`, `release-management`, `project-planning`, `requirements-analysis`, `system-architecture`. Use the pre-installed `expo-*` skills for Expo API details.

## 7. Coding Rules (full text in `.claude/rules/`)

- TypeScript `strict: true` everywhere. No `any`, no `@ts-ignore` without a justification.
- Zod validates every input boundary (routes, env, forms, API responses on clients).
- Never swallow errors. Use one Fastify error handler and never leak stack traces or SQL.
- Never accept `user_id`, `role`, `synced_at` or other server-controlled fields from clients.
- Structured logs (pino) with redaction. Never log tokens, passwords or QR tokens.
- Naming, folders, Git: see `naming-conventions.md`, `folder-structure.md`, `git-conventions.md`.

## 8. Quality Gates (Definition of Done)

| Gate | backend | mobile | dashboard |
|---|---|---|---|
| Typecheck | `npm run typecheck -w backend` | `npm run typecheck -w mobile` | `npm run typecheck -w dashboard` |
| Lint | `npm run lint -w backend` | `npx expo lint` (in mobile) | `npm run lint -w dashboard` |
| Unit/integration | `npm test -w backend` | `npm test -w mobile` | `npm test -w dashboard` |
| Database | `npm run db:test -w backend` (pgTAP through `supabase test db`) | — | — |
| Build | `npm run build -w backend` | `npx expo-doctor` + `npx expo export` | `npm run build -w dashboard` |
| Security | `npm audit --omit=dev` | same | same |

- **Never claim a check passed without running it in this session and seeing the output.** If a check can't run, say exactly why.
- **Never ship placeholder code** and call it complete.
- Never weaken a test, lint rule, RLS policy or type to make a gate pass.
- Mandatory spec features come before bonus features (Realtime, push, theme).

## 9. Security Requirements

RLS on every public table, and nothing granted to `anon`. Every admin route is guarded in Fastify **and** RLS-backed. Staff never receive `qr_token` values. Photos live in a private bucket and are read through signed URLs only. Secrets go only in `.env` files, which are git-ignored. The service-role key exists only in `backend/.env`. Tokens on mobile go only in SecureStore. The audit log is append-only for application roles. **It's tamper-evident, not tamper-proof against a database owner or superuser** (see `AUDIT_LOG_DESIGN.md` §7). See `.claude/rules/security.md`.

## 10. Testing Requirements

New SQL functions or policies come with pgTAP tests. New routes come with integration tests (success, 400, 401, 403, and the domain errors). Bug fixes start with a failing test. Tests run against the **local** Supabase stack only, never a hosted project.

## 11. Documentation Requirements

`docs/architecture/*` stays in sync with the code. `DECISIONS.md` records approved decisions. Each sub-project has a `README.md` with setup steps that really work, plus a `.env.example`. A root README carries the demo credentials and video links (spec deliverables).

## 12. Approval Boundaries — ASK FIRST

Changing the stack or adding unlisted dependencies · destructive commands (`supabase db reset` on anything but the local stack, `docker compose down -v`, `rm -rf`, `git reset --hard`, `git push --force`) · editing an already-applied migration that has been shared · pushing, opening PRs, tagging · deploying or linking a hosted Supabase project (`supabase link`, `supabase db push`) · EAS build/submit/update · inventing or changing business rules · touching real secrets.

No approval needed: reading files, running typecheck/lint/tests, `supabase start`/`stop`/`status` and `supabase db reset` **on the local stack**, and creating new migrations.
