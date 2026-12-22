---
name: docker-and-deployment
description: Local infrastructure and deployment preparation — Supabase CLI local stack (Docker), environment files and .env.example per sub-project, root npm workspace scripts, optional Dockerfile for the Fastify API, CI pipeline design (GitHub Actions with Supabase CLI), health checks and backup notes. Use for environment, CI/CD, Docker or ops tasks. Never deploys or links hosted projects without approval.
---

# Docker, Environments & Deployment Preparation

The spec's deliverable is source code plus videos. **There's no required deployment.** Graders run the project locally from the READMEs.

## Local stack
- Supabase runs locally through the **Supabase CLI** (Docker): `cd backend && npx supabase start`. `npx supabase status` prints the local API URL, DB URL, anon key and service-role key (local dev values only).
- The backend runs with `npm run dev -w backend`. The dashboard with `npm run dev -w dashboard`. Mobile with `npx expo start` in `mobile/` (the device must reach the backend's LAN IP).

## Environment files (spec: ".env for all secrets")
| File | Contents |
|---|---|
| `backend/.env.example` | `PORT`, `HOST`, `NODE_ENV`, `LOG_LEVEL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` (only if HS256), `CORS_ORIGINS`, `PASSWORD_RESET_REDIRECT_URL`, `SIGNED_URL_TTL_SECONDS` |
| `mobile/.env.example` | `EXPO_PUBLIC_API_URL` (public) |
| `dashboard/.env.example` | `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public) |
The real `.env` files are git-ignored. Never commit hosted-project keys.

## Optional API container (only if requested)
A multi-stage `backend/Dockerfile` on `node:22-bookworm-slim`, running as the non-root `node` user, `npm ci --omit=dev` in the runtime stage, `CMD ["node","dist/server.js"]`. `.dockerignore`: `node_modules`, `.env*`, `dist`, `supabase/.temp`.

## CI outline (GitHub Actions, create when approved)
```yaml
jobs:
  backend:
    steps: [checkout, setup-node 22 (cache npm), npm ci,
            supabase/setup-cli action, (cd backend && supabase start),
            npm run typecheck -w backend, npm run lint -w backend,
            (cd backend && supabase test db), npm test -w backend, npm run build -w backend]
  mobile:    [npm ci, typecheck, expo lint, test]
  dashboard: [npm ci, typecheck, lint, test, build]
```
Verify the action names and versions against the official Supabase CLI docs before writing them.

## Approval required
`supabase link`, `supabase db push`, creating hosted projects, any deploy, `eas build`/`submit`/`update`, `docker compose down -v` or volume deletion.

## Backups (production note for the README)
On a hosted Supabase project, use its managed backups or PITR. For manual dumps, `supabase db dump` (check the flags) or `pg_dump`. Restores must be tested on a non-production database.
