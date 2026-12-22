# Security Architecture

Status: Draft · Baseline: OWASP API Security Top 10 (2023), OWASP MASVS (mobile), Supabase security guidance.
The spec weights security at 10%: "Auth, RLS, input validation, no leaks" [P5].

## 1. Trust boundaries & threat model (STRIDE-lite)

```mermaid
flowchart LR
  subgraph Untrusted
    M[Mobile app / device]
    D[Dashboard in browser]
  end
  subgraph Trusted["Trusted (server-side)"]
    API[Fastify API<br/>holds service-role key]
    DB[(Postgres + RLS)]
    ST[(Storage private)]
    AU[Supabase Auth]
  end
  M -- JWT --> API
  D -- JWT --> API
  D -- anon key + JWT --> AU
  D -- JWT (Realtime) --> DB
  API -- user JWT --> DB
  API -- user JWT / service role (admin ops only) --> ST
```

| Threat | Example | Mitigation |
|---|---|---|
| Spoofing | Forged JWT, stolen token | Signature verification (JWKS), `iss`/`aud`/`exp` checks, short access TTL, SecureStore, HTTPS outside local |
| Spoofing | Fake cleaning without being in the room | Scans require the room's secret QR token. Staff never receive tokens through the API (AD-06). Residual risk: a photographed QR (§5.3) |
| Tampering | Edit or delete scans or audit entries | No UPDATE/DELETE policies on scans. Audit log append-only for application roles (REVOKE + triggers) plus hash chain plus verification. **Tamper-evident, not tamper-proof: a database owner can defeat it (AUDIT §7).** |
| Tampering | Mass assignment (`user_id`, `role` in a body) | Zod `.strict()` schemas. `user_id` always comes from `auth.uid()` inside the RPC. Role changes are blocked by a trigger |
| Repudiation | "I did clean it" / "I didn't" | Audit trail with actor, server time, client time and a hash chain |
| Info disclosure | Cross-user data, QR tokens, photos, stack traces | RLS on every table, per-request user-JWT client, private bucket plus signed URLs, a generic 5xx body, log redaction |
| Info disclosure | Account enumeration | Generic login, register and forgot messages, plus rate limits |
| DoS | Brute force login, huge uploads, giant sync batches | `@fastify/rate-limit`, a body limit, a 5 MB photo limit, ≤ 100 items per sync, pagination caps |
| Elevation | Staff calling admin routes or RPCs | Fastify `requireRole('admin')` guard **and** RLS / function checks (`is_admin()`), defense in depth |

## 2. Authentication

### 2.1 Identity provider
Supabase Auth (email + password). The backend proxies register, login and forgot-password (spec routes). The dashboard signs in with supabase-js directly (spec: "Login — Supabase Auth").

### 2.2 Token verification in Fastify
- Plugin `auth` decorates `request.user = { id, email, role }`.
- Verify the access token **locally** with the project's JWKS (`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`) for projects using asymmetric signing keys (for example `jose` `createRemoteJWKSet` + `jwtVerify`), or with the legacy HS256 JWT secret for projects on symmetric keys. Check `iss = ${SUPABASE_URL}/auth/v1`, `aud = 'authenticated'`, `exp`. Which one applies depends on the project's key setup (Q-04). Confirm against the Supabase docs at implementation time.
- Alternative or extra: `supabase.auth.getUser(token)` (a network call, which also catches revoked sessions). Use it only for sensitive admin mutations, if latency allows.
- Authorization role = the custom claim `app_role` (§2.3). A missing claim means 403.

### 2.3 Role claim (SPEC: "Supabase RLS + JWT role claim")
- A **Custom Access Token Hook** (the Postgres function `public.custom_access_token_hook`, enabled in Supabase Auth → Hooks) reads `profiles.role` and adds `"app_role": "staff"|"admin"` to every access token.
- The reserved `role` claim (the Postgres role `authenticated`) is **not** overwritten.
- RLS reads `auth.jwt() ->> 'app_role'` (through `is_admin()`). Fastify reads the same claim.
- Staleness: a role change applies at the next refresh (≤ the access TTL). Proposal: keep the Supabase default (3600 s) or lower it to 900 s (Q-05).

### 2.4 Registration, login, reset hardening
- Register: role **always** `staff` (trigger). Email lowercased. Name trimmed. Password policy in Q-09 (min 8, max 72). Duplicate email gets a generic 409.
- Login: generic 401 `INVALID_CREDENTIALS`. Rate limit 5/min per IP+email.
- Forgot: constant 202 response. 3/min per IP. `redirectTo` must be in Supabase's allowed Redirect URLs.
- Review Supabase's own Auth rate limits and password settings in the project config.

### 2.5 Session handling
| Client | Storage | Expiry handling |
|---|---|---|
| Mobile | SecureStore: `cpm.access_token`, `cpm.refresh_token`, `cpm.expires_at` (separate small values) | Q-05: silent refresh (recommended) or strict logout. Logout clears tokens and caches, **keeps the scan queue** |
| Dashboard | supabase-js session (localStorage) | auto-refresh. A 401 from the API triggers one refresh, then logout |
Logout calls the proposed `POST /auth/logout` to revoke the refresh token server-side.

## 3. Authorization — layered
1. **Fastify route guard**: `preHandler: [authenticate, requireRole('admin')]` (matrix in USER_ROLES §2).
2. **Per-request Supabase client with the caller's JWT** (`global.headers.Authorization`), so PostgREST applies **RLS as that user**. The API can't read what the user couldn't.
3. **RLS policies** on every table (DATABASE §7).
4. **SECURITY DEFINER RPCs** for writes that need cross-table validation (scans, audit). Each re-checks `auth.uid()` and the role, sets `search_path = ''`, and has `execute` revoked from `anon`/`public`.
5. **Service-role key**: backend env only. Used **only** for the seed script and Auth admin operations (session revocation). Never sent to any client, never logged.

## 4. Input validation
- Zod on every route: params, querystring, body **and response**. Response schemas prevent accidental field leaks such as `qr_token` on staff routes.
- `.strict()` objects. String length bounds. UUID formats. ISO datetimes with an offset. Enums. Max array sizes (checklist ≤ 20, sync ≤ 100).
- Env validated with Zod at boot. The server refuses to start on an invalid config.
- DB CHECK constraints duplicate the critical invariants (window order, frequency/days, name length).

## 5. QR token security
### 5.1 Generation
32 random bytes from a CSPRNG (`gen_random_bytes` / Node `crypto.randomBytes`), base64url, 256 bits. It's not derived from the room ID or name.
### 5.2 Exposure rules
- Only admins get `qr_token` (`GET /rooms`, room detail, print).
- Staff get `qrTokenHash = sha256(token)` (one-way) for offline room recognition.
- Tokens are never logged (pino redaction on `qrToken`). They're deleted from the local queue after sync.
- Regenerating retires the old token (kept in `room_qr_tokens`, D-15). It is rejected for every scan made after the rotation, and still accepted for scans made before it (OFFLINE §10). Audit `qr_regenerated`.
### 5.3 Residual risk (documented; mitigation not in the spec)
A staff member could photograph a printed QR and "scan" it elsewhere. Possible future mitigations, **not** to be built without approval: rotating QR, GPS or Wi-Fi proximity, NFC, a mandatory photo. Tracked in Q-11.

## 6. Photo upload & private storage (SPEC: private bucket, signed URLs)
- Bucket `scan-photos`, **public = false**, with bucket-level `file_size_limit` 5 MB and `allowed_mime_types` image/jpeg, image/png, image/webp.
- `POST /scans/:id/photo`: `@fastify/multipart` with `limits.fileSize`, a single file → **magic-byte check** (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF….WEBP`) → owner check through RLS → `storage.from('scan-photos').upload('{uid}/{scanId}.{ext}', buf, { contentType, upsert: false })` with the **user's JWT** (storage RLS: own folder only) → `attach_scan_photo` RPC. If the RPC fails, the uploaded object is removed.
- Object keys are server-chosen (never the client filename), so there's no path traversal.
- EXIF/GPS: the device re-encodes with `expo-image-manipulator` before upload (re-encoding normally drops metadata, verify it in testing). Server-side re-encoding with `sharp` is optional (Q-13b).
- Reads: `createSignedUrl(path, ttl)`. TTL 600 s on mobile and 900 s on the dashboard (`SIGNED_URL_TTL_SECONDS`). Raw paths are never returned.

## 7. Secrets & configuration (SPEC: ".env for all secrets")
| Sub-project | `.env.example` (placeholders only; real `.env` git-ignored) |
|---|---|
| backend | `PORT`, `NODE_ENV`, `LOG_LEVEL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` (legacy projects only), `CORS_ORIGINS`, `PASSWORD_RESET_REDIRECT_URL`, `SIGNED_URL_TTL_SECONDS`, `EXPO_ACCESS_TOKEN` (push bonus, optional) |
| mobile | `EXPO_PUBLIC_API_URL` (+ Supabase URL / anon key only if needed). **Public by design** |
| dashboard | `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. **Public by design** |
The anon key is public, and RLS protects the data. The service-role key exists **only** in `backend/.env`.

## 8. Transport, headers, browser
`@fastify/helmet` · `@fastify/cors` allow-list (dashboard origin only) · HTTPS outside local · dashboard: no `dangerouslySetInnerHTML`, CSP recommended if deployed. A supabase-js session in localStorage is acceptable for this scope.

## 9. Output safety
- **CSV injection**: prefix any cell starting with `=`, `+`, `-`, `@`, tab or CR with `'`. RFC 4180 quoting.
- PDF: rendered from DB values with a PDF library. No HTML-to-PDF of user input.
- Error handler: known errors become `{statusCode, error, message, code}`. Unknown errors become 500 "Internal server error" (the stack goes only to the logs).

## 10. Logging & privacy
- Fastify's built-in pino logger with `redact`: `req.headers.authorization`, `*.password`, `*.refreshToken`, `*.accessToken`, `*.qrToken`.
- A request ID per request, returned as `x-request-id`.
- Business events: login success/failure, scan created/duplicate/rejected (with codes), QR regenerated, chain verification result.
- Clients: no tokens or PII in `console.*` in production builds.

## 11. Security requirements checklist (gate before "done")
- [ ] RLS enabled on **all** public tables. Nothing granted to `anon`.
- [ ] Every admin route has a guard and an RLS-backed query. Tests prove 401/403 per route.
- [ ] No route accepts `user_id`, `role` or `synced_at` from the client.
- [ ] Staff responses never contain `qr_token` (response-schema test).
- [ ] The photo bucket is private. Signed URLs expire.
- [ ] Audit UPDATE/DELETE/TRUNCATE fail for authenticated and service_role. A tamper test makes verification report broken. The table-owner limit is documented, not tested as a guarantee (AUDIT §7).
- [ ] Rate limits are active on auth routes.
- [ ] `npm audit --omit=dev` shows no high or critical issues (or they're documented).
- [ ] The service-role key appears only in `backend/.env`. A repo secret scan is clean.
- [ ] SECURITY DEFINER functions: `search_path = ''`, an explicit role check, `execute` revoked from anon.
