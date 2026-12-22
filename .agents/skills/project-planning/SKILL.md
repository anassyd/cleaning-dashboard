---
name: project-planning
description: Break a management-system initiative or feature into phases, milestones, tasks and agent assignments with dependencies, file ownership and quality gates. Use when planning a project, an epic, a sprint, or a multi-agent implementation; or when deciding which specialists to involve and which tasks can run in parallel.
---

# Project Planning

Produces an execution plan that the Engineering Manager (the main session) can run with specialist agents and no file conflicts.

## Inputs
- Approved or draft PRDs in `docs/architecture/`. If none exist, the first milestone is requirements discovery. **Do not invent requirements.**
- Current repo state (what's scaffolded, what's missing).
- Constraints from `AGENTS.md` (locked stack, quality gates, approval boundaries).

## Procedure
1. **Inventory**: list what exists (apps, modules, docs, infra) and what's missing.
2. **Decompose** into milestones, then work packages, then tasks. Each task is ≤ 1 day for one agent and has a single owner.
3. **Dependencies**: draw the DAG. Contract tasks (PRD, API contract, SQL schema, design spec) come before implementation.
4. **Ownership**: assign each task to an agent and list the files or globs it will touch. Overlapping globs in the same phase mean they can't run in parallel.
5. **Parallelization**: group independent tasks into phases. Typical order:
   - Phase A (sequential): product-manager, then system-architect (contract, ADR)
   - Phase B (parallel): database-engineer (schema) ∥ ui-ux-designer (flows, tokens)
   - Phase C (parallel after schema): backend-developer ∥ mobile-developer (against the frozen contract, mocking the API at the client boundary in tests only)
   - Phase D: qa-engineer, then security-reviewer ∥ code-reviewer
   - Phase E: devops-engineer (infra and CI changes, if any)
6. **Gates**: attach the verification commands to each task (from `AGENTS.md` §8).
7. **Risks**: list unknowns, external dependencies and approval-required steps.

## Plan template (`docs/architecture/IMPLEMENTATION_ROADMAP.md`)
```markdown
# Plan: <initiative>
Status: Draft | Approved   ·   Source PRD: docs/architecture/PRD.md

## Milestones
| # | Milestone | Exit criteria |

## Tasks
| ID | Task | Agent | Files/globs | Depends on | Gate commands |
|----|------|-------|-------------|-----------|---------------|
| T1 | Draft API contract | system-architect | docs/architecture/API_SPECIFICATION.md | PRD | doc review |

## Phases (parallel groups)
- Phase A: T1 → T2
- Phase B: T3 ∥ T4  (no shared files)

## Approvals required
## Risks & open questions
```

## Checklist
- [ ] Every task traces to a PRD story or a technical enabler.
- [ ] No two parallel tasks share a file glob.
- [ ] Contracts are frozen before the phases that consume them.
- [ ] Every task has gate commands.
- [ ] Approval-required steps (deps, migrations on shared DBs, deploys) are flagged.

## Acceptance criteria
The plan is executable without further clarification. If it can't be, the open questions are listed and addressed to the user. Small tasks are not over-staffed: a single-file change has no agent fan-out.
