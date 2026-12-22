# Admin Dashboard Specification — `/dashboard`

Status: Draft · Stack: React + Vite + TypeScript (strict) + Tailwind CSS (SPEC)
Proposed libraries (approval, Q-02): `@supabase/supabase-js` (auth session + Realtime), React Router (routing), TanStack Query (server state), a toast library (for example `sonner`), `qrcode` (QR rendering), Zod (form validation, shared schemas). Charts aren't required by the spec, so no chart library is needed.

## 1. Pages & routes
| Route | Page | Auth |
|---|---|---|
| `/login` | Login | public |
| `/reset-password` | Set a new password (if Q-06 = dashboard) | public, Supabase recovery session |
| `/` | Dashboard (KPIs, overdue now, live feed bonus) | admin |
| `/rooms` | Rooms list | admin |
| `/rooms/:id` | Room detail: info, QR, schedules | admin |
| `/rooms/print` | Print sheet (one or many rooms) | admin |
| `/proof-trail` | Proof Trail: Scans · Audit log · Overdue/Missed tabs + export + verify | admin |
| `*` | 404 | — |

Layout: a persistent **sidebar** (logo, Dashboard, Rooms & Schedules, Proof Trail, theme toggle (bonus), the signed-in admin + logout), a top bar on tablet with a collapsible sidebar (hamburger at `< lg`). Responsive targets: desktop ≥ 1280 px and tablet 768–1279 px (SPEC). Phone layouts aren't required.

## 2. Authentication flow
1. `/login`: email + password → `supabase.auth.signInWithPassword` (anon key, SPEC "Supabase Auth").
2. Read the `app_role` claim from the access token (and confirm through `GET /auth/me`). If it isn't `admin`, call `signOut()` and show the error toast "This dashboard is for administrators only".
3. Every API call sends `Authorization: Bearer <session.access_token>`. supabase-js auto-refreshes the session.
4. On a `401` from the API, try `supabase.auth.refreshSession()` once, then redirect to `/login?expired=1`.
5. Session storage: supabase-js default (localStorage). XSS mitigations: strict CSP in production, no `dangerouslySetInnerHTML`, React escaping (SECURITY §8).

## 3. Page specifications

### 3.1 Dashboard `/`
```
┌ Sidebar ┬──────────────────────────────────────────────────────────┐
│ ▣ Dash  │ Dashboard                          Thu 24 Dec · 10:42    │
│ ▢ Rooms │ ┌────────────┐ ┌────────────┐ ┌────────────┐             │
│ ▢ Proof │ │Cleanings   │ │Overdue /   │ │Staff on    │             │
│         │ │today   23  │ │missed   3  │ │duty     5  │             │
│         │ │of 31 sched.│ │rooms       │ │            │             │
│         │ └────────────┘ └────────────┘ └────────────┘             │
│         │ Overdue right now                       [View all →]     │
│         │  Room 101 · F1 · 08:00–09:00 · Sara A.   overdue 1h42m   │
│         │ Live scan feed (bonus)                    ● live         │
│         │  10:41  Room 204 · F2 · Omar K.   ✓  📷                  │
└─────────┴──────────────────────────────────────────────────────────┘
```
- KPI definitions are PROPOSED (Q-17):
  - **Cleanings today** = count of scans with `scanned_at` on today's date (facility time zone). Subtitle: "of N scheduled occurrences".
  - **Overdue / missed rooms** = distinct rooms with at least one occurrence today whose window has ended without a valid scan.
  - **Staff on duty** = distinct staff with at least one active schedule occurrence today. Alternative: staff who scanned today.
- Data: `GET /reports/summary` (proposed, Q-08), or composed from `/reports/overdue` + `/scans`.
- "Overdue right now": the top 5 from `/reports/overdue?from=today&to=today`.
- Live feed (bonus): a Supabase Realtime `postgres_changes` INSERT subscription on `public.scans`. New items animate in. Room and staff names are resolved through a cached lookup (rooms/staff queries).
- States: KPI skeletons, a per-card error with retry, an empty feed ("No scans yet today").

### 3.2 Rooms `/rooms`
- A table: Name · Floor · Active · Schedules (count) · Assigned staff (avatars) · QR (thumbnail) · Actions (Edit, Print QR, Regenerate QR, Activate/Deactivate).
- Toolbar: search by name, floor filter, show-inactive toggle, "New room", "Print all QR".
- **Create/Edit room** modal: name (required, 1–100), floor (required, type per Q-10b), active. Zod validation. Toasts on success and error. `409 ROOM_NAME_TAKEN` is shown inline (Q-10b uniqueness).
- **Regenerate QR**: a confirm dialog ("Printed codes for this room will stop working immediately. Scans made with the old code before this moment are still accepted when they sync; scans made with it afterwards are rejected." → wording per Q-11b / D-15) → `PATCH /rooms/:id {regenerateQr:true}` → toast + the new QR shown.
- Skeleton table while loading. An empty state with a "Create your first room" CTA.

### 3.3 Room detail `/rooms/:id`
- Header: name, floor, active toggle, a QR card (rendered client-side from the token with `qrcode`, with Download PNG / Print).
- Schedules table: Frequency (+ days) · Window · Assigned staff · Active · Actions (Edit, Deactivate).
- **Add/Edit schedule** drawer: assigned staff (a searchable select from `GET /staff`, proposed), frequency (Q-10), days of week (if weekly), window start/end (HH:mm pickers, 15-min steps), active. Validation: end > start (Q-10c), staff required.
- Recent scans for the room (last 10) with a link to Proof Trail pre-filtered.

### 3.4 Print sheet `/rooms/print?ids=...`
- A print-optimised page (`@media print`): one card per room, with a QR (≥ 6 cm), the room name, the floor and the instruction "Scan on entry", A4 with 1 or 4 per page (Q-18). Auto-opens `window.print()`.

### 3.5 Proof Trail `/proof-trail`
Shared filter bar: **Room** (select), **Staff** (select), **Period** (date-range presets: Today, Last 7 days, This month, Custom). The filters sync to the URL query string.

Tabs:
1. **Scans**: `GET /scans` paginated. Columns: time (`scanned_at`), synced (`synced_at`, with an "offline +Xm" badge when synced late), room, floor, staff, checklist (n/m with a tooltip), photo (a thumbnail that opens a lightbox through the signed URL), within-window ✓/✕.
2. **Audit log**: `GET /audit` (proposed) paginated. Columns: #id, time, action, actor, scan link, hash (truncated, copy button), prev_hash (truncated).
3. **Overdue / Missed**: `GET /reports/overdue`. Columns: date, room, floor, window, assigned staff, status (overdue|missed), "late scan at" if a scan exists outside the window.

Actions:
- **Export proof**: requires a room + a period (SPEC "per room & period"). Choose CSV or PDF → `GET /reports/proof?roomId&from&to&format` → download with a progress toast.
- **Verify chain**: `GET /audit/verify` → a result banner: ✅ "Chain intact — 1,245 entries verified · head a3f9…" or ⛔ "Chain broken at entry #812" (with details).

States: table skeletons, empty ("No scans in this period"), error + retry, a toast for every action.

## 4. Design system
- Tailwind with a small token layer in `tailwind.config` (`theme.extend.colors`: brand, surface, success, warning, danger. `darkMode: 'class'` for the bonus).
- Components (`src/components/ui`): Button, Input, Select, DateRangePicker, Table (sortable header, sticky), Badge, Card/KpiCard, Modal, Drawer, ConfirmDialog, Skeleton, EmptyState, Toast, Sidebar, Tabs.
- Accessibility: focus rings, keyboard navigation for modals and menus (focus trap, Esc), `aria-*` on custom controls, contrast ≥ 4.5:1, tables with `<th scope>`.

## 5. Environment (`dashboard/.env.example`)
```
VITE_API_URL=http://localhost:3000
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=      # public anon key; RLS protects data. NEVER the service-role key
```

## 6. Acceptance checklist (dashboard)
- [ ] A non-admin can't get past login. Every API call is admin-guarded server-side.
- [ ] Every action shows a toast. Every data view has a skeleton, empty state and error state.
- [ ] QR generation, regeneration and printing work. The printed QR scans in the mobile app.
- [ ] Proof Trail filters, the overdue view, CSV and PDF export, and chain verification all work.
- [ ] Usable at 768 px and 1440 px.
- [ ] Typecheck, lint and tests are green.
