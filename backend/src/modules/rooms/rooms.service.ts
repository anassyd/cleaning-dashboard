import { randomUUID } from 'node:crypto';
import {
  QR_PAYLOAD_PREFIX,
  myRoomsResponseSchema,
  roomChecklistSchema,
  type CreateRoomBody,
  type MyRoomsResponse,
  type OccurrenceStatus,
  type RoomAdmin,
  type RoomChecklist,
  type RoomPriority,
  type Schedule,
  type UpdateRoomBody,
  type UpdateRoomChecklistBody,
} from '@cpm/shared';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../lib/app-error.js';
import { toAppError, unwrap } from '../../lib/db-errors.js';
import { escapeLike, pageRange } from '../../lib/facility.js';
import { detectImageType } from '../../lib/image-type.js';
import { signPaths, storageStatus } from '../../lib/storage.js';
import { ROOM_PHOTO_BUCKET, type Db } from '../../lib/supabase.js';
import { isUpstreamUnavailable } from '../../lib/unavailable.js';
import { daysBetween, todayIn, toUtcIso } from '../../lib/time.js';
import { SCHEDULE_COLUMNS, toSchedule } from '../schedules/schedules.mapper.js';

const ROOM_COLUMNS = 'id, name, floor, qr_token, is_active, priority, photo_path, created_at, updated_at';

interface RoomRow {
  id: string;
  name: string;
  floor: number;
  qr_token: string;
  is_active: boolean;
  priority: string;
  photo_path: string | null;
  created_at: string;
  updated_at: string;
}

const prioritySchema = z.enum(['high', 'medium', 'low']);

/** The storage path never leaves the API: only its signed URL (or null). */
function toRoomAdmin(row: RoomRow, schedulesCount: number, signed: Map<string, string>): RoomAdmin {
  return {
    id: row.id,
    name: row.name,
    floor: row.floor,
    isActive: row.is_active,
    createdAt: toUtcIso(row.created_at),
    updatedAt: toUtcIso(row.updated_at),
    qrToken: row.qr_token,
    qrPayload: `${QR_PAYLOAD_PREFIX}${row.qr_token}`,
    schedulesCount,
    priority: prioritySchema.parse(row.priority),
    photoUrl: row.photo_path ? (signed.get(row.photo_path) ?? null) : null,
  };
}

/** Raw shape of get_my_rooms (DB → API boundary, parsed defensively). */
const rawMyRoomsSchema = z.object({
  date: z.string(),
  timezone: z.string(),
  checklistVersion: z.number().int(),
  checklistTemplate: z.array(z.object({ key: z.string(), label: z.string() })),
  items: z.array(
    z.object({
      scheduleId: z.string(),
      room: z.object({
        id: z.string(),
        name: z.string(),
        floor: z.number(),
        priority: prioritySchema,
        photoPath: z.string().nullable(),
      }),
      windowStart: z.string(),
      windowEnd: z.string(),
      status: z.enum(['due', 'done', 'overdue', 'missed']),
      completedScan: z.object({ id: z.string(), scannedAt: z.string() }).nullable(),
      qrTokenHash: z.string(),
      checklistVersion: z.number().int(),
      checklistTemplate: z.array(z.object({ key: z.string(), label: z.string() })),
    }),
  ),
});

export interface MyRoomsFilter {
  date?: string | undefined;
  floor?: number | undefined;
  status?: OccurrenceStatus | undefined;
  search?: string | undefined;
}

export class RoomsService {
  constructor(
    private readonly signedUrlTtl: number,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Staff: today's occurrences of their schedules (get_my_rooms). Filtering happens here. */
  async myRooms(client: Db, filter: MyRoomsFilter): Promise<MyRoomsResponse> {
    const data = unwrap(await client.rpc('get_my_rooms', filter.date ? { p_date: filter.date } : {}));
    const raw = rawMyRoomsSchema.parse(data);

    if (filter.date && Math.abs(daysBetween(todayIn(raw.timezone), filter.date)) > 1) {
      throw AppError.of('VALIDATION_FAILED', undefined, [
        { path: 'querystring.date', message: 'date must be within one day of today' },
      ]);
    }

    const search = filter.search?.toLowerCase();
    const filtered = raw.items
      .filter((item) => filter.floor === undefined || item.room.floor === filter.floor)
      .filter((item) => filter.status === undefined || item.status === filter.status)
      .filter((item) => search === undefined || item.room.name.toLowerCase().includes(search));

    // Signed with the STAFF member's JWT: the room-photos policy allows only rooms they're assigned to.
    const signed = await this.sign(client, filtered.map((item) => item.room.photoPath));
    const items = filtered.map(({ room: { photoPath, ...room }, ...item }) => ({
        ...item,
        room: { ...room, photoUrl: photoPath ? (signed.get(photoPath) ?? null) : null },
        completedScan: item.completedScan
          ? { id: item.completedScan.id, scannedAt: toUtcIso(item.completedScan.scannedAt) }
          : null,
      }));

    return myRoomsResponseSchema.parse({ ...raw, items });
  }

  async list(
    client: Db,
    query: { page: number; pageSize: number; search?: string | undefined; floor?: number | undefined; includeInactive: boolean },
  ): Promise<{ items: RoomAdmin[]; page: number; pageSize: number; total: number }> {
    let request = client.from('rooms').select(ROOM_COLUMNS, { count: 'exact' });
    if (!query.includeInactive) request = request.eq('is_active', true);
    if (query.floor !== undefined) request = request.eq('floor', query.floor);
    if (query.search) request = request.ilike('name', `%${escapeLike(query.search)}%`);

    const [from, to] = pageRange(query.page, query.pageSize);
    const response = await request.order('floor').order('name').order('id').range(from, to);
    const rows = unwrap(response);
    const counts = await this.activeScheduleCounts(client, rows.map((row) => row.id));
    const signed = await this.sign(client, rows.map((row) => row.photo_path));

    return {
      items: rows.map((row) => toRoomAdmin(row, counts.get(row.id) ?? 0, signed)),
      page: query.page,
      pageSize: query.pageSize,
      total: response.count ?? rows.length,
    };
  }

  async get(client: Db, id: string): Promise<RoomAdmin & { schedules: Schedule[] }> {
    const row = unwrap(await client.from('rooms').select(ROOM_COLUMNS).eq('id', id).maybeSingle());
    if (!row) throw AppError.of('NOT_FOUND');

    const schedules = unwrap(
      await client
        .from('cleaning_schedules')
        .select(SCHEDULE_COLUMNS)
        .eq('room_id', id)
        .order('is_active', { ascending: false })
        .order('window_start')
        .order('created_at'),
    ).map(toSchedule);

    const signed = await this.sign(client, [row.photo_path]);
    return { ...toRoomAdmin(row, schedules.filter((schedule) => schedule.isActive).length, signed), schedules };
  }

  async create(client: Db, body: CreateRoomBody): Promise<RoomAdmin> {
    const row = unwrap(
      await client
        .from('rooms')
        .insert({ name: body.name, floor: body.floor, is_active: body.isActive, priority: body.priority })
        .select(ROOM_COLUMNS)
        .single(),
      { uniqueViolation: 'ROOM_NAME_TAKEN' },
    );
    return toRoomAdmin(row, 0, new Map());
  }

  /**
   * Field changes first, then the QR rotation (an atomic SQL function with its audit entry).
   * If both are sent and the rotation fails, the field change stays applied. The error is returned.
   */
  async update(client: Db, id: string, body: UpdateRoomBody): Promise<RoomAdmin> {
    const fields: { name?: string; floor?: number; is_active?: boolean; priority?: RoomPriority } = {};
    if (body.name !== undefined) fields.name = body.name;
    if (body.floor !== undefined) fields.floor = body.floor;
    if (body.isActive !== undefined) fields.is_active = body.isActive;
    if (body.priority !== undefined) fields.priority = body.priority;

    if (Object.keys(fields).length > 0) {
      const updated = unwrap(await client.from('rooms').update(fields).eq('id', id).select('id').maybeSingle(), {
        uniqueViolation: 'ROOM_NAME_TAKEN',
      });
      if (!updated) throw AppError.of('NOT_FOUND');
    }

    if (body.regenerateQr) unwrap(await client.rpc('regenerate_room_qr', { p_room_id: id }));

    return this.getSummary(client, id);
  }

  /**
   * POST /rooms/:id/photo (D-44). Order: detect the type from the bytes, check the room, upload to the
   * private bucket at a random path with the caller's JWT, then link it with set_room_photo (admin
   * check, path check, audit entry via the rooms trigger). If linking fails, this upload is removed.
   * The replaced photo is removed afterwards; if that fails it's logged (an orphan, never shown).
   */
  async setPhoto(client: Db, id: string, bytes: Buffer): Promise<RoomAdmin> {
    const type = detectImageType(bytes);
    if (!type) throw AppError.of('UNSUPPORTED_MEDIA_TYPE');

    const room = unwrap(await client.from('rooms').select('id').eq('id', id).maybeSingle());
    if (!room) throw AppError.of('NOT_FOUND');

    const path = `${id}/${randomUUID()}.${type.ext}`;
    const upload = await client.storage.from(ROOM_PHOTO_BUCKET).upload(path, bytes, { contentType: type.mime, upsert: false });
    if (upload.error) {
      if (isUpstreamUnavailable(upload.error)) throw AppError.of('SERVICE_UNAVAILABLE');
      const status = storageStatus(upload.error);
      if (status === 413) throw AppError.of('PAYLOAD_TOO_LARGE');
      if (status === 415) throw AppError.of('UNSUPPORTED_MEDIA_TYPE');
      if (status === 403) throw AppError.of('FORBIDDEN');
      throw new Error(`Room photo upload failed (storage status ${status ?? 'unknown'})`);
    }

    const linked = await client.rpc('set_room_photo', { p_room_id: id, p_path: path });
    if (linked.error) {
      await this.removeObject(client, path);
      throw toAppError(linked.error, {}, linked.status);
    }
    const previous = z.string().nullable().parse(linked.data);
    if (previous && previous !== path) await this.removeObject(client, previous);

    return this.getSummary(client, id);
  }

  /** DELETE /rooms/:id/photo (D-44). Idempotent: a room without a photo is returned unchanged. */
  async removePhoto(client: Db, id: string): Promise<RoomAdmin> {
    const previous = z.string().nullable().parse(unwrap(await client.rpc('set_room_photo', { p_room_id: id })));
    if (previous) await this.removeObject(client, previous);
    return this.getSummary(client, id);
  }

  /** GET /rooms/:id/checklist (D-51): the room's effective checklist. */
  async getChecklist(client: Db, id: string): Promise<RoomChecklist> {
    return roomChecklistSchema.parse(unwrap(await client.rpc('get_room_checklist', { p_room_id: id })));
  }

  /** PUT /rooms/:id/checklist (D-51): publishes a new immutable version (empty list = reset to global). */
  async publishChecklist(client: Db, id: string, body: UpdateRoomChecklistBody): Promise<RoomChecklist> {
    const data = unwrap(await client.rpc('publish_room_checklist', { p_room_id: id, p_labels: body.items }));
    return roomChecklistSchema.parse(data);
  }

  private async getSummary(client: Db, id: string): Promise<RoomAdmin> {
    const { schedules, ...room } = await this.get(client, id);
    return { ...room, schedulesCount: schedules.filter((schedule) => schedule.isActive).length };
  }

  private async sign(client: Db, paths: (string | null)[]): Promise<Map<string, string>> {
    const present = paths.filter((path): path is string => path !== null);
    return signPaths(client, ROOM_PHOTO_BUCKET, present, this.signedUrlTtl, this.log);
  }

  private async removeObject(client: Db, path: string): Promise<void> {
    const removed = await client.storage.from(ROOM_PHOTO_BUCKET).remove([path]);
    if (removed.error) {
      // The request's own outcome still stands. A leftover object must not disappear silently.
      this.log.error({ path, status: storageStatus(removed.error) }, 'could not remove a room photo object');
    }
  }

  private async activeScheduleCounts(client: Db, roomIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (roomIds.length === 0) return counts;
    const rows = unwrap(await client.from('cleaning_schedules').select('room_id').eq('is_active', true).in('room_id', roomIds));
    for (const row of rows) counts.set(row.room_id, (counts.get(row.room_id) ?? 0) + 1);
    return counts;
  }
}
