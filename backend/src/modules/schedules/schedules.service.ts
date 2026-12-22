import { scheduleShapeIssues, type CreateScheduleBody, type Schedule, type UpdateScheduleBody } from '@cpm/shared';
import { AppError } from '../../lib/app-error.js';
import { unwrap } from '../../lib/db-errors.js';
import type { Db } from '../../lib/supabase.js';
import { toHHmm } from '../../lib/time.js';
import { SCHEDULE_COLUMNS, toSchedule } from './schedules.mapper.js';

function sameDays(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');
}

export class SchedulesService {
  async get(client: Db, id: string): Promise<Schedule> {
    const row = unwrap(await client.from('cleaning_schedules').select(SCHEDULE_COLUMNS).eq('id', id).maybeSingle());
    if (!row) throw AppError.of('NOT_FOUND');
    return toSchedule(row);
  }

  /** Adds a schedule to an existing, active room. The assignee must be staff (checked in SQL too). */
  async create(client: Db, roomId: string, body: CreateScheduleBody): Promise<Schedule> {
    const room = unwrap(await client.from('rooms').select('id, is_active').eq('id', roomId).maybeSingle());
    if (!room) throw AppError.of('NOT_FOUND');
    if (!room.is_active) throw AppError.of('ROOM_INACTIVE');

    const row = unwrap(
      await client
        .from('cleaning_schedules')
        .insert({
          room_id: roomId,
          assigned_to: body.assignedTo,
          frequency: body.frequency,
          days_of_week: body.frequency === 'weekly' ? (body.daysOfWeek ?? null) : null,
          window_start: body.windowStart,
          window_end: body.windowEnd,
        })
        .select(SCHEDULE_COLUMNS)
        .single(),
    );
    return toSchedule(row);
  }

  /**
   * D-12 (Q-10e): changing the assignee, frequency, days or window replaces the schedule (the old
   * one is deactivated, a new one is created, in one transaction), so past days keep being judged by
   * the rules that applied then. The response is the schedule now in force, with its new id.
   * A change of `isActive` alone updates in place.
   */
  async update(client: Db, id: string, body: UpdateScheduleBody): Promise<Schedule> {
    const current = await this.get(client, id);

    const frequency = body.frequency ?? current.frequency;
    const merged = {
      assignedTo: body.assignedTo ?? current.assignedTo.id,
      frequency,
      // Switching to daily clears the days unless the client sent them.
      daysOfWeek:
        body.daysOfWeek !== undefined ? body.daysOfWeek : frequency === 'daily' ? null : current.daysOfWeek,
      windowStart: body.windowStart ?? current.windowStart,
      windowEnd: body.windowEnd ?? current.windowEnd,
      isActive: body.isActive ?? current.isActive,
    };

    const issues = scheduleShapeIssues(merged);
    if (issues.length > 0) throw AppError.of('VALIDATION_FAILED', undefined, issues);

    const structural =
      merged.assignedTo !== current.assignedTo.id ||
      merged.frequency !== current.frequency ||
      !sameDays(merged.daysOfWeek, current.daysOfWeek) ||
      merged.windowStart !== toHHmm(current.windowStart) ||
      merged.windowEnd !== toHHmm(current.windowEnd);

    if (structural) {
      const newId = unwrap(
        await client.rpc('replace_schedule', {
          p_id: id,
          p_assigned_to: merged.assignedTo,
          p_frequency: merged.frequency,
          // Daily schedules need NULL (CHECK constraint), not an empty array. The generated type
          // marks the parameter non-null only because the SQL parameter has no default.
          // eslint-disable-next-line @typescript-eslint/non-nullable-type-assertion-style -- NULL is the intended value for daily
          p_days_of_week: merged.daysOfWeek as number[],
          p_window_start: merged.windowStart,
          p_window_end: merged.windowEnd,
          p_is_active: merged.isActive,
        }),
      );
      if (!newId) throw AppError.of('NOT_FOUND');
      return this.get(client, newId);
    }

    if (merged.isActive !== current.isActive) {
      const updated = unwrap(
        await client.from('cleaning_schedules').update({ is_active: merged.isActive }).eq('id', id).select('id').maybeSingle(),
      );
      if (!updated) throw AppError.of('NOT_FOUND');
      return this.get(client, id);
    }

    return current;
  }
}
