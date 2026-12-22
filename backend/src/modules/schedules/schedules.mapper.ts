import type { Schedule } from '@cpm/shared';
import { toHHmm, toUtcIso } from '../../lib/time.js';

/** Columns for a schedule plus its assignee's name (admin reads all profiles through RLS). */
export const SCHEDULE_COLUMNS =
  'id, room_id, assigned_to, frequency, days_of_week, window_start, window_end, is_active, created_at, updated_at, assignee:profiles!cleaning_schedules_assigned_to_fkey(id, name)';

export interface ScheduleRow {
  id: string;
  room_id: string;
  assigned_to: string;
  frequency: 'daily' | 'weekly';
  days_of_week: number[] | null;
  window_start: string;
  window_end: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  assignee: { id: string; name: string } | null;
}

export function toSchedule(row: ScheduleRow): Schedule {
  return {
    id: row.id,
    roomId: row.room_id,
    assignedTo: { id: row.assigned_to, name: row.assignee?.name ?? '' },
    frequency: row.frequency,
    daysOfWeek: row.days_of_week,
    windowStart: toHHmm(row.window_start),
    windowEnd: toHHmm(row.window_end),
    isActive: row.is_active,
    createdAt: toUtcIso(row.created_at),
    updatedAt: toUtcIso(row.updated_at),
  };
}
