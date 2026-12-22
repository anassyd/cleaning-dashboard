---
name: design-architecture
description: Workflow command — design the architecture for an approved PRD or a technical concern: module map, API contract, data-model proposal, ADRs and implementation order, via the system-architect (and database-engineer/ui-ux-designer when needed). Invoke as /design-architecture <PRD path or topic>.
argument-hint: "<docs/architecture/PRD.md path | architectural topic>"
---

# /design-architecture

Subject: **$ARGUMENTS**

## Preconditions
- For a feature: the PRD exists. If its status isn't Approved, warn the user and ask whether to proceed on the Draft.
- For a foundational topic (for example "initial monorepo layout"): no PRD needed. Produce ADRs.

## Steps
1. Read `AGENTS.md`, the PRD, `docs/architecture/`, `docs/architecture/API_SPECIFICATION.md` and `docs/architecture/DECISIONS.md`.
2. Delegate to **system-architect**: module boundaries, the API contract (`docs/architecture/API_SPECIFICATION.md`, following `api-contract-design`), and ADRs for the decisions.
3. If entities change, delegate to **database-engineer** *after* the contract draft, for the data-model proposal only (`docs/architecture/DATABASE_DESIGN.md`). Don't write SQL migrations until the user approves the design.
4. If there are new screens, delegate in parallel to **ui-ux-designer** for flows and wireframes in `docs/architecture/MOBILE_APP_SPECIFICATION.md` (no overlapping files).
5. Reconcile: contract fields ⇔ data model ⇔ screen data needs. Resolve any mismatches.
6. Produce the implementation order with file ownership (feed it to `/plan-project` or `/build-feature`).

## Output to user
- Files written (contract, ADRs, data model, design).
- Key decisions, plus the ADRs marked *Proposed* that need approval.
- Open questions.
- Recommendation: freeze the contract, then `/build-feature`.

## Done when
The contract is complete (no TBD outside the open questions), the ADRs are written, and all three artifacts (contract, data model, design) are mutually consistent.
