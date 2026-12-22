---
paths:
  - "backend/src/**"
  - "shared/**"
  - "mobile/src/lib/api/**"
  - "dashboard/src/lib/api/**"
  - "docs/architecture/API_SPECIFICATION.md"
---
# API Response Rules

Source: `docs/architecture/API_SPECIFICATION.md` (routes exactly as in the spec, no prefix).

- JSON, camelCase fields. Timestamps are ISO-8601 UTC. Times of day are `"HH:mm"`. Dates are `"YYYY-MM-DD"` in the facility timezone.
- **Success:** the plain resource, or a paginated list `{ items, page, pageSize, total }` (`pageSize` ≤ 100).
- **Error (spec + approved extension D-22):**
  ```json
  { "statusCode": 409, "error": "Conflict", "message": "Human readable", "code": "SCAN_ID_CONFLICT", "details": [ { "path": "scanId", "message": "…" } ] }
  ```
  `statusCode`, `error` and `message` are always present. `code` is always present for domain errors. `details` is only for validation.
- Status codes: 200 / 201 created / 202 accepted (forgot password) / 204 no content · 400 validation · 401 unauthenticated · 403 wrong role or not assigned · 404 not found or not visible · 409 conflict · 413 / 415 upload · 422 domain rule (`QR_TOKEN_INVALID`, `SCANNED_AT_OUT_OF_RANGE`) · 429 rate limit · 500 internal.
- Error codes are UPPER_SNAKE_CASE constants defined once in `shared/` and used by all clients.
- Response schemas are explicit. Never return raw DB rows (risk: leaking `qr_token` to staff, or the storage path instead of a signed URL).
- `POST /scans` → 201 `{result:"created",scan}` or 200 `{result:"duplicate",scan}`. `POST /scans/sync` → 200 with per-item results.
