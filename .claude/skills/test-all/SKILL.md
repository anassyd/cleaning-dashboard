---
name: test-all
description: Workflow command — run every applicable quality gate (typecheck, lint, pgTAP DB tests, unit/integration tests, builds, npm audit) for backend, mobile and dashboard and report real results in a table; investigate failures without weakening tests. Invoke as /test-all [backend | mobile | dashboard | all].
argument-hint: "[backend | mobile | dashboard | all]"
---

# /test-all

Target: **$ARGUMENTS** (default: all)

Run the commands yourself and capture the real output. A sub-project or script that doesn't exist yet is reported as **"not configured"**, never as passed.

## backend
```bash
npm run typecheck -w backend
npm run lint -w backend
cd backend && npx supabase status    # stack must be running; if not: npx supabase start
npx supabase test db
cd .. && npm test -w backend
npm run build -w backend
npm audit --omit=dev -w backend
```
If Docker or the Supabase stack isn't running, report that the DB and integration tests were skipped, and why.

## mobile
```bash
npm run typecheck -w mobile
(cd mobile && npx expo lint)
npm test -w mobile
(cd mobile && npx expo-doctor && npx expo export --platform android)
```

## dashboard
```bash
npm run typecheck -w dashboard
npm run lint -w dashboard
npm test -w dashboard
npm run build -w dashboard
```

## On failure
Classify each failure: a test bug, a product bug, or an environment problem. Route product bugs to the owning agent, or fix trivial ones and re-run. **Never** skip, delete or loosen tests, add `@ts-ignore`, disable lint rules, or relax RLS to get green.

## Report
A table with Gate · Project · Command · Result (✅ / ❌ / ⏭ with a reason / not configured), then the totals and the next actions.
