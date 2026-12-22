# Offline Scan Buffer & Synchronization Design

Status: Approved defaults (see `DECISIONS.md` D-14…D-17 and `OPEN_QUESTIONS.md` Q-11, Q-12, Q-16) · SPEC [P2]: "No network → scan queued locally with client scan_id (UUID) + timestamp · 'pending sync' badge · Auto-sync when back online — safe to retry, no duplicate cleanings."
This flow is the centrepiece of both required videos [P4–P5], so it must be flawless.

## 1. Guarantees
| # | Guarantee | Mechanism |
|---|---|---|
| G1 | A scan is never lost once the confirmation is shown | It's written to SQLite **before** any network call. The UI confirms only after the local commit |
| G2 | Never more than one server scan per `scan_id` | `scans.id` PK + `ON CONFLICT (id) DO NOTHING` + a duplicate-returns-existing contract |
| G3 | Retrying is always safe (timeouts, crashes, double triggers, a lost response) | Idempotent API. Client state machine resets `syncing → pending` on start |
| G4 | The scan and its audit entry are atomic | The same DB transaction inside `record_scan` |
| G5 | One bad item never blocks the queue | Per-item sub-transaction on the server. Per-item result on the client |
| G6 | Permanent failures aren't retried forever | `rejected` terminal state with a reason, visible to the user |
| G7 | Session expiry doesn't lose scans | The queue is keyed by `user_id` and survives logout |
| G8 | A legitimate offline scan isn't rejected just because the QR was rotated afterwards | Token history with a validity-interval policy (§10) |
| G9 | A device with a wrong clock is visible, not silently trusted | Both timestamps are stored, and a skew flag is set (§8) |

## 2. Local persistence (mobile)
**Store: `expo-sqlite`** (DB `cpm.db`). It's transactional and queryable by status, and it survives crashes. AsyncStorage would mean read-modify-writing a JSON blob with race risks, and SecureStore is meant for small secrets (Expo documents it as unsuitable for large values).

```sql
CREATE TABLE IF NOT EXISTS scan_queue (
  scan_id                 TEXT PRIMARY KEY,          -- uuid v4 (expo-crypto randomUUID)
  user_id                 TEXT NOT NULL,             -- owner; only synced while this user is signed in
  qr_token                TEXT NOT NULL,             -- deleted (set '') after terminal state
  room_id_hint            TEXT,                      -- resolved offline via qrTokenHash, display only
  room_name_hint         TEXT,
  scanned_at              TEXT NOT NULL,             -- ISO-8601 device time (client scan time)
  client_clock_offset_ms  INTEGER,                   -- device clock minus server clock, last observed online (§8); NULL if never online
  checklist_json          TEXT,                      -- snapshot of the checklist items shown at scan time (§2.1), or NULL
  photo_path              TEXT,                      -- file in documentDirectory/pending-photos/
  status                  TEXT NOT NULL DEFAULT 'pending',   -- pending|syncing|synced|rejected
  photo_status            TEXT NOT NULL DEFAULT 'none',      -- none|pending|uploading|uploaded|failed
  attempts                INTEGER NOT NULL DEFAULT 0,
  next_attempt_at         TEXT NOT NULL,             -- backoff scheduling
  last_error_code         TEXT,
  last_error_message      TEXT,
  server_synced_at        TEXT,                      -- from server scan.syncedAt
  created_at              TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS scan_queue_status ON scan_queue (user_id, status, next_attempt_at);
```
Every scan, online or offline, goes through the queue: **one code path**. Online scans just sync immediately. That removes a whole class of "online path vs offline path" bugs.

### 2.1 Checklist snapshot
The checklist items are **configurable server-side** (Q-12, D-16) and **versioned** (D-37). The mobile app receives the template and its `checklistVersion` with `GET /rooms/my`, stores the list shown at scan time in `checklist_json` as `[{key, label, checked}]`, and sends the version with the scan. The server checks the checklist against that version, so a template published while scans wait in the queue never rejects them. Changing the configuration later never changes a stored scan. The default items are engineering defaults, not confirmed company requirements (§ Q-12).

## 3. Offline room recognition (no token leak)
- `GET /rooms/my` returns `qrTokenHash = sha256(qr_token)` per occurrence, cached by TanStack Query (and optionally persisted, Q-19).
- On scan: `expo-crypto.digestStringAsync(SHA256, token)` → look up the hash → show the room name and floor on the confirmation screen even offline.
- No match (a room not cached or not assigned, or a regenerated QR): the scan is still queued, labelled "Unverified room". The server decides at sync time.

## 4. Client state machine

```mermaid
stateDiagram-v2
  [*] --> draft: scan captured (local commit, D-39)
  draft --> pending: checklist step confirmed / skipped / closed (or recovered after 10 min)
  pending --> syncing: sync engine picks batch
  syncing --> synced: server created | duplicate
  syncing --> rejected: server rejected (permanent code)
  syncing --> pending: network error / timeout / 5xx / 429 (attempts++, backoff)
  syncing --> pending: app killed mid-flight (reset on startup)
  rejected --> [*]: user dismisses (kept N days for audit)
  synced --> [*]: purged after 7 days
  state synced {
    [*] --> photo_pending: has photo
    photo_pending --> photo_uploaded: 200 or 409 PHOTO_ALREADY_ATTACHED
    photo_pending --> photo_pending: retryable failure (backoff)
    photo_pending --> photo_failed: permanent (413/415/404)
  }
```

### 4.1 Error classification (requires the `code` field, Q-22)
| Outcome | Classification |
|---|---|
| `created`, `duplicate` | success → `synced` |
| `QR_TOKEN_INVALID`, `ROOM_NOT_ASSIGNED`, `SCANNED_AT_OUT_OF_RANGE`, `SCAN_ID_CONFLICT`, `VALIDATION_FAILED` | **permanent** → `rejected` |
| network failure, timeout, 5xx, 429, 503 | **retryable** → `pending` + backoff |
| 401 on the whole request | refresh the Supabase session once (`supabase.auth.refreshSession()`, Q-05). Success → retry. Failure → auto-logout; items stay `pending` |
| 403 `FORBIDDEN` on the whole request (for example an admin account) | stop syncing, show a message |

Backoff: `delay = min(5s · 2^attempts, 15 min) ± 20% jitter`. A manual "Sync now" ignores the backoff.

## 5. Sync engine (client)
**Triggers:** NetInfo `isConnected && isInternetReachable` turns true · AppState → `active` · after login or a session restore · after every new scan · pull-to-refresh on Rooms or History · a manual "Sync now" · a 60 s interval while there are pending items and the app is in the foreground.

**Algorithm (single-flight mutex, so concurrent triggers coalesce):**
```
if syncInProgress: mark rerunRequested; return
syncInProgress = true
try:
  ensureFreshSession()                               // Supabase refreshSession when near expiry (Q-05)
  loop:
    batch = SELECT * FROM scan_queue
            WHERE user_id = :me AND status='pending' AND next_attempt_at <= now
            ORDER BY scanned_at LIMIT 100
    if batch empty: break
    UPDATE status='syncing' for batch (single transaction)
    res = POST /scans/sync { scans: batch.map(toSyncItem) }   // timeout 20s
    on transport error/5xx/429: UPDATE batch → pending, attempts++, backoff; break
    on 401: refresh-or-logout; UPDATE batch → pending; break
    for r in res.results (single transaction):
      created|duplicate → status='synced', server_synced_at=r.scan.syncedAt, qr_token=''
                          photo_status = photo_path ? 'pending' : 'none'
      rejected → permanent? status='rejected' : status='pending'+backoff; store code/message
  uploadPendingPhotos()                              // sequential, one at a time, per §6
  invalidateQueries(['rooms','my']), (['scans','my'])
finally:
  syncInProgress = false
  if rerunRequested: schedule immediate rerun
```
`toSyncItem` builds the item from the queue row and never includes server-controlled fields (`userId`, `syncedAt`, `roomId` chosen by the server from the token).

**On startup:** `UPDATE scan_queue SET status='pending' WHERE status='syncing'` (safe because of G2/G3). The same applies to `photo_status='uploading'`.

**Background sync** (app closed): not required by the spec. `expo-background-task` could be added later but has OS scheduling limits (Q-19). The default is foreground-only, which is enough for the demo.

## 6. Photos offline
- On capture: compress (Q-13) → copy to `documentDirectory/pending-photos/{scanId}.jpg` → `photo_path` set in the same queue row.
- Upload only after the scan is `synced` (the server row must exist): `POST /scans/{scanId}/photo`.
- `200` → delete the local file, `photo_status='uploaded'`. `409 PHOTO_ALREADY_ATTACHED` → treated as success (an idempotent retry after a lost response).
- Retryable failures back off like scans. Permanent ones (413/415/404) → `photo_failed`, shown in History with "Retake not possible — scan recorded without photo".

## 7. Server-side duplicate prevention in depth
1. **Primary:** `scans.id` = client UUID, PRIMARY KEY.
2. **Race-safe insert:** `INSERT … ON CONFLICT (id) DO NOTHING RETURNING *`. If nothing is returned, re-read the row → `duplicate`.
3. **Ownership check on duplicates:** an existing ID owned by another user → `409 SCAN_ID_CONFLICT`. You can't probe other people's scans or overwrite them.
4. **Payload drift:** a duplicate with a different checklist → the original is kept (first write wins). The response says `duplicate`, so the client marks it synced.
5. **Within-batch duplicates:** de-duplicated before processing.
6. **Audit atomicity:** the audit entry is inserted only on the `created` path, in the same transaction. A duplicate never writes a second audit entry.
7. **Concurrency test:** 20 parallel `POST /scans` with the same `scanId` → exactly 1 row, 1 audit entry, 1 × 201 and 19 × 200 (TESTING §4.2).

**"Duplicate cleaning" with *different* `scan_id`s** (a double scan in quick succession, the same room re-scanned): the spec's idempotency covers retries, not intentional re-scans. Proposed handling (Q-15): a client debounce of 5 s on the same QR; the server stores every scan (each is proof of presence); occurrence status and KPIs count **distinct occurrences done**, so two scans in one window still mean one cleaning.

## 8. Time integrity (client and server timestamps)
Both timestamps are stored on every scan, and neither replaces the other:

| Field | Set by | Meaning | Used for |
|---|---|---|---|
| `scanned_at` | device | when the cleaning was recorded (SPEC: "+ timestamp") | window evaluation, status, History, proof |
| `synced_at` | server (`now()` on insert) | when the server received the scan | audit, offline badge, "late sync" |
| `client_clock_offset_ms` | device, per item | device clock minus server clock, as last observed during an online request (`Date` header of a successful response) | skew detection only |
| `clock_suspicious` | server (computed) | `true` if `|client_clock_offset_ms| > 120000` (2 min) | dashboard flag and mobile warning |

Rules:
- **Bounds (reject):** `scanned_at ≤ now + 5 min` (future skew tolerance) and `scanned_at ≥ now − 7 days` (maximum offline age, Q-16b). Outside them → `SCANNED_AT_OUT_OF_RANGE` (permanent).
- **Skew (flag, never reject):** a scan whose device clock was off by more than 2 min is **accepted** and marked `clock_suspicious = true`. Rejecting it would lose a real cleaning. No automatic correction of `scanned_at` is made.
- **Offline gap (informational):** a large `synced_at − scanned_at` is normal for offline scans. It shows as an "offline +Xm" badge in the dashboard. It is not a suspicion signal on its own.
- The mobile app warns the user when its last observed offset exceeds 2 min ("Your device clock looks wrong. Check the date and time settings.").
- A device clock that is set wrongly but within the bounds can still be used to back-date a scan within the 7-day window. This is a known limitation, documented in `SECURITY_ARCHITECTURE.md`. The flag catches gross errors only.
- Window evaluation uses `scanned_at` (when the cleaning happened), not `synced_at`.

## 9. Session expiry × offline (G7)
- Scanning needs **no** network or token. Only syncing does.
- If the session expires while offline, the scans keep queueing. On reconnect: refresh. If the refresh is impossible → auto-logout (with the reason) → the queue is kept under the user's `user_id` → after the same user logs in, the sync starts automatically.
- If a different user logs in on the same device, the previous user's items are **not** synced under the new identity (the server would reject them anyway, because `user_id` comes from the JWT). Profile shows "N scans waiting for another account" (Q-14).

## 10. QR regeneration × offline queue (token history, Q-11b)
An admin can regenerate a room's QR (`regenerate_room_qr`). The old token is **retired**, not deleted. It stays in `room_qr_tokens` (DATABASE §3.2a) with a validity interval.

**Policy:** a token is valid for a scan if and only if the scan's `scanned_at` falls inside that token's validity interval:

```
valid_from  = when the token became the room's current token
valid_until = when it was retired (NULL while current)
accept(scan) ⇔ token.room_id = scan.room AND valid_from ≤ scanned_at < valid_until (or valid_until IS NULL)
```

Consequences:
- An offline scan made **before** the rotation is accepted when it syncs later, even days later (the 7-day offline bound still applies to `scanned_at`).
- A scan made **after** the rotation with the old QR is rejected with `QR_TOKEN_INVALID`. A photographed old QR can't be used after it was replaced.
- The client shows "This room's QR code was replaced. Scan the new code." only for rejected items. Accepted items are synced normally.
- A retry of an **already-synced** scan still returns `duplicate`, because the idempotency check runs before token validation (DATABASE §5.2).

Known limitation: a photographed QR can still be used for scans **during** its validity interval (see Q-11c).

## 11. Test matrix (summary; full list in TESTING_STRATEGY)
Airplane mode scan → kill app → relaunch offline → online → exactly 1 server scan · response lost after commit (simulated) → retry → `duplicate` · a 150-item queue → 2 batches · a mixed batch (valid + invalid token + not assigned) · a token expired during sync → refresh → success · a refresh failure → logout → re-login → sync · **a QR rotated after an offline scan was made → that scan is accepted; a scan made with the old QR after rotation → `QR_TOKEN_INVALID`** · a photo offline → scan synced → photo uploaded → local file deleted · clock skew: a device clock 10 min ahead (scan time more than 5 min in the future) → `SCANNED_AT_OUT_OF_RANGE` · a 1-min offset → accepted, not flagged · a 3-min offset → accepted with `clock_suspicious = true` · a scan 3 days old → accepted (within the 7-day bound).

## 12. As built (P3, 2026-12-20)
- A `draft` queue state comes before `pending` (D-39). The engine never sends drafts, and drafts older than 10 minutes are promoted at start-up.
- Photo uploads have their own `photo_attempts` / `photo_next_attempt_at` backoff, separate from the scan's.
- A refresh that can't reach the server never logs out (D-41).
- Code: `mobile/src/features/sync/` (`engine.ts`, `sqlite-stores.ts`, `useSyncTriggers.ts`). Tests: `engine.test.ts` and `mobile/integration/offline-sync.test.ts`.
