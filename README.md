# Cleaning Plan Manager

Cleaning staff scan a room's QR code when they clean it. The scan becomes a timestamped, tamper-evident proof record that admins check against the cleaning schedule.

| Project | Stack | README |
|---|---|---|
| `mobile/` | Expo (SDK 58), React Native, Expo Router, SecureStore, expo-camera, expo-sqlite offline queue | [mobile/README.md](mobile/README.md) |
| `backend/` | Node.js, Fastify, TypeScript, Zod, Supabase (PostgreSQL, Auth, Storage; no ORM) | [backend/README.md](backend/README.md) |
| `dashboard/` | React (Vite), TypeScript, Tailwind CSS, supabase-js | [dashboard/README.md](dashboard/README.md) |
| `shared/` | Zod schemas and types shared by all three (the API contract) | — |

## Architecture

```mermaid
flowchart LR
  M[Mobile app<br/>Expo] -- REST + JWT --> A[Fastify API]
  D[Admin dashboard<br/>React] -- REST + JWT --> A
  D -- Auth, Realtime --> S
  M -. Google OAuth .-> S
  A -- caller's JWT, RLS --> S[(Supabase<br/>Postgres + Auth + Storage)]
```

- **Row Level Security everywhere:** the API forwards each caller's JWT to Supabase, so RLS applies to every query. Roles (`staff`, `admin`) come from the `app_role` claim.
- **Business writes run in Postgres functions** (`record_scan`, `sync_scans`, …). Each one writes its row and its audit entry in a single transaction. The audit log is a hash chain, so tampering can be detected (detectable, not prevented, against a database superuser).
- **Offline first:** every scan goes into a SQLite queue on the device before any network call. Each scan has a client-made `scan_id`, which makes the sync idempotent.
- Design and decisions are in [`docs/architecture/`](docs/architecture/); start with `DECISIONS.md`.

## Quick start (local)

Requirements: Node.js 22.12 or newer, and Docker running.

```bash
npm install                     # from the repo root (npm workspaces)
npm run db:start -w backend     # local Supabase stack in Docker
npm run db:reset -w backend     # migrations + demo seed
npm run build -w backend && npm run start -w backend   # API on http://localhost:3000
npm run dev -w dashboard        # dashboard on http://localhost:5173
cd mobile && npx expo start     # open in Expo Go
```

Each sub-project needs its own `.env` (copy its `.env.example`). The sub-READMEs list the exact values.

## Demo credentials (local stack only)

These accounts are created by the local seed. They're for local demos only and must never be used in production or on a hosted Supabase project (D-29).

| Role | Email | Password |
|---|---|---|
| Admin (dashboard) | admin@cleaningplan.test | Admin-Demo-2026 |
| Staff (mobile) | staff@cleaningplan.test | Staff-Demo-2026 |
| Staff (mobile) | staff2@ / staff3@ / staff4@cleaningplan.test | Staff-Demo-2026 |

## Demo videos

- Walkthrough (4–5 min): _link to be added_
- Strength Showcase — Mobile Application (2–3 min): _link to be added_
