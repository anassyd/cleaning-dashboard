---
name: build-feature
description: Workflow command — implement a full-stack feature end to end (database → API → mobile → tests → reviews) from an approved PRD and frozen API contract, orchestrating only the needed specialist agents with conflict-free parallelism and real quality gates. Invoke as /build-feature <PRD path or feature name>.
argument-hint: "<docs/architecture/PRD.md path | feature name>"
---

# /build-feature

Feature: **$ARGUMENTS**

You are the Engineering Manager. Follow `CLAUDE.md` §5 (team model) and §8 (gates).

## 0. Preconditions (stop if any fail)
- [ ] The PRD exists and is Approved by the user (or the user explicitly says to proceed on the Draft).
- [ ] The API contract in `docs/architecture/API_SPECIFICATION.md` is Frozen. If not, run `/design-architecture` first.
- [ ] The apps are scaffolded. If not, propose the scaffolding plan and get approval.

## 1. Plan
Write a short task list with an owner and file globs per task. Skip agents the feature doesn't need.

## 2. Execute (phases)
| Phase | Agents | Parallel? | Files |
|---|---|---|---|
| A. Schema | database-engineer | — | `backend/supabase/**` |
| B. Build | backend-developer ∥ mobile-developer | ✅ (disjoint globs, shared frozen contract) | `backend/src/**`, `backend/test/**` ∥ `mobile/**` ∥ `dashboard/**` (frontend-developer) |
| C. Test | qa-engineer | — | test files only |
| D. Review | security-reviewer ∥ code-reviewer | ✅ (read-only) | — |

Brief each agent with: the PRD path, the contract path, its exact file globs, and the acceptance criteria. Ask for real gate output in its report. If phase B can't run in parallel safely (for example both sides need a contract change), run it sequentially.

## 3. Integrate & verify (do it yourself — agent reports are claims)
```bash
npm run typecheck -w backend && npm run lint -w backend && (cd backend && npx supabase test db) && npm test -w backend && npm run build -w backend
npm run typecheck -w mobile && (cd mobile && npx expo lint) && npm test -w mobile && (cd mobile && npx expo-doctor && npx expo export --platform android)
npm run typecheck -w dashboard && npm run lint -w dashboard && npm test -w dashboard && npm run build -w dashboard
```
Fix the failures by routing them back to the owning agent. Never weaken tests or rules.

## 4. Address reviews
Fix the Blocker and Major findings and re-run the affected gates.

## 5. Document
Update the contract (if an approved clarification changed it), the data-model doc, the CHANGELOG `[Unreleased]` section and the app READMEs.

## 6. Report
- Acceptance criteria → status (✅ / ❌ / partial), with evidence.
- Gate table with the real results.
- Files changed, by area.
- Review verdicts, open findings, remaining work and risks.

## Done when
Every acceptance criterion is implemented and tested, every gate passed in this session, there are no open Blockers, and the docs are updated. Otherwise report the feature as **incomplete**, listing exactly what's missing.
