---
name: code-review-standards
description: Project code-review standards and checklist for this monorepo — correctness, architecture/layering compliance, contract adherence, TypeScript quality, Fastify, Supabase/RLS, Expo and React conventions, performance, tests and documentation — with severity levels and a report format. Use when reviewing a diff, PR or module (named code-review-standards to avoid shadowing the built-in /code-review command).
---

# Code Review Standards

Used by the `code-reviewer` agent and the `/review-code` workflow. Linters enforce the style rules. Reviewers focus on what tools can't catch.

## Procedure
1. Scope: `git diff --stat <base>...HEAD`, then read every changed file in full (not just the hunks).
2. Context: the related PRD story, the API contract and the relevant `.claude/rules/*`.
3. Tools: run the typecheck and lint for the affected apps and include the results.
4. Walk through the checklist below. Record the findings with `file:line`.
5. Verdict.

## Checklist

### Correctness
- [ ] Logic matches the acceptance criteria. Edge cases (empty, null, max, concurrent) are handled.
- [ ] Errors are handled, not swallowed. Correct status codes and error codes.
- [ ] Async: no floating promises, no race conditions (read-then-write without a transaction or atomic operation).
- [ ] Timezones: UTC storage, no local-time assumptions.

### Architecture
- [ ] Backend: route → service → Supabase (request client, RLS) or RPC. Invariants live in SQL functions. No SQL in handlers, no service-role client without a justification.
- [ ] No cross-module internal imports. No new circular dependencies.
- [ ] Mobile: thin routes, server state in React Query, UI state in Zustand, the network only through the API client.
- [ ] Matches the API contract exactly. Contract changes are approved and documented.
- [ ] No unapproved new dependencies.

### Security (quick pass; deep pass via `/security-audit`)
- [ ] Every non-public route declares `authenticate` + `requireRole`, and public routes are an explicit allow-list. Ownership is enforced by RLS and SQL functions.
- [ ] Zod `.strict()` request schemas are present (params, query, body). No sensitive fields in responses or logs.
- [ ] Tokens only in SecureStore.

### Data
- [ ] Multi-writes are in a transaction. Pagination is in place. Indexes exist for the new filters.
- [ ] Migration SQL reviewed (if any).

### Quality
- [ ] TypeScript strict: no `any`, `!` or `@ts-ignore` without a justification.
- [ ] Names express intent. Functions are short and single-purpose. No dead code or commented-out blocks.
- [ ] No duplication of existing utilities or components (search first).
- [ ] No TODOs or stubs presented as complete.

### Performance
- [ ] No N+1 queries. No unbounded queries or lists.
- [ ] Mobile lists are virtualized. No obvious re-render storms.

### Tests & docs
- [ ] Tests cover the happy path and the failure paths, and assert behaviour.
- [ ] Swagger decorators, the contract, ADRs and the CHANGELOG are updated as needed.

## Severity
- **Blocker**: bug, security hole, data loss risk, contract break, failing gate.
- **Major**: architecture violation, missing tests for new logic, performance problem, missing error handling.
- **Minor**: readability, naming, small duplication.
- **Nit**: optional suggestions.

## Report format
```markdown
# Code Review — <scope> — YYYY-MM-DD
Verdict: Approve | Approve with changes | Request changes
Gates: tsc ✅/❌ · lint ✅/❌ (real output summary)

## Blockers
- `backend/src/modules/x/x.service.ts:57` — <problem>. Why: <impact>. Fix: <concrete suggestion>
## Major
## Minor
## Nits
## Pre-existing issues (not introduced by this change)
```

## Acceptance criteria
Every changed file was reviewed, every Blocker or Major has a justification and a fix, and the verdict is consistent with the findings.
