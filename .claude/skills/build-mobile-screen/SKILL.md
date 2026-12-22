---
name: build-mobile-screen
description: Workflow command — build or update one Expo Router screen (with its feature hooks, components, states, accessibility and tests) from a design spec and the API contract, via the mobile-developer agent. Invoke as /build-mobile-screen <route or screen name> [design spec path].
argument-hint: "<route e.g. (app)/records/[id]> [docs/architecture/MOBILE_APP_SPECIFICATION.md path]"
---

# /build-mobile-screen

Screen: **$ARGUMENTS**

## Preconditions
- The design spec exists (`docs/architecture/MOBILE_APP_SPECIFICATION.md`) with all its states. If missing, ask whether to run **ui-ux-designer** first.
- The API endpoints the screen uses exist in a Frozen contract.

## Steps
1. Read `.claude/rules/mobile.md`, the design spec, the contract and the existing `src/features/<feature>/` code (reuse hooks and components).
2. Delegate to **mobile-developer** with: the route path, the spec, the endpoints and the acceptance criteria. It should use the pre-installed `expo-router`, `expo-data-fetching` and `expo-animation` skills for the platform details.
3. Required deliverables:
   - a route file in `src/app/...` (thin)
   - query/mutation hooks in `features/<f>/api/`, with a key factory
   - components using theme tokens only
   - the loading, empty, error+retry, offline and success states
   - accessibility roles, labels, states and target sizes
   - tests with RNTL for each state and the main interaction
4. Verify it yourself:
   ```bash
   cd mobile && npx tsc --noEmit && npx expo lint && npm test -- --watchAll=false && npx expo export --platform android
   ```
5. Optional: ask **ui-ux-designer** to review against the spec. Grep for hard-coded colors: `grep -rnE "#[0-9a-fA-F]{3,6}" mobile/src/features mobile/src/app`

## Report
Files changed, states implemented, accessibility notes, gate results, deviations from the spec.

## Done when
All states are implemented and tested, the gates pass with real output, and there's no mock data in production code.
