---
name: review-code
description: Workflow command — run a project-standards code review (architecture, contract compliance, correctness, performance, tests, docs) on a diff, branch or path via the code-reviewer agent, and produce a severity-ranked report with a verdict. Invoke as /review-code [base-branch | path | 'staged']. For a generic bug-hunting review the built-in /code-review is also available.
argument-hint: "[base branch e.g. main | path | staged]"
---

# /review-code

Scope: **$ARGUMENTS** (default: `main...HEAD`. If there's no git repo, use the paths the user names).

## Steps
1. Determine the diff:
   - a branch: `git diff --stat <base>...HEAD`
   - `staged`: `git diff --cached --stat`
   - a path: review the files under it
   - no git: ask which files, or review the paths given
2. Delegate to **code-reviewer** with: the scope, the changed-file list, the related PRD and contract paths, and the instruction to follow `code-review-standards`.
3. If the diff touches auth, permissions, tokens or PII, also run `/security-audit diff` **in parallel** (both reviewers are read-only, so there's no conflict).
4. If the diff touches `backend/supabase/`, also run `/review-database migrations`.
5. Check the reviewer's Blocker and Major findings yourself by opening the cited lines. Drop the findings you can't confirm.
6. Save the report to `docs/reviews/code-YYYY-MM-DD-<scope>.md` (when `docs/` exists).

## Output to user
Verdict, the confirmed findings by severity (with `file:line` and the fix), the gate output (tsc and lint), and the recommended next steps. Offer to route the fixes to the owning agents. Don't apply them without being asked.

## Done when
Every changed file was reviewed, the findings were confirmed, and the verdict is consistent with the findings.
