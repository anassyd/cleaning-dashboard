---
name: analyze-requirements
description: Workflow command — turn a feature idea or raw notes into a draft PRD with user stories, Given/When/Then acceptance criteria, NFRs, priorities and explicit open questions, via the product-manager agent. Invoke as /analyze-requirements <feature description or notes file>.
argument-hint: "<feature description | path to notes>"
---

# /analyze-requirements

Input: **$ARGUMENTS**

## Steps
1. If the input is a file path, read it. Read the existing `docs/architecture/` (glossary, backlog, related PRDs).
2. Delegate to the **product-manager** agent with: the input verbatim, the related PRD paths, and the instruction to follow the `requirements-analysis` skill and **never invent business rules**.
3. Review the returned PRD:
   - Every story has a happy-path AC and a failure AC.
   - Assumptions are labelled, and unknowns are in Open Questions.
   - No invented roles, entities or fields.
4. Fix any gaps (or send it back to the agent) and save it to `docs/architecture/PRD.md` with `Status: Draft`.
5. Update `docs/architecture/IMPLEMENTATION_ROADMAP.md` and `glossary.md` if needed.

## Output to user
- PRD path, story list with priorities.
- **Open questions** (numbered, with options), which the user must answer before design starts.
- Suggested next step: `/design-architecture docs/architecture/PRD.md` after the PRD is approved.

## Done when
The PRD is saved as a Draft, and the open questions are presented. The PRD is never marked Approved on the user's behalf.
