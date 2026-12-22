---
name: release-management
description: Plan and prepare releases for the API and the Expo mobile app — SemVer, changelog, release checklist, migration ordering, API backward compatibility with installed app versions, mobile versioning (version/buildNumber/versionCode, runtimeVersion), EAS Build/Submit/Update channels and rollback. Use when preparing a release, cutting release notes, or planning a hotfix. Never tags, pushes, builds in the cloud or submits without approval.
---

# Release Management

Mobile specifics are in the pre-installed skills `eas-app-stores`, `eas-update` and `eas-workflows`, and at https://docs.expo.dev/build/introduction/.

## Versioning
- **API**: SemVer `vMAJOR.MINOR.PATCH`. A breaking API change means a new URI version (`/api/v2`), not just a major bump.
- **Mobile**: `version` in the app config is the user-facing SemVer. Build numbers (`ios.buildNumber`, `android.versionCode`) increase monotonically. EAS can manage them remotely (`"appVersionSource": "remote"` with `autoIncrement` in `eas.json`). Confirm in the docs.
- **OTA (EAS Update)**: JS-only changes ship to a channel. Any native change (a new native module, a config plugin, an SDK upgrade) requires a new binary. `runtimeVersion` (for example the `"appVersion"` or `"fingerprint"` policy) keeps updates compatible.

## Compatibility rule
Old app versions stay installed for months. Every API release must keep supporting every mobile version that's still in use, unless a forced-update mechanism exists (that's a product decision and needs a PRD).

## Release checklist
**Scope & docs**
- [ ] Every item in scope is merged. The PRD acceptance criteria are verified.
- [ ] `CHANGELOG.md` has `[Unreleased]` moved to `[x.y.z] - YYYY-MM-DD` (Added/Changed/Fixed/Removed/Security).
- [ ] Release notes are written in `docs/releases/x.y.z.md` (user-facing plus technical).

**Quality gates (run; attach output)**
- [ ] API: tsc, lint, unit, e2e, build, `npm audit --omit=dev`
- [ ] Mobile: tsc, lint, tests, `expo-doctor`, `expo export`
- [ ] `/security-audit` with no open Critical or High findings
- [ ] `/review-code` verdict is Approve

**Database**
- [ ] Migrations reviewed. Backward compatible with the currently deployed API (expand/contract).
- [ ] Backup taken or PITR confirmed before applying.
- [ ] Order: back up, then `migrate deploy`, then deploy the API, then smoke test.

**Mobile**
- [ ] Version and build numbers bumped. `runtimeVersion` strategy checked.
- [ ] The API URL for the target environment is set (`EXPO_PUBLIC_API_URL` per EAS environment/profile).
- [ ] Store metadata and screenshots, if this is a store release.

**Rollback plan**
- API: redeploy the previous image tag. Migrations are designed to be forward-compatible.
- Mobile OTA: republish the previous update or roll back on the channel (`eas update:rollback`, see the `eas-update` skill).
- Mobile binary: you can't un-ship it. Halt the staged rollout in the store consoles and fix forward.

## Actions requiring explicit approval
`git tag`, `git push`, `eas build`, `eas submit`, `eas update`, `supabase link`/`db push` to hosted projects, and any deploy.

## Acceptance criteria
The checklist is complete, with real gate output, a rollback plan and release notes. Each approval-required action is listed for the user rather than executed.
