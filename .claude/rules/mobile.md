---
paths:
  - "mobile/**"
---
# Mobile Rules (Expo / React Native)

Design source: `docs/architecture/MOBILE_APP_SPECIFICATION.md` and `OFFLINE_SYNC_DESIGN.md`.

## Platform
- Expo SDK latest stable, managed workflow (CNG). `ios/`/`android/` are generated and git-ignored.
- Install packages with `npx expo install <pkg>`. Run `npx expo-doctor` after dependency changes. Only approved libraries (D-02).
- Check the installed SDK before using any API. The pre-installed `expo-*` skills and docs.expo.dev are authoritative.

## Routing (Expo Router)
- `src/app/(auth)` holds the signed-out screens. `src/app/(app)` holds the tabs **Rooms · Scan · History · Profile** (spec).
- Screens are thin. Logic lives in feature hooks and the sync engine.

## State
- Server state → TanStack Query. Session/UI state → Zustand (no persistence of tokens).
- Tokens → SecureStore only (`cpm.access_token`, `cpm.refresh_token`, `cpm.expires_at`).
- Offline queue → expo-sqlite `scan_queue`. **Every scan goes through the queue** (one code path).

## Scanning (spec rules)
- A cleaning is recorded **only** through a QR scan with expo-camera. **No manual check-off anywhere.**
- Write to the queue before any network call. `scanId` = `expo-crypto` `randomUUID()`. `scannedAt` = device ISO time.
- A 5 s client debounce on the same QR payload. Validate the `cpm:v1:` prefix.

## UI (the spec says polish is a prerequisite)
- Theme tokens only. Loading, error (with retry) and empty states on **every** screen.
- Lists use FlatList. Accessibility roles and labels, targets ≥ 44 pt, status shown with colour plus text or icon.

## Quality gates
`npm run typecheck -w mobile` · `npx expo lint` · `npm test -w mobile` · `npx expo-doctor` · `npx expo export --platform android`
