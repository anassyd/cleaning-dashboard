---
name: plan-project
description: Workflow command — produce a phased, agent-assigned implementation plan (milestones, tasks, dependencies, file ownership, quality gates, approvals) for a project, epic or feature. Invoke as /plan-project <initiative or PRD path>.
argument-hint: "<initiative description or docs/architecture/PRD.md path>"
---

# /plan-project

Initiative: **$ARGUMENTS**

You are the Engineering Manager. Follow the `project-planning` skill.

## Steps
1. **Inspect**: read `CLAUDE.md`, `docs/architecture/`, `docs/architecture/IMPLEMENTATION_ROADMAP.md`, `docs/architecture/DECISIONS.md`, and the current state of `backend/`, `mobile/`, `dashboard/`, `shared/`. Summarize what exists.
2. **Requirements check**: if there's no approved PRD for this initiative, the plan's first milestone is `/analyze-requirements`. Don't invent requirements.
3. **Decompose** into milestones, then tasks (≤ 1 day each, single owner).
4. **Assign agents** with explicit file globs. Use only the agents the task needs.
5. **Phase it**: contracts first, then parallel groups with no overlapping globs, then QA, then review.
6. **Attach gates** (from `CLAUDE.md` §8) to each task.
7. **List approvals** needed (new deps, migrations outside local, deploys, EAS) and the open questions.
8. Write `docs/architecture/IMPLEMENTATION_ROADMAP.md` with the template from `project-planning`.

## Output to user
- Plan path and a summary table (phases, tasks, agents).
- The critical path.
- Open questions and approvals, as a numbered list.
- Do **not** start implementation. Wait for the user to approve the plan.

## Done when
The plan file exists, every task has an owner, globs and gates, and no parallel tasks conflict.
