# Audit Log & Hash-Chain Design

Status: Approved defaults (see `DECISIONS.md` D-18 and `OPEN_QUESTIONS.md` Q-27b) · SPEC [P3]: `audit_log — id, scan_id, actor_id, action, created_at, prev_hash, hash (append-only)` and `GET /audit/verify — Verify audit-log hash chain — admin only`.

## 1. Goals
1. **Append-only for application paths:** no UPDATE, DELETE or TRUNCATE is granted to `anon`, `authenticated` or `service_role`, and triggers block them anyway. The table owner and superusers are outside this guarantee (§7).
2. **Tamper-evident:** any modification, deletion, insertion or reordering of past entries is detectable by `/audit/verify`, **provided the verifier's reference point (an exported head hash) is kept outside the database** (§7).
3. **Atomic with the business event:** a scan and its audit entry commit together (or neither does).
4. **Deterministic verification:** the hash is computed and verified with the same canonicalization, inside PostgreSQL.

Non-goal: making tampering *impossible* for a database owner or superuser. This design does not claim to prevent it (§7).

## 2. Entry content
| Column | Source |
|---|---|
| `id` | assigned by the trigger: `last.id + 1` under the chain lock (gap-free sequence) |
| `scan_id` | the scan concerned. NULL for admin actions |
| `actor_id` | `auth.uid()` of the caller (inside the SECURITY DEFINER function) |
| `action` | `scan_created`, `photo_attached`, `room_created`, `room_updated`, `qr_regenerated`, `schedule_created`, `schedule_updated` |
| `payload` **[EXT, Q-27b]** | a snapshot of the facts being attested. For `scan_created`: `{room_id, user_id, scanned_at, synced_at, clock_suspicious, checklist}`. For `photo_attached`: `{path}`. For `qr_regenerated`: `{room_id, token_version}` (never the token itself). |
| `created_at` | set by the trigger to `clock_timestamp()` (the client can't set it) |
| `prev_hash` | the previous entry's `hash`, or **GENESIS** = 64 × `'0'` for the first entry |
| `hash` | SHA-256 hex (§3) |

Why `payload`: without it, the hash would only cover IDs and the action, so changing a scan's `scanned_at` or `room_id` in the `scans` table would go undetected. With the payload hashed, `/audit/verify` can also check each scan row against its attested snapshot (§5, check 4).

The payload never contains a QR token, a signed URL, or a password.

## 3. Hash computation (canonical form)
```
hash = lower(hex(sha256(
         prev_hash
  || '|' || id::text
  || '|' || coalesce(scan_id::text, '')
  || '|' || actor_id::text
  || '|' || action::text
  || '|' || to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  || '|' || payload::text            -- jsonb text output is deterministic for a stored jsonb value
)))
```
Implemented with `encode(extensions.digest(convert_to(<string>, 'UTF8'), 'sha256'), 'hex')` (pgcrypto).

### 3.1 Insertion trigger (BEFORE INSERT, SECURITY DEFINER), concurrency-safe
```sql
perform pg_advisory_xact_lock(hashtext('public.audit_log.chain'));   -- serialize chain writers until COMMIT
select id, hash into v_last from public.audit_log order by id desc limit 1;
NEW.id         := coalesce(v_last.id, 0) + 1;
NEW.prev_hash  := coalesce(v_last.hash, repeat('0', 64));
NEW.created_at := clock_timestamp();
NEW.hash       := public.audit_hash(NEW.prev_hash, NEW.id, NEW.scan_id, NEW.actor_id, NEW.action, NEW.created_at, NEW.payload);
return NEW;
```
**Why the lock is taken before the ID is assigned:** if the ID came from a sequence *before* the lock, two concurrent transactions could commit in an order different from their ID order, and the chain order would no longer match `ORDER BY id`. Taking the transaction-scoped advisory lock first means:
- IDs are contiguous (a rolled-back transaction releases the lock, and the next writer reuses the ID), so a **gap means a deletion**.
- Commit order = ID order = chain order.
- Cost: audit writes are serialized. At this scale (dozens of scans per hour) that's negligible, and the lock is held only for the remainder of a short transaction.

## 4. Append-only enforcement (defense in depth)
1. RLS enabled, with **only** an admin SELECT policy and no INSERT/UPDATE/DELETE policies.
2. `revoke insert, update, delete, truncate on public.audit_log from anon, authenticated, service_role;` Inserts happen only inside SECURITY DEFINER functions owned by the migration role.
3. Triggers:
   - `BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW` → `raise exception 'audit_log is append-only'`
   - `BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT` → same
   - These stop every application path. The table owner can still run `ALTER TABLE … DISABLE TRIGGER`, so they are not a guarantee against the owner (§7).
4. FKs referencing `scans` are `ON DELETE RESTRICT`, so scans can't be deleted out from under their audit entries.

## 5. Verification — `verify_audit_chain()` (SQL, SECURITY DEFINER, admin-checked)
Walk the entries `ORDER BY id`, keeping `expected_prev = GENESIS` and `expected_id = 1`:

| # | Check | Failure `reason` |
|---|---|---|
| 1 | `id = expected_id` (no gaps or reordering) | `SEQUENCE_GAP` |
| 2 | `prev_hash = expected_prev` | `PREV_HASH_MISMATCH` |
| 3 | recompute `audit_hash(...)` = the stored `hash` | `HASH_MISMATCH` |
| 4 | for `scan_created`: the scan row exists and `room_id, user_id, scanned_at, checklist` equal the payload snapshot | `SCAN_MISMATCH` |
| 5 | (optional) every scan has exactly one `scan_created` entry | `SCAN_UNAUDITED` |

It returns `{ valid, checkedEntries, headId, headHash, firstInvalidId, reason, verifiedAt }` (API §6) and stops at the first failure. Complexity O(n). For very large logs, incremental verification from a signed checkpoint is a future option.
**The `GET /audit/verify` response codes in API_SPECIFICATION list the same five reasons.**

Detection coverage:
| Tampering | Detected by |
|---|---|
| A field of an audit row modified | check 3 (and check 2 on the next row) |
| An audit row deleted | check 1 (gap) and check 2 |
| A forged row inserted in the middle | check 1 / check 2 |
| Rows reordered | check 1 / check 2 |
| A scan row edited (time, room, user, checklist) | check 4 |
| A scan inserted bypassing the RPC | check 5 |
| The **entire** chain rewritten consistently by a database owner | **not detectable internally** → §7 |

## 6. Dashboard UX
- The Proof Trail → Audit log tab lists entries (with truncated hashes and copy buttons).
- A "Verify chain" button → a result banner. The verification result and head hash are embedded in every PDF/CSV proof export (an anchor, §7).

## 7. Limits of the protection (read before relying on the chain)

**The hash chain is tamper-evident, not tamper-proof.** It makes unnoticed changes to recorded history hard for application users and detectable for anyone who holds an earlier head hash. It does not stop a database owner or superuser.

| The chain protects against | The chain does **not** protect against |
|---|---|
| Any application user (`anon`, `authenticated`, `service_role`) editing or deleting audit rows | A database owner or superuser who disables the triggers, edits rows and recomputes the whole chain with the same algorithm. `verify_audit_chain()` then reports a valid chain. |
| Accidental edits or partial rollbacks that break the chain | Anyone with the migration role or Supabase project-owner access, unless the head hash was exported earlier |
| Silent edits to a scan row after it was attested (check 4), while the owner doesn't also rewrite the chain | A scan that the app accepted but that didn't really happen. The chain proves what was **recorded**, not that the cleaning was done. |
| A forged row inserted between existing rows | A photo replaced at the storage layer (only the storage path is attested, not the bytes, unless a `sha256` is added later) |

**Anchoring (how a rewrite can still be caught):**
- Every proof export (PDF/CSV) prints `headId`, `headHash` and a timestamp. If someone later rewrites history **before** that head, the old export no longer matches the live chain. This works only if the exported files are kept by the reader and not regenerated.
- The verifier cannot prove its own result: `/audit/verify` runs inside the same database it checks.
- Stronger anchoring (a periodic external copy of the head hash, for example to an append-only log outside Supabase) is **out of scope** unless approved (Q-27b). If approved, it becomes an ADR.

**Wording rule:** the README, the dashboard and the demo must say "tamper-evident". They must not say "tamper-proof" or "protected against database administrators".

## 8. Tests (summary)
pgTAP: an insert computes the correct hash · 20 concurrent inserts produce a contiguous chain · UPDATE/DELETE/TRUNCATE fail for `authenticated` and `service_role` · tampering with a row (as superuser in the test DB) makes verify return `HASH_MISMATCH` at the right ID · deleting a row gives `SEQUENCE_GAP` · editing `scans.scanned_at` gives `SCAN_MISMATCH` · a staff call to `verify_audit_chain()` raises a forbidden error · an exported head hash no longer matches after a superuser rewrite (documented test, not a guarantee).
