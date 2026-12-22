# Naming Conventions

| Thing | Convention | Example |
|---|---|---|
| Variables, functions | camelCase | `getUserById`, `isLoading` |
| Booleans | `is/has/can/should` prefix | `hasPermission` |
| Types, interfaces, classes, React components | PascalCase | `UserProfile`, `UsersService` |
| Constants (module-level, immutable) | UPPER_SNAKE_CASE | `MAX_PAGE_SIZE` |
| Backend files | kebab-case + role suffix | `rooms.routes.ts`, `rooms.service.ts`, `auth.plugin.ts` |
| Mobile component files | PascalCase | `UserCard.tsx` |
| Mobile hooks | `use` + camelCase | `useUsers.ts` |
| Mobile stores | `<name>.store.ts`, hook `use<Name>Store` | `auth.store.ts` → `useAuthStore` |
| Expo Router routes | kebab-case / `[param]` / `(group)` | `app/(app)/users/[id].tsx` |
| Tests | same name + `.test.ts` (backend, Vitest) / `.test.tsx` (mobile, jest-expo) / `.test.sql` (pgTAP) | `scans.routes.test.ts` |
| Zod schemas (in `shared/`) | `<verb><Entity>Schema`, `<entity>ResponseSchema` (inferred types: `<Verb><Entity>Input`) | `createScanSchema`, `scanResponseSchema` |
| SQL tables | snake_case plural (spec names kept) | `cleaning_schedules`, `audit_log` (spec name) |
| SQL columns | snake_case. API JSON maps them to camelCase | `window_start` → `windowStart` |
| SQL indexes / policies / functions | `<table>_<cols>_idx`, `<table>_<action>_<who>`, verb_noun functions | `scans_room_id_scanned_at_idx`, `scans_select_own_or_admin`, `record_scan` |
| REST paths | kebab-case plural nouns | `/rooms/:id/regenerate-qr` |
| JSON fields | camelCase | `{ "createdAt": "..." }` |
| Env vars | UPPER_SNAKE_CASE; mobile public vars must start with `EXPO_PUBLIC_` | `DATABASE_URL`, `EXPO_PUBLIC_API_URL` |
| Error codes | UPPER_SNAKE_CASE, domain-prefixed | `USER_EMAIL_TAKEN`, `AUTH_TOKEN_EXPIRED` |
| Git branches | `<type>/<short-kebab>` | `feat/user-invite`, `fix/token-refresh` |
| Migrations | Supabase CLI timestamp + snake_case | `20261220120000_core_schema.sql` |

Avoid abbreviations unless they're universal (`id`, `url`, `dto`). Names describe intent, not type (`users`, not `userArray`).
