# Security Rules

Baseline: OWASP Top 10, OWASP API Security Top 10 (2023), OWASP MASVS (mobile).

## Secrets
- Secrets live only in environment variables or a secret manager. The repo contains only `.env.example` with placeholders.
- Mobile `EXPO_PUBLIC_*` variables are **embedded in the app bundle and public**. Never put secrets in them, or in `app.json`/`app.config.ts` `extra`.
- Never print secrets in logs, test output, CI logs or chat.

## Backend hardening
- `@fastify/helmet`, a `@fastify/cors` **allow-list** from env (no `*` with credentials), `@fastify/rate-limit` globally plus stricter limits on auth routes.
- Request body size limits. Pagination caps (`pageSize ≤ 100`).
- Zod `.strict()` schemas on every route (see `validation.md`). RLS on every table, and the backend uses the caller's JWT.
- Global auth guard, deny by default (see `auth.md`).
- Response schemas only (Zod response shape). Never return raw database rows with sensitive fields.
- Parameterized queries only. No `$queryRawUnsafe` with input.
- Swagger UI disabled or protected in production (env flag).
- File uploads (if required later): validate type by content, enforce size limits, store outside the web root with randomized names.

## Data protection
- Collect the minimum PII. Mark PII fields in the data-model doc.
- TLS everywhere outside local dev. DB connections use SSL in non-local environments.
- Backups are encrypted, with restores tested (see the runbooks).

## Mobile
- Tokens only in SecureStore. No sensitive data in AsyncStorage, logs or screenshots of sensitive screens where the PRD requires it.
- Validate deep links. Never trust route params for authorization.
- HTTPS-only API base URL in non-dev builds.

## Supply chain
- Commit lockfiles. Run `npm audit --omit=dev` in CI. High or critical findings block a release unless explicitly accepted.
- Add dependencies only from reputable, maintained sources. Justify each new production dependency.

## Docker
- Non-root user, minimal base image, no secrets in layers or build args, `.dockerignore` excludes `.env`, `.git` and `node_modules`.
