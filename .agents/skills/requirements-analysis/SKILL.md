---
name: requirements-analysis
description: Elicit, structure and validate product requirements into a PRD with user stories, Given/When/Then acceptance criteria, non-functional requirements, scope and prioritization. Use when the user describes a new feature or module, when requirements are vague or conflicting, or before any design/implementation work. Never invents business rules.
---

# Requirements Analysis

## Golden rule
Separate **facts** (the user said it), **assumptions** (labelled and pending confirmation) and **unknowns** (open questions). Business rules, roles, entities, fields and workflows are never invented.

## Procedure
1. Read `docs/architecture/` (existing PRDs, `glossary.md`, `backlog.md`) to avoid duplication.
2. Extract the actors, goals, entities and rules from the user's input.
3. For each gap, write a precise question, offering options where possible ("Should a deactivated user's records be (a) hidden, (b) read-only, (c) reassigned?").
4. Write the stories using INVEST (Independent, Negotiable, Valuable, Estimable, Small, Testable).
5. Write the acceptance criteria in Gherkin style.
6. Add the non-functional requirements: performance, security, privacy, accessibility, offline behaviour, audit, localization. If a requirement isn't specified, write "Not yet specified".
7. Prioritize with MoSCoW (or RICE: Reach × Impact × Confidence ÷ Effort).

## PRD template (`docs/architecture/PRD.md`)
```markdown
# PRD: <Feature>
Status: Draft · Owner: product-manager · Last updated: YYYY-MM-DD

## 1. Problem & goal
## 2. Users / roles   (link glossary; unconfirmed roles marked ⚠)
## 3. Scope
### In scope
### Out of scope
## 4. User stories
### US-<n>: <title>  (Priority: Must)
As a <role>, I want <capability>, so that <benefit>.
**Acceptance criteria**
- AC1 Given <context>, when <action>, then <observable outcome>.
- AC2 (failure) Given …, when …, then the user sees "<message>" and nothing is saved.
## 5. Business rules   (each: source = user statement / ⚠ assumption)
## 6. Data (fields the user specified — no invented fields)
## 7. Non-functional requirements
## 8. Success metrics
## 9. Assumptions
## 10. Open questions
```

## Quality checklist
- [ ] Every story has at least one happy-path AC and at least one failure/edge AC.
- [ ] ACs are observable and measurable (no "fast", "easy" or "intuitive" without numbers).
- [ ] Every role used exists in the glossary or is flagged.
- [ ] No contradictions between stories. No duplicates of existing PRDs.
- [ ] Permissions per story are stated (who can do this?).
- [ ] Every assumption is labelled.

## Example AC
```
AC1 Given I am signed in with permission to manage records
    When I submit the form with all required fields valid
    Then the record is created, I see a success message, and it appears at the top of the list
AC2 Given a required field is empty
    When I submit
    Then the field shows an inline error and no request is sent
AC3 Given the server responds 409 (duplicate)
    When I submit
    Then I see "<duplicate message>" next to the conflicting field
```

## Acceptance criteria for this skill's output
A developer and a QA engineer can implement and test each story without asking questions, except for the ones listed in Open Questions.
