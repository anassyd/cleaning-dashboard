# Logging Rules

## Backend
- Fastify's built-in pino logger. JSON in production and `pino-pretty` only in local dev (dev dependency, optional).
- A request ID per request (`genReqId`, honouring an incoming `x-request-id`), returned in the `x-request-id` header and included in every log line.
- `redact`: `req.headers.authorization`, `*.password`, `*.accessToken`, `*.refreshToken`, `*.qrToken`, `*.token`.
- Levels: `error` (5xx, failed jobs), `warn` (suspicious events: SCAN_ID_CONFLICT, clock-skew flags, repeated auth failures), `info` (lifecycle, business events: scan created/duplicate/rejected, QR regenerated, chain verified), `debug` (dev).
- Never log: passwords, tokens, QR tokens, signed URLs, full request bodies of auth routes.

## Mobile & Dashboard
- No `console.log` in committed code except through a `logger` wrapper that's silent in production builds.
- Never log tokens, SecureStore values, QR tokens or full API responses with personal data.
