---
paths:
  - "dashboard/**"
---
# Dashboard Rules (React + Vite + TypeScript + Tailwind)

Design source: `docs/architecture/DASHBOARD_SPECIFICATION.md`.

- **Admin only:** after sign-in, check the `app_role` claim (and `/auth/me`). Non-admins are signed out. The server enforces it anyway.
- Auth and Realtime go through `@supabase/supabase-js` with the **anon key only**. All data comes from the backend API with `Authorization: Bearer <access token>`.
- Server state → TanStack Query. Routing → React Router. Forms validate with the shared Zod schemas.
- **Tailwind utility classes throughout** (spec). Tokens in `tailwind.config` / CSS variables. `darkMode: 'class'` is reserved for the bonus.
- Every data view has a loading skeleton, an empty state and an error state with a retry. **Every action shows a toast** (spec).
- Responsive desktop (≥ 1280) and tablet (768–1279), with a sidebar navigation (spec).
- No `dangerouslySetInnerHTML`. Never put secrets in `VITE_*` variables (they're public).
- Quality gates: `npm run typecheck -w dashboard` · `npm run lint -w dashboard` · `npm test -w dashboard` · `npm run build -w dashboard`.
