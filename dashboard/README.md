# Dashboard — Cleaning Plan Manager admin console

React 19 + Vite 8 + TypeScript (strict) + Tailwind CSS 4. Admin-only web app for rooms, schedules, QR codes and the proof trail.
Spec: `docs/architecture/DASHBOARD_SPECIFICATION.md`. API contract: `docs/architecture/API_SPECIFICATION.md` and the shared Zod schemas in `shared/src/schemas/`.

## What it does
| Route | Page |
|---|---|
| `/login` | Sign in with Supabase Auth (email + password). **Admins only**: the `app_role` claim must be `admin`, confirmed by `GET /auth/me`. Anyone else is signed out with a toast |
| `/reset-password` | Landing page of the password-reset email, for any role (D-07). Sets a new password through the recovery session |
| `/` | KPI cards (cleanings today, overdue / missed rooms, staff on duty) from `GET /reports/summary`, "overdue right now", and recent scans today. The live Realtime feed is a bonus and isn't built yet |
| `/rooms` | Rooms table: search, floor filter, show inactive, create / edit, activate / deactivate, QR preview, regenerate QR (with confirmation), print one or all |
| `/rooms/:id` | Room detail: QR card (PNG download, print, regenerate), schedules (add / edit / deactivate in a drawer, D-12 versioning), the last 10 scans |
| `/rooms/print?ids=…` or `?all=1` | A4 print sheet, 1 or 4 codes per page, QR 7 cm (4 per page) or 14 cm (1 per page), name, floor and "Scan on entry". Opens the print dialog by itself |
| `/proof-trail` | Scans, Audit log, and Overdue / Missed tabs, with Room, Staff and Period filters kept in the URL. CSV / PDF proof export per room and period. Audit-chain verification |

Every query has a skeleton, an empty state and an error state with a retry (with the request id). Every action shows a toast.

## Setup
Needs the local stack and the API running (see `backend/README.md`): `npm run db:start -w backend`, then `npm run dev -w backend`.

```bash
# from the repo root
npm install
cp dashboard/.env.example dashboard/.env.local
```
Fill `dashboard/.env.local`:

| Variable | Value |
|---|---|
| `VITE_API_URL` | The API, `http://127.0.0.1:3000` locally |
| `VITE_SUPABASE_URL` | "API URL" from `npx supabase status` in `backend/` (`http://127.0.0.1:54321`) |
| `VITE_SUPABASE_ANON_KEY` | The **anon / publishable** key from `npx supabase status` |

Every `VITE_*` value ships inside the browser bundle and is public. **Never put the service-role / secret key here.** The app refuses to start if the key is a `service_role` JWT or an `sb_secret_` key.

The API only accepts browser calls from origins listed in its `CORS_ORIGINS` (`backend/.env`). The dashboard dev server runs on `http://localhost:5173` (fixed port), which is the value in `backend/.env.example`.

```bash
npm run dev -w dashboard        # http://localhost:5173
```
Sign in with the local demo admin from `backend/README.md` (local seed only, not a secret): `admin@cleaningplan.test` / `Admin-Demo-2026`. Staff accounts are refused.

### Password reset links
The mobile app's "Forgot password" goes through `POST /auth/forgot-password`. The email link lands on `/reset-password` when the API's `PASSWORD_RESET_REDIRECT_URL` is `http://localhost:5173/reset-password` and that URL is allowed in the Supabase Auth redirect list (`backend/supabase/config.jsonc`). Locally the emails are in Mailpit (`npx supabase status` shows its URL).

## Scripts
| Command | What it does |
|---|---|
| `npm run dev -w dashboard` | Vite dev server |
| `npm run typecheck -w dashboard` | `tsc -b` on the app and the Vite config (strict) |
| `npm run lint -w dashboard` | ESLint: `typescript-eslint` strict type-checked + React hooks rules |
| `npm test -w dashboard` | Vitest + Testing Library (jsdom). No network, no Supabase needed |
| `npm run build -w dashboard` | Typecheck, then a production build in `dashboard/dist` |
| `npm run preview -w dashboard` | Serves the build |

## Structure
```
src/
  main.tsx, App.tsx          providers (TanStack Query, router, auth, sonner toasts) and routes
  lib/                       env (Zod), supabase client, jwt claim reader, dates (facility time zone), toast helper
  lib/api/                   the one HTTP client (Bearer token, Zod-parsed responses, single 401 refresh), endpoints, query keys
  components/ui/             UI kit: Button, fields, Modal / drawer, ConfirmDialog, Tabs, Table, Badge, Skeleton, Empty / Error states, icons
  components/layout/         sidebar layout (persistent ≥ 1024 px, slide-in menu below)
  features/auth|dashboard|rooms|proof-trail/   pages and their parts
  styles/index.css           Tailwind import, design tokens (@theme), print rules
```

## Design notes
- **Tokens**: the royal-blue palette of the mobile app (D-42), defined once with Tailwind's `@theme` in `src/styles/index.css` (primary `#1E3F99`, accent `#2563EB`, canvas `#F3F5FC`, white cards with soft shadows). Light only until the theme bonus (D-23).
- **Auth**: supabase-js holds the session (default storage). The API client sends `Authorization: Bearer <access token>`. On a 401 it refreshes the session once (shared between parallel requests), retries once, and otherwise signs out and reloads `/login?expired=1`.
- **Contract**: requests are built and validated with the shared Zod schemas (`createRoomBodySchema`, `createScheduleBodySchema`, `scheduleShapeIssues`, `loginBodySchema`, `passwordSchema`). Every JSON response is parsed with the shared response schemas. The shared package is read from source through a Vite alias and a `paths` entry, so the dashboard never uses a stale `shared/dist`.
- **QR codes** are drawn in the browser with `qrcode` from the API's `qrPayload` (`cpm:v1:<token>`, D-20), error correction M with a quiet zone. The payload prefix is checked before drawing.
- **Times** are shown in the facility time zone (`Africa/Cairo`, D-13). Period filters are facility dates, as the API expects.
- **Room priority and photo** (D-44): the room form has a priority select (default Medium), the rooms table shows a priority chip (High red, Medium amber, Low green) and the room photo thumbnail, and the room page uploads / replaces / removes the photo (JPEG, PNG or WebP, max 5 MB, checked before upload; the API checks the bytes again).
- `react-router` is v7: v8 needs Node ≥ 22.22, and this project allows Node ≥ 22.
