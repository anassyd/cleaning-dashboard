import {
  MAX_REPORT_DAYS,
  auditVerifyResponseSchema,
  checklistItemSchema,
  type AuditVerifyResult,
  type Occurrence,
  type Summary,
} from '@cpm/shared';
import { z } from 'zod';
import { AppError } from '../../lib/app-error.js';
import { unwrap } from '../../lib/db-errors.js';
import { facilityTimezone } from '../../lib/facility.js';
import type { Db } from '../../lib/supabase.js';
import { addDays, daysBetween, todayIn, toHHmm, toUtcIso } from '../../lib/time.js';

export interface OccurrenceRow {
  schedule_id: string;
  room_id: string;
  assigned_to: string;
  occurrence_date: string;
  window_start_ts: string;
  window_end_ts: string;
  status: string;
  done_scan_id: string | null;
  done_scanned_at: string | null;
  late_scan_id: string | null;
}

const rawProofScanSchema = z.object({
  id: z.string(),
  room: z.object({ id: z.string(), name: z.string(), floor: z.number() }),
  user: z.object({ id: z.string(), name: z.string() }),
  scannedAt: z.string(),
  syncedAt: z.string(),
  clockSuspicious: z.boolean(),
  checklist: z.array(checklistItemSchema).nullable(),
  photoPath: z.string().nullable(),
  withinWindow: z.boolean(),
});
export type ProofScan = z.infer<typeof rawProofScanSchema>;

export interface ProofData {
  room: { id: string; name: string; floor: number };
  from: string;
  to: string;
  timezone: string;
  generatedAt: string;
  generatedBy: string;
  scans: (ProofScan & { staffEmail: string; auditId: number | null; auditHash: string | null })[];
  occurrences: { scheduled: number; done: number; missed: number };
  missed: { date: string; window: string; assignedStaff: string; status: string }[];
  verification: AuditVerifyResult;
}

const CHUNK = 100;

function chunks<T>(values: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < values.length; index += size) out.push(values.slice(index, index + size));
  return out;
}

/** Period checks shared by the reports: `to` ≥ `from`, at most 93 days (API_SPECIFICATION §6). */
export function assertPeriod(from: string, to: string): void {
  const span = daysBetween(from, to);
  if (span < 0) throw AppError.of('VALIDATION_FAILED', undefined, [{ path: 'querystring.to', message: 'to must not be before from' }]);
  if (span + 1 > MAX_REPORT_DAYS) {
    throw AppError.of('VALIDATION_FAILED', undefined, [{ path: 'querystring.to', message: `The period is limited to ${MAX_REPORT_DAYS} days` }]);
  }
}

export class ReportsService {
  async occurrences(client: Db, from: string, to: string, roomId?: string, userId?: string): Promise<OccurrenceRow[]> {
    return unwrap(
      await client.rpc('schedule_occurrences', {
        p_from: from,
        p_to: to,
        ...(roomId ? { p_room: roomId } : {}),
        ...(userId ? { p_user: userId } : {}),
      }),
    );
  }

  /** GET /reports/overdue: overdue (today) and missed (past days) occurrences, newest first. */
  async overdue(
    client: Db,
    query: { from: string; to: string; roomId?: string | undefined; userId?: string | undefined; status?: 'overdue' | 'missed' | undefined; page: number; pageSize: number },
  ): Promise<{ items: Occurrence[]; page: number; pageSize: number; total: number }> {
    assertPeriod(query.from, query.to);
    const wanted = query.status ? [query.status] : ['overdue', 'missed'];
    const rows = (await this.occurrences(client, query.from, query.to, query.roomId, query.userId)).filter((row) =>
      wanted.includes(row.status),
    );

    const [schedules, rooms, people, lateScans] = await Promise.all([
      this.scheduleInfo(client, rows.map((row) => row.schedule_id)),
      this.roomInfo(client, rows.map((row) => row.room_id)),
      this.names(client, rows.map((row) => row.assigned_to)),
      this.scanTimes(client, rows.flatMap((row) => (row.late_scan_id ? [row.late_scan_id] : []))),
    ]);

    const items: Occurrence[] = rows
      .map((row) => {
        const schedule = schedules.get(row.schedule_id);
        const room = rooms.get(row.room_id);
        if (!schedule || !room) throw new Error(`Occurrence refers to a missing schedule or room (${row.schedule_id})`);
        const lateAt = row.late_scan_id ? lateScans.get(row.late_scan_id) : undefined;
        return {
          date: row.occurrence_date,
          schedule: { id: row.schedule_id, ...schedule },
          room,
          assignedTo: { id: row.assigned_to, name: people.get(row.assigned_to) ?? '' },
          status: row.status as 'overdue' | 'missed',
          lateScan: row.late_scan_id && lateAt ? { id: row.late_scan_id, scannedAt: lateAt } : null,
        };
      })
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          a.schedule.windowStart.localeCompare(b.schedule.windowStart) ||
          a.room.name.localeCompare(b.room.name),
      );

    const start = (query.page - 1) * query.pageSize;
    return { items: items.slice(start, start + query.pageSize), page: query.page, pageSize: query.pageSize, total: items.length };
  }

  /** GET /reports/summary: the dashboard KPIs (Q-17, D-19). */
  async summary(client: Db, date?: string): Promise<Summary> {
    const timezone = await facilityTimezone(client);
    const day = date ?? todayIn(timezone);
    const previous = addDays(day, -1);
    const rows = await this.occurrences(client, previous, day);
    const today = rows.filter((row) => row.occurrence_date === day);
    const yesterday = rows.filter((row) => row.occurrence_date === previous);

    return {
      date: day,
      cleaningsToday: today.filter((row) => row.status === 'done').length,
      scheduledToday: today.length,
      overdueRooms: new Set(today.filter((row) => row.status === 'overdue').map((row) => row.room_id)).size,
      missedRooms: new Set(yesterday.filter((row) => row.status === 'missed').map((row) => row.room_id)).size,
      staffOnDuty: new Set(today.map((row) => row.assigned_to)).size,
    };
  }

  async verify(client: Db): Promise<AuditVerifyResult> {
    const raw = z
      .object({
        valid: z.boolean(),
        checkedEntries: z.number(),
        headId: z.number().nullable(),
        headHash: z.string().nullable(),
        firstInvalidId: z.number().nullable(),
        reason: z.string().nullable(),
        verifiedAt: z.string(),
      })
      .parse(unwrap(await client.rpc('verify_audit_chain')));
    return auditVerifyResponseSchema.parse({ ...raw, verifiedAt: toUtcIso(raw.verifiedAt) });
  }

  /** Everything the proof export needs for one room and period. */
  async proofData(client: Db, adminId: string, roomId: string, from: string, to: string): Promise<ProofData> {
    assertPeriod(from, to);
    const room = unwrap(await client.from('rooms').select('id, name, floor').eq('id', roomId).maybeSingle());
    if (!room) throw AppError.of('NOT_FOUND');

    const [timezone, scans, occurrences, staff, verification, admin] = await Promise.all([
      facilityTimezone(client),
      this.allScans(client, roomId, from, to),
      this.occurrences(client, from, to, roomId),
      this.staffEmails(client),
      this.verify(client),
      client.from('profiles').select('name').eq('id', adminId).maybeSingle(),
    ]);

    const audit = await this.scanAudit(client, scans.map((scan) => scan.id));
    const schedules = await this.scheduleInfo(client, occurrences.map((row) => row.schedule_id));
    const people = await this.names(client, occurrences.map((row) => row.assigned_to));
    const missedRows = occurrences.filter((row) => row.status === 'missed' || row.status === 'overdue');

    return {
      room,
      from,
      to,
      timezone,
      generatedAt: new Date().toISOString(),
      generatedBy: unwrap(admin)?.name ?? '',
      scans: scans.map((scan) => ({
        ...scan,
        staffEmail: staff.get(scan.user.id) ?? '',
        auditId: audit.get(scan.id)?.id ?? null,
        auditHash: audit.get(scan.id)?.hash ?? null,
      })),
      occurrences: {
        scheduled: occurrences.length,
        done: occurrences.filter((row) => row.status === 'done').length,
        missed: missedRows.length,
      },
      missed: missedRows
        .map((row) => {
          const schedule = schedules.get(row.schedule_id);
          return {
            date: row.occurrence_date,
            window: schedule ? `${schedule.windowStart}-${schedule.windowEnd}` : '',
            assignedStaff: people.get(row.assigned_to) ?? '',
            status: row.status,
          };
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.window.localeCompare(b.window)),
      verification,
    };
  }

  // ---------- Lookups ----------

  private async allScans(client: Db, roomId: string, from: string, to: string): Promise<ProofScan[]> {
    const page = z.object({ items: z.array(rawProofScanSchema), total: z.number() });
    const out: ProofScan[] = [];
    for (let number = 1; ; number += 1) {
      const result = page.parse(
        unwrap(await client.rpc('list_scans', { p_room: roomId, p_from: from, p_to: to, p_page: number, p_page_size: 100 })),
      );
      out.push(...result.items);
      if (result.items.length === 0 || out.length >= result.total) break;
    }
    // Oldest first reads better in a proof document.
    return out.sort((a, b) => a.scannedAt.localeCompare(b.scannedAt));
  }

  private async scanAudit(client: Db, scanIds: string[]): Promise<Map<string, { id: number; hash: string }>> {
    const out = new Map<string, { id: number; hash: string }>();
    for (const part of chunks([...new Set(scanIds)])) {
      const rows = unwrap(await client.from('audit_log').select('id, scan_id, hash').eq('action', 'scan_created').in('scan_id', part));
      for (const row of rows) if (row.scan_id) out.set(row.scan_id, { id: row.id, hash: row.hash });
    }
    return out;
  }

  private async staffEmails(client: Db): Promise<Map<string, string>> {
    const rows = z.array(z.object({ id: z.string(), email: z.string() })).parse(unwrap(await client.rpc('list_staff', {})));
    return new Map(rows.map((row) => [row.id, row.email]));
  }

  private async scheduleInfo(
    client: Db,
    ids: string[],
  ): Promise<Map<string, { windowStart: string; windowEnd: string; frequency: 'daily' | 'weekly' }>> {
    const out = new Map<string, { windowStart: string; windowEnd: string; frequency: 'daily' | 'weekly' }>();
    for (const part of chunks([...new Set(ids)])) {
      const rows = unwrap(await client.from('cleaning_schedules').select('id, window_start, window_end, frequency').in('id', part));
      for (const row of rows) {
        out.set(row.id, { windowStart: toHHmm(row.window_start), windowEnd: toHHmm(row.window_end), frequency: row.frequency });
      }
    }
    return out;
  }

  private async roomInfo(client: Db, ids: string[]): Promise<Map<string, { id: string; name: string; floor: number }>> {
    const out = new Map<string, { id: string; name: string; floor: number }>();
    for (const part of chunks([...new Set(ids)])) {
      const rows = unwrap(await client.from('rooms').select('id, name, floor').in('id', part));
      for (const row of rows) out.set(row.id, row);
    }
    return out;
  }

  private async names(client: Db, ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const part of chunks([...new Set(ids)])) {
      const rows = unwrap(await client.from('profiles').select('id, name').in('id', part));
      for (const row of rows) out.set(row.id, row.name);
    }
    return out;
  }

  private async scanTimes(client: Db, ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const part of chunks([...new Set(ids)])) {
      const rows = unwrap(await client.from('scans').select('id, scanned_at').in('id', part));
      for (const row of rows) out.set(row.id, toUtcIso(row.scanned_at));
    }
    return out;
  }
}
