# Mobile App Specification — `/mobile`

Status: Draft · Stack: Expo SDK (latest stable) · React Native · TypeScript (strict) · Expo Router · Expo SecureStore · expo-camera
Proposed libraries (each needs approval, Q-02): TanStack Query (server state), Zustand (session/UI state), expo-sqlite (offline queue), @react-native-community/netinfo (connectivity), expo-image-manipulator (photo compression), expo-file-system (local photo files), react-native-reanimated (polish, already standard in Expo templates), expo-notifications (bonus).

## 1. Navigation map (Expo Router)

```
src/app/
├── _layout.tsx                 Root: providers (Query, Theme, SafeArea, GestureHandler), session bootstrap, splash
├── (auth)/                     visible only when signed out (Stack.Protected / Redirect)
│   ├── _layout.tsx             Stack
│   ├── login.tsx
│   ├── register.tsx
│   └── forgot-password.tsx
├── (app)/                      visible only when signed in as staff
│   ├── _layout.tsx             Tabs: Rooms · Scan · History · Profile (+ pending-sync badge)
│   ├── rooms/index.tsx         Today's Rooms
│   ├── scan/index.tsx          Camera scanner
│   ├── history/index.tsx       Scan history
│   └── profile/index.tsx       Profile
├── scan/checklist.tsx          modal stack: after a successful scan detection
├── scan/confirmation.tsx       modal stack: result
└── +not-found.tsx
```
Deep link scheme `cleaningplan://` (Q-06 if the password reset opens in the app).

## 2. Screens

Every screen must implement **loading, error (with retry), empty, and success** states (NFR-03), use theme tokens only, and meet the accessibility baseline in §6.

### 2.1 Login `(auth)/login`
- Fields: email, password (show/hide toggle). A primary "Log in" button. Links to "Create account" and "Forgot password?".
- Client validation (Zod, shared schema): email format, password required.
- States: submitting (button spinner, inputs disabled) · error banner (`401` → "Invalid email or password", `429` → "Too many attempts, try again in a minute", network → "No connection") · a session-expired notice when redirected after auto-logout.
- On success: store the tokens in SecureStore, then `GET /auth/me` → if role=staff, go to `(app)/rooms`. If admin, apply Q-26.

### 2.2 Register `(auth)/register`
- Fields: name, email, password, (confirm password, a UX addition). Password policy hint (Q-09).
- On success: if a session is returned, go to Rooms. If email confirmation is required, show the "Check your inbox" screen state.
- `409` → "Couldn't create the account with that email" (generic).

### 2.3 Forgot password `(auth)/forgot-password`
- Field: email. Always shows the same success message after submit (no enumeration).
- The reset link destination is decided in Q-06.

### 2.4 Today's Rooms `(app)/rooms`
Data: `GET /rooms/my` (TanStack Query key `['rooms','my',date]`), merged with the local queue (pending items by `roomId`, resolved through `qrTokenHash`).

```
┌──────────────────────────────────┐
│ Good morning, Sara        ◔ 2   │  greeting · pending-sync chip (count)
│ Thursday, 24 Dec                 │
│ ┌──────────────────────────────┐ │
│ │ 🔍 Search rooms              │ │
│ └──────────────────────────────┘ │
│ [All] [Floor 1] [Floor 2]        │  floor tabs (horizontal scroll)
│ [All 8] [Due 4] [Done 3] [Overdue 1]│ status segmented control with counts
├──────────────────────────────────┤
│ ▌Room 101 · Floor 1              │  left accent = status color
│ ▌08:00 – 09:00        ● Overdue  │  StatusBadge (color + text)
│ ▌Room 102 · Floor 1              │
│ ▌09:00 – 10:00   ⟳ Pending sync  │  queued offline scan overrides status visually
│ ▌Room 201 · Floor 2              │
│ ▌10:00 – 11:00          ✓ Done   │
└──────────────────────────────────┘
 Rooms   Scan   History   Profile      (tab bar; Scan is visually prominent)
```
- Search: client-side, case-insensitive on the room name, debounced 200 ms.
- Filters: floor tabs derived from the data. Status tabs show counts. The search and both filters combine.
- Pull-to-refresh → refetch, and trigger a queue sync too.
- Loading: 6 skeleton rows. Empty (nothing assigned today): illustration + "No rooms scheduled for you today". Empty (filtered): "No rooms match your filters" + "Clear filters". Error: message + Retry, offline variant "You're offline — showing last loaded list" if cached data exists (cache via TanStack Query persistence is **optional**, Q-19).
- Tapping a row: shows the room detail sheet (window, last scan, the "Scan QR" CTA → Scan tab). **No manual "mark done".**
- Ordering: overdue first, then due by window start, then done.

### 2.5 Scan `(app)/scan`
- `CameraView` from `expo-camera` with `barcodeScannerSettings={{ barcodeTypes: ['qr'] }}` and `onBarcodeScanned`.
- Permission states: undetermined → explanation + "Allow camera". Denied → explanation + "Open Settings" (`Linking.openSettings()`).
- Overlay: a viewfinder frame, a torch toggle, an "offline" indicator when there's no connectivity.
- Detection handling:
  1. Parse the payload (QR format in DATABASE §3.2 / Q-20). Invalid format → haptic error + toast "Not a Cleaning Plan QR code".
  2. Client debounce: ignore the same payload for 5 s (Q-15). Pause scanning while processing.
  3. Resolve the room locally: `sha256(token)` against the cached `qrTokenHash` from `/rooms/my` → show the room name (or "Unknown room" if not cached).
  4. Generate `scanId = uuid v4` (`expo-crypto` `randomUUID()`) and `scannedAt = new Date().toISOString()`.
  5. **Persist to the local queue first** (status `pending`), then navigate to the checklist step.
- Haptics on success and error (expo-haptics, standard in Expo).

### 2.6 Checklist & photo `scan/checklist` (modal)
Checklist items come from `checklistTemplate` in `GET /rooms/my`. The server configures them (D-16). The four default items are not confirmed company requirements. The list shown at scan time is stored with the scan, so later changes never alter history.
- Header: the room name (or the "Unverified room" chip if offline and unknown) + the scan time.
- Checklist: toggle rows (items from Q-12). Optional.
- Photo: "Add photo" opens the camera capture (expo-camera `takePictureAsync`, or `expo-image-picker` camera mode, Q-02), shows a preview with retake/remove. Compressed to ≤ 1600 px longest side, JPEG quality 0.7 (Q-13).
- "Confirm" → update the queue item with the checklist + local photo path, then trigger sync (online) → confirmation. "Skip" → same flow without extras.

### 2.7 Confirmation `scan/confirmation` (modal)
- Online + server `created` → ✓ "Cleaning recorded" · room · time · photo upload status.
- Online + server `duplicate` → ✓ "Already recorded" (idempotent success).
- Offline → ⟳ "Saved on this device — will sync automatically" · pending count.
- Server rejection → ✕ the reason (`QR_TOKEN_INVALID`, `ROOM_NOT_ASSIGNED`, …) with guidance. The item is kept as `rejected` (OFFLINE §2, §4). `QR_TOKEN_INVALID` on a rotated code shows "This room's QR code was replaced. Scan the new code." Scans made before the rotation are accepted and never show this message.
- Clock warning: when the last observed device-clock offset exceeds 2 min, show a banner "Your device clock looks wrong. Check the date and time settings." The scan is still saved and flagged on the server (OFFLINE §8, D-17).
- CTA: "Back to rooms" / "Scan another".

### 2.8 History `(app)/history`
- Section "Pending sync" (local queue items: pending, syncing, failed with a reason and a "Retry" for retryable failures, "Dismiss" for permanent ones, Q-14).
- Then the server history `GET /scans/my` with infinite scroll (`useInfiniteQuery`, pageSize 20): room, floor, date/time, checklist summary "3/4", a photo thumbnail (signed URL) or "No photo", an "Outside window" chip if applicable.
- Pull-to-refresh, skeletons, empty ("No cleanings yet — scan a room's QR to get started"), error + retry.

### 2.9 Profile `(app)/profile`
- Avatar initials, name, email, role badge, app version.
- Sync section: last successful sync time, pending/failed counts, "Sync now".
- Theme selector (bonus): System / Light / Dark.
- Log out (confirmation. Warns if pending items exist, see US-E2).

## 3. State & data architecture
| Concern | Where |
|---|---|
| Server data (rooms, history) | TanStack Query. Keys: `['rooms','my',date]`, `['scans','my']`, `['me']` |
| Session (status, user, access token in memory) | Zustand `useSessionStore` (no persistence) |
| Tokens at rest | SecureStore keys `cpm.access_token`, `cpm.refresh_token`, `cpm.expires_at`, stored separately to stay small |
| Offline queue | expo-sqlite DB `cpm.db`, table `scan_queue` (schema in OFFLINE §2) |
| Photos pending upload | `FileSystem.documentDirectory + 'pending-photos/{scanId}.jpg'` |
| Connectivity | NetInfo listener → the sync engine |
| Theme | Zustand UI store, persisted in AsyncStorage (non-sensitive) or SecureStore (Q-02) |

API client (`src/lib/api/client.ts`): base URL `EXPO_PUBLIC_API_URL`, timeout 15 s (AbortController), Bearer token, typed errors matching `{statusCode, error, message, code?}`, 401 handling per Q-05 (single-flight refresh → retry once → auto-logout).

## 4. Session expiry behaviour (depends on Q-05)
- Decode `exp` from the JWT. Schedule a check at `exp - 60 s` and on every foreground event.
- **Option A (recommended):** silent refresh through `POST /auth/refresh`. Auto-logout only when the refresh fails (revoked, expired, or user deleted).
- **Option B (literal spec):** auto-logout exactly at access-token expiry.
- In both: logout clears SecureStore, the session store and the query cache, **keeps the `scan_queue` rows tagged with `user_id`**, and syncs them after the same user logs in again.

## 5. Design system (NFR-01, NFR-02)
- Tokens in `src/theme/tokens.ts`: color (light/dark), spacing 4-pt scale, radius, typography scale (system font or one approved font, Q-24), elevation, motion durations.
- Status colors, always paired with icon + text: due = brand/neutral, done = success green, overdue = danger red, pending sync = amber.
- Components (`src/components/ui`): Screen, Text, Button (primary/secondary/ghost, loading), TextField, SearchField, SegmentedTabs, Chip, StatusBadge, RoomCard, Skeleton, EmptyState, ErrorState, Toast/Snackbar, Sheet.
- Motion: subtle Reanimated transitions (list item enter, scanner success pulse). Respect reduce-motion.
- The brand palette isn't defined by the spec (Q-24). The OrderKing PDF uses a dark navy + coral palette, which could serve as inspiration.

## 6. Accessibility baseline
Touch targets ≥ 44 pt · `accessibilityRole` / `accessibilityLabel` / `accessibilityState` on every control · status never conveyed by color alone · Dynamic Type up to 200% without clipping · camera screen announces the result through `AccessibilityInfo.announceForAccessibility`.

## 7. Mobile environment variables (`mobile/.env.example`)
```
EXPO_PUBLIC_API_URL=http://192.168.x.x:3000      # public by design; no secrets
EXPO_PUBLIC_SUPABASE_URL=                        # only if the mobile uses supabase-js directly (Q-05/Q-06); anon key is public
EXPO_PUBLIC_SUPABASE_ANON_KEY=
```
No service-role key or other secret may ever appear in mobile env (`EXPO_PUBLIC_*` is embedded in the bundle).

## 8. Acceptance checklist (mobile)
- [ ] All screens in §2 have loading, error, empty and success states.
- [ ] No manual check-off path exists.
- [ ] An offline scan → kill app → reopen → online syncs exactly once.
- [ ] Tokens only in SecureStore. Nothing sensitive in logs.
- [ ] Tab bar: Rooms · Scan · History · Profile, with a pending badge.
- [ ] Typecheck, lint and tests are green (TESTING_STRATEGY §3).

## As built (P3, 2026-12-20)
Implemented in `mobile/` (Expo SDK 58): every screen in this spec (login, register, forgot password, Rooms, Scan, checklist, confirmation, History, Profile), with loading, error (with retry) and empty states. There is no manual check-off path. The theme is light only, with the proposed navy/coral palette until Q-24 is answered (dark mode is a bonus). The checklist above is verified by tests except for the on-device items (see TESTING_STRATEGY §12.3).
