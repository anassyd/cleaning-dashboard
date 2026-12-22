---
name: prepare-release
description: Workflow command — prepare (not execute) an API and/or mobile release — run all gates, security and code review, verify migrations and compatibility, bump versions, write CHANGELOG and release notes, and output the approval-required commands for the user. Invoke as /prepare-release <version> [api | mobile | both].
argument-hint: "<x.y.z> [api | mobile | both]"
disable-model-invocation: true
---

# /prepare-release

Release: **$ARGUMENTS**

Follow the `release-management` skill. This workflow **prepares** a release. It never tags, pushes, deploys, or runs `eas build/submit/update`.

## Steps
1. **Scope**: list the changes since the last release tag (`git log <last-tag>..HEAD --oneline`) and map them to PRD stories. Flag the unreleased work that's incomplete.
2. **Gates**: run `/test-all` (real output required). Any ❌ blocks the release.
3. **Reviews**: `/security-audit diff` (since the last tag) and `/review-code <last-tag>`. Open Critical or High security findings, or Blockers, block the release.
4. **Database**: list the new migrations, confirm they were reviewed and are backward compatible with the currently deployed API, and confirm the backup step is in the runbook.
5. **Compatibility**: check that the API changes don't break mobile versions still in use (additive only, or a versioned route).
6. **Versions**: propose the bumps (API `package.json`, mobile `version` plus the build-number strategy, `runtimeVersion` policy) and apply the local file edits only after confirming with the user.
7. **Docs**: move CHANGELOG `[Unreleased]` → `[x.y.z] - YYYY-MM-DD` and write `docs/releases/x.y.z.md` (highlights, changes, migrations, known issues, rollback plan).
8. **Hand-off**: print the exact commands for the user to approve and run (tag, push, `supabase db push` to the target project, image build and push, `eas build`/`submit`/`update` with profiles or channels). Don't run them.

## Output to user
Release readiness: **Ready / Blocked**, plus the blocking items, the gate table, review verdicts, migrations, changed files, and the approval-required command list.

## Done when
The readiness verdict is backed by real gate and review results, and the docs are updated. No outward-facing action was taken.
