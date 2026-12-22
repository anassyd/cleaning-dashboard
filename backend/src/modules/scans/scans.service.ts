import { STATUS_CODES } from 'node:http';
import {
  ERROR_MESSAGES,
  ERROR_STATUS,
  checklistItemSchema,
  type ErrorCode,
  type Scan,
  type ScanInput,
  type SyncResult,
} from '@cpm/shared';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import { AppError, type ErrorDetail } from '../../lib/app-error.js';
import { domainCode, toAppError, unwrap } from '../../lib/db-errors.js';
import { checklistIssues, type TemplateKeys } from '../../lib/checklist.js';
import { detectImageType } from '../../lib/image-type.js';
import { isUpstreamUnavailable } from '../../lib/unavailable.js';
import { signPaths, storageStatus } from '../../lib/storage.js';
import { PHOTO_BUCKET, type Db } from '../../lib/supabase.js';
import { toUtcIso } from '../../lib/time.js';

/** scan_to_json output (DB → API boundary). `photoPath` is a storage path and never leaves the API. */
const rawScanSchema = z.object({
  id: z.string(),
  room: z.object({ id: z.string(), name: z.string(), floor: z.number() }),
  user: z.object({ id: z.string(), name: z.string() }),
  scannedAt: z.string(),
  syncedAt: z.string(),
  clockSuspicious: z.boolean(),
  checklist: z.array(checklistItemSchema).nullable(),
  checklistVersion: z.number().int().nullable(),
  photoPath: z.string().nullable(),
  withinWindow: z.boolean(),
});
type RawScan = z.infer<typeof rawScanSchema>;

const recordResultSchema = z.object({ result: z.enum(['created', 'duplicate']), scan: z.object({ id: z.string() }) });
const syncRpcSchema = z.object({
  results: z.array(
    z.object({
      scanId: z.string(),
      result: z.enum(['created', 'duplicate', 'rejected']),
      scan: z.object({ id: z.string() }).optional(),
      error: z.object({ code: z.string() }).optional(),
    }),
  ),
  serverTime: z.string(),
});
const pageSchema = z.object({ items: z.array(rawScanSchema), total: z.number() });

export interface ScanPage {
  items: Scan[];
  page: number;
  pageSize: number;
  total: number;
}

function rejection(scanId: string, code: ErrorCode): SyncResult {
  const statusCode = ERROR_STATUS[code];
  return {
    scanId,
    result: 'rejected',
    error: { statusCode, error: STATUS_CODES[statusCode] ?? 'Error', message: ERROR_MESSAGES[code], code },
  };
}

export class ScansService {
  constructor(
    private readonly signedUrlTtl: number,
    private readonly log: FastifyBaseLogger,
  ) {}

  // ---------- Reading ----------

  /** Visible scans by id (own for staff, all for admin), in the API shape with signed photo URLs. */
  async byIds(client: Db, ids: string[]): Promise<Map<string, Scan>> {
    const out = new Map<string, Scan>();
    if (ids.length === 0) return out;
    const raw = z.array(rawScanSchema).parse(unwrap(await client.rpc('get_scans', { p_ids: ids })));
    for (const scan of await this.present(client, raw)) out.set(scan.id, scan);
    return out;
  }

  async one(client: Db, id: string): Promise<Scan> {
    const scan = (await this.byIds(client, [id])).get(id);
    if (!scan) throw AppError.of('NOT_FOUND');
    return scan;
  }

  async list(
    client: Db,
    query: { page: number; pageSize: number; userId?: string | undefined; roomId?: string | undefined; from?: string | undefined; to?: string | undefined },
  ): Promise<ScanPage> {
    if (query.from && query.to && query.to < query.from) {
      throw AppError.of('VALIDATION_FAILED', undefined, [{ path: 'querystring.to', message: 'to must not be before from' }]);
    }
    const data = unwrap(
      await client.rpc('list_scans', {
        ...(query.userId ? { p_user: query.userId } : {}),
        ...(query.roomId ? { p_room: query.roomId } : {}),
        ...(query.from ? { p_from: query.from } : {}),
        ...(query.to ? { p_to: query.to } : {}),
        p_page: query.page,
        p_page_size: query.pageSize,
      }),
    );
    const page = pageSchema.parse(data);
    return { items: await this.present(client, page.items), page: query.page, pageSize: query.pageSize, total: page.total };
  }

  // ---------- Writing ----------

  /** POST /scans: idempotent on scanId (record_scan). 201 when created, 200 when it already existed. */
  async record(client: Db, input: ScanInput): Promise<{ created: boolean; scan: Scan }> {
    const issues = await this.checklistIssues(client, [input]);
    const own = issues.get(0);
    if (own) throw AppError.of('VALIDATION_FAILED', undefined, own);

    const data = unwrap(
      await client.rpc('record_scan', {
        p_scan_id: input.scanId,
        p_qr_token: input.qrToken,
        p_scanned_at: input.scannedAt,
        ...(input.checklist ? { p_checklist: input.checklist } : {}),
        ...(input.clientClockOffsetMs !== undefined ? { p_client_clock_offset_ms: input.clientClockOffsetMs } : {}),
        ...(input.checklistVersion !== undefined ? { p_checklist_version: input.checklistVersion } : {}),
      }),
    );
    const recorded = recordResultSchema.parse(data);
    return { created: recorded.result === 'created', scan: await this.one(client, recorded.scan.id) };
  }

  /**
   * POST /scans/sync: one sub-transaction per item (sync_scans). A domain failure rejects only its
   * item. A whole-request failure (auth, 5xx) throws, and the client retries the batch safely.
   */
  async sync(client: Db, items: ScanInput[]): Promise<{ results: SyncResult[]; serverTime: string }> {
    const issues = await this.checklistIssues(client, items);
    const valid = items.filter((_, index) => !issues.has(index));
    const rejectedUpfront = items
      .filter((_, index) => issues.has(index))
      .map((item) => rejection(item.scanId, 'VALIDATION_FAILED'));

    if (valid.length === 0) return { results: rejectedUpfront, serverTime: new Date().toISOString() };

    const outcome = syncRpcSchema.parse(unwrap(await client.rpc('sync_scans', { p_items: valid })));
    const ids = [...new Set(outcome.results.flatMap((result) => (result.scan ? [result.scan.id] : [])))];
    const scans = await this.byIds(client, ids);

    const results: SyncResult[] = outcome.results.map((result) => {
      if (result.result === 'rejected') {
        return rejection(result.scanId, domainCode(result.error?.code) ?? 'INTERNAL_ERROR');
      }
      const scan = result.scan ? scans.get(result.scan.id) : undefined;
      if (!scan) throw new Error(`Synced scan ${result.scanId} is not readable by its owner`);
      return { scanId: result.scanId, result: result.result, scan };
    });

    return { results: [...results, ...rejectedUpfront], serverTime: toUtcIso(outcome.serverTime) };
  }

  /**
   * POST /scans/:id/photo. Order: check the scan, detect the type from the bytes, upload to the
   * private bucket with the caller's JWT, then link it with attach_scan_photo (which writes the audit
   * entry). If linking fails, the object this request created is removed again (compensation).
   */
  async attachPhoto(client: Db, userId: string, scanId: string, bytes: Buffer): Promise<Scan> {
    const type = detectImageType(bytes);
    if (!type) throw AppError.of('UNSUPPORTED_MEDIA_TYPE');

    const existing = await this.rawOwnScan(client, scanId);
    if (existing.photoPath) throw AppError.of('PHOTO_ALREADY_ATTACHED');

    const path = `${userId}/${scanId}.${type.ext}`;
    const storage = client.storage.from(PHOTO_BUCKET);
    const upload = await storage.upload(path, bytes, { contentType: type.mime, upsert: false });

    let createdByThisRequest = true;
    if (upload.error) {
      if (isUpstreamUnavailable(upload.error)) throw AppError.of('SERVICE_UNAVAILABLE');
      const status = storageStatus(upload.error);
      if (status === 409) {
        // Left over from an earlier attempt that uploaded but didn't link. Link that object.
        createdByThisRequest = false;
      } else if (status === 413) {
        throw AppError.of('PAYLOAD_TOO_LARGE');
      } else if (status === 415) {
        throw AppError.of('UNSUPPORTED_MEDIA_TYPE');
      } else {
        throw new Error(`Photo upload failed (storage status ${status ?? 'unknown'})`);
      }
    }

    const attached = await client.rpc('attach_scan_photo', { p_scan_id: scanId, p_path: path });
    if (attached.error) {
      if (createdByThisRequest) await this.removeOrphan(client, path);
      throw toAppError(attached.error, {}, attached.status);
    }
    return this.one(client, scanId);
  }

  // ---------- Helpers ----------

  private async rawOwnScan(client: Db, scanId: string): Promise<RawScan> {
    const raw = z.array(rawScanSchema).parse(unwrap(await client.rpc('get_scans', { p_ids: [scanId] })));
    const scan = raw[0];
    if (!scan) throw AppError.of('NOT_FOUND');
    return scan;
  }

  private async removeOrphan(client: Db, path: string): Promise<void> {
    const removed = await client.storage.from(PHOTO_BUCKET).remove([path]);
    if (removed.error) {
      // The original error still goes to the client. This one must not disappear.
      this.log.error({ path, status: storageStatus(removed.error) }, 'could not remove an unlinked photo upload');
    }
  }

  /** Signs the photo paths in one call and converts raw scans to the API shape. */
  private async present(client: Db, raw: RawScan[]): Promise<Scan[]> {
    const paths = raw.flatMap((scan) => (scan.photoPath ? [scan.photoPath] : []));
    const signed = await signPaths(client, PHOTO_BUCKET, paths, this.signedUrlTtl, this.log);

    return raw.map((scan) => ({
      id: scan.id,
      room: scan.room,
      user: scan.user,
      scannedAt: toUtcIso(scan.scannedAt),
      syncedAt: toUtcIso(scan.syncedAt),
      clockSuspicious: scan.clockSuspicious,
      checklist: scan.checklist,
      checklistVersion: scan.checklistVersion,
      photoUrl: scan.photoPath ? (signed.get(scan.photoPath) ?? null) : null,
      withinWindow: scan.withinWindow,
    }));
  }

  /**
   * Checklists are checked against the template version the staff member used (D-37), never against
   * the current template. Returns the issues per item index. Templates are read once, only if needed.
   */
  private async checklistIssues(client: Db, items: ScanInput[]): Promise<Map<number, ErrorDetail[]>> {
    const issues = new Map<number, ErrorDetail[]>();
    const needsCheck = items.some((item) => (item.checklist?.length ?? 0) > 0 || item.checklistVersion !== undefined);
    if (!needsCheck) return issues;

    const rows = z
      .array(z.object({ version: z.number().int(), items: z.array(z.object({ key: z.string() })) }))
      .parse(unwrap(await client.rpc('get_checklist_templates')));
    const templates: TemplateKeys = new Map(rows.map((row) => [row.version, new Set(row.items.map((entry) => entry.key))]));

    items.forEach((item, index) => {
      const problems = checklistIssues(item.checklist, item.checklistVersion, templates);
      if (problems.length > 0) issues.set(index, problems);
    });
    return issues;
  }
}
