# Mobile — Cleaning Plan (Expo)

The staff app: today's rooms, QR scanning with expo-camera, an offline scan queue that syncs by itself, a checklist and proof photo, and the scan history.

Expo SDK 58 · React Native · TypeScript (strict) · Expo Router · SecureStore · expo-sqlite · TanStack Query · Zustand. Runs in **Expo Go** (no custom build needed).

## How it works
- **Every scan goes through the device queue** (expo-sqlite), online or offline: one code path. The scan is saved before any network call, so it is never lost.
- Each scan gets a **scanId** (UUID) once, when it is captured. Every retry sends the same scanId, so the server records it once (idempotency). A retry after a lost answer comes back as `duplicate`.
- The queue syncs **by itself**: when the network comes back, when the app returns to the foreground, after login, and every 60 s while something is waiting. Failures back off (5 s doubling, up to 15 min). Refused scans are shown with the reason, and never retried in a loop.
- Photos upload **after** their scan is on the server. A refused photo never cancels the cleaning.
- Tokens live only in **SecureStore**. The session renews itself; you are logged out only when it can't be renewed. Logging out keeps the queue, which syncs after the same user logs in again.
- A cleaning counts **only** through a QR scan. There is no manual check-off.

## Prerequisites
- Node.js 22.12+
- The backend running (`backend/README.md`): the local Supabase stack and the API on port 3000.
- A phone with **Expo Go** on the same Wi-Fi as your computer, or an Android emulator / iOS simulator.

## Setup
```bash
npm install                      # from the repository root (npm workspaces)
cp mobile/.env.example mobile/.env
```
In `mobile/.env`, set `EXPO_PUBLIC_API_URL` to your computer's **LAN address** and the API port, for example `http://192.168.1.10:3000`. A phone can't reach `localhost` on your computer. The value is public (it is embedded in the app): never put a secret in it.

## Run
```bash
npm run start -w mobile          # builds shared/, then starts Expo. Scan the QR code with Expo Go.
```
Log in with the demo staff account from `backend/README.md` (`staff@cleaningplan.test`). Admin accounts are refused on the phone: admins use the web dashboard.

## Quality gates
| Command | What it checks |
|---|---|
| `npm run typecheck -w mobile` | TypeScript strict (builds `shared/` first) |
| `cd mobile && npx expo lint` | ESLint (eslint-config-expo, no `console`) |
| `npm test -w mobile` | 122 unit and component tests (jest-expo, Testing Library), no network |
| `npm run test:integration -w mobile` | 9 tests: the app's own session, API client and sync engine against the **real** API and the local Supabase stack. Needs `npm run build -w backend` and the stack running |
| `cd mobile && npx expo-doctor` | Expo project health |
| `npm run export -w mobile` | Builds the Android JavaScript bundle into `mobile/dist` |

## Folder layout
```
src/app/            routes only (Expo Router): (auth) screens, (app) tabs (Home, History, Scan, Profile, Sync), checklist and confirmation modals, settings/about/help pages
src/features/       auth · rooms · scan · history · profile · sync (queue, engine, triggers)
src/lib/            API client and endpoints, services container, stores, clock offset, env, logger
src/components/ui/  design-system components
src/theme/          design tokens
integration/        tests against the real API
```
