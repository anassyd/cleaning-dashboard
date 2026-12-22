# System Architecture — Cleaning Plan Manager

Status: Draft · Related: `PRD.md`, `API_SPECIFICATION.md`, `DATABASE_DESIGN.md`, `SECURITY_ARCHITECTURE.md`

## 1. Context diagram

```mermaid
flowchart LR
  staff([Cleaning staff])
  admin([Admin])

  subgraph Mobile["/mobile — Expo React Native (TS, Expo Router)"]
    MUI[Screens: Auth · Rooms · Scan · History · Profile]
    MQ[(Offline scan queue<br/>expo-sqlite + photo files)]
    MSS[(Expo SecureStore<br/>access + refresh token)]
    MSYNC[Sync engine<br/>NetInfo · AppState · backoff]
    MUI --> MQ
    MSYNC --> MQ
  end

  subgraph Dashboard["/dashboard — React + Vite + Tailwind (TS)"]
    DUI[Pages: Login · Dashboard KPIs · Rooms & Schedules · Proof Trail]
    DRT[Realtime scan feed<br/>bonus]
  end

  subgraph Backend["/backend — Fastify (TS)"]
    PLG[Plugins: helmet · cors · rate-limit · multipart ·<br/>Zod type provider · auth · error handler]
    MOD[Modules: auth · rooms · schedules · scans · reports · audit]
    JOB[Overdue notifier job<br/>bonus]
    PLG --> MOD
  end

  subgraph Supabase["Supabase"]
    AUTH[Supabase Auth<br/>+ Custom Access Token Hook → app_role claim]
    PG[(PostgreSQL<br/>tables · RLS · SECURITY DEFINER RPCs ·<br/>audit hash-chain trigger)]
    ST[(Storage<br/>private bucket scan-photos)]
    RT[Realtime<br/>postgres_changes on scans]
  end

  EXPO[Expo Push Service<br/>bonus]

  staff --> MUI
  admin --> DUI
  MSYNC -- "HTTPS JSON + Bearer JWT" --> PLG
  MUI -- "HTTPS JSON + Bearer JWT" --> PLG
  DUI -- "HTTPS JSON + Bearer JWT" --> PLG
  DUI -- "signInWithPassword / session" --> AUTH
  DRT -- "WebSocket (admin JWT, RLS)" --> RT
  MOD -- "supabase-js (user JWT → RLS) · rpc()" --> PG
  MOD -- "auth API (signUp, signIn, reset, refresh)" --> AUTH
  MOD -- "upload / createSignedUrl" --> ST
  JOB -- "push tickets" --> EXPO
  EXPO -. push .-> Mobile
  AUTH -. "reset email link" .-> staff
```

## 2. Key architectural decisions (summary; details in the linked docs)

| # | Decision | Rationale | Doc |
|---|---|---|---|
| AD-01 | The backend calls Supabase **with the caller's JWT**, so RLS applies to every query. The service-role key is used only for privileged auth/storage admin operations and the seed script | Defense in depth: an API bug can't leak cross-user data | SECURITY §3 |
| AD-02 | Scan writes and audit-log appends happen **inside PostgreSQL functions** (`record_scan`, `sync_scans`, `attach_scan_photo`) | Atomicity: the scan and its audit entry commit together, and idempotency is enforced by the PK | DATABASE §5, OFFLINE §5 |
| AD-03 | `scans.id` = the client-generated UUID (`scan_id`), used as the primary key | The spec requires it. It gives natural idempotency (`ON CONFLICT (id)`) | OFFLINE §4 |
| AD-04 | The role travels as the custom JWT claim `app_role` (Supabase Custom Access Token Hook) and is read by both the Fastify guards and the RLS policies | The spec requires "RLS + JWT role claim". It avoids the reserved `role` claim | SECURITY §2 |
| AD-05 | Audit hash chain: SHA-256 computed in a `BEFORE INSERT` trigger under an advisory lock, verified by a SQL function | A single canonicalization (Postgres) for both writing and verifying. Concurrency-safe ordering | AUDIT §3 |
| AD-06 | Staff never receive `qr_token` values. `GET /rooms/my` returns `sha256(qr_token)` so the app can recognise a room offline | Prevents staff from "scanning" without being in the room, while still giving offline UX | OFFLINE §3 |
| AD-07 | Mobile offline queue in **expo-sqlite**, photos in the app document directory, tokens in SecureStore | Transactional, durable queue. SecureStore is meant for small secrets only | OFFLINE §2 |
| AD-08 | Schedule status (`due/done/overdue`) and missed cleanings are **computed** from schedules and scans in the facility time zone, not stored | There's no cron dependency for correctness, and the result always reflects the data | DATABASE §6 |
| AD-09 | Photo upload goes through the backend (multipart → validation → Storage). Reads use short-lived signed URLs | The spec route is `POST /scans/:id/photo`. Server-side validation of type and size | SECURITY §6 |
| AD-10 | The dashboard uses supabase-js for login, session and Realtime, and the **backend API for all data** | Satisfies "Supabase Auth" login and the Realtime bonus. One business-logic path | DASHBOARD §2 |

## 3. Repository layout (SPEC [P4] mandates the three top-level sub-projects)

```
/
├── mobile/        Expo app (Expo Router)            README.md · .env.example
├── backend/       Fastify API + supabase/ (migrations, seed, tests)   README.md · .env.example
├── dashboard/     React + Vite + Tailwind           README.md · .env.example
├── shared/        (PROPOSED, Q-03) Zod schemas + TS types shared by all three
└── docs/          specification, architecture, ADRs
```
Where `supabase/` (migrations, `config.jsonc`, pgTAP tests, `seed.sql`) lives is decided in Q-04. The proposal is `backend/supabase/`.

## 4. Request flow — online scan

```mermaid
sequenceDiagram
  autonumber
  participant App as Mobile app
  participant API as Fastify
  participant DB as Postgres (RLS)
  App->>App: generate scan_id = uuid v4, scanned_at = now()
  App->>API: POST /scans {scanId, qrToken, scannedAt, checklist?}  (Bearer JWT)
  API->>API: verify JWT (JWKS) · app_role=staff · Zod
  API->>DB: rpc record_scan(...) as the user
  DB->>DB: validate token/room/assignment/time · INSERT ... ON CONFLICT (id) DO NOTHING
  DB->>DB: on insert: audit_log INSERT → trigger computes hash chain
  DB-->>API: {result: created|duplicate, scan}
  API-->>App: 201 created / 200 duplicate
  opt photo
    App->>API: POST /scans/:id/photo (multipart)
    API->>DB: Storage upload scan-photos/{uid}/{scanId}.jpg + rpc attach_scan_photo
  end
```
The offline flow is in `OFFLINE_SYNC_DESIGN.md`.

## 5. Environments
- **Local:** Supabase CLI local stack (Docker), or a hosted dev project (Q-04). Backend on `localhost:3000`. Dashboard through Vite dev server. Mobile through Expo Go or a development build. Expo Go is enough for `expo-camera`, `expo-sqlite` and `expo-secure-store`. Push notifications need a development build, so the bonus needs one (Q-21).
- **Submission:** nothing gets deployed (this is a challenge). Graders run it locally from the READMEs. Hosted deployment is out of scope unless you approve it.
