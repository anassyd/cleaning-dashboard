import type { MyRoomsResponse, OccurrenceStatus, RoomPriority } from '@cpm/shared';
import type { QueueItem } from '@/features/sync/types';
import { insideWindow, localDateTime } from '@/features/scan/lateness';
import { formatNumber, t } from '@/lib/i18n';

export type RoomItem = MyRoomsResponse['items'][number];

export interface RoomRow extends RoomItem {
  /** A scan of this room is saved on the device and not yet on the server (shown as "Pending sync"). */
  pendingSync: boolean;
}

export type StatusFilter = 'all' | OccurrenceStatus;

export interface RoomFilters {
  search: string;
  floor: number | null;
  status: StatusFilter;
}

const UNSENT = new Set<QueueItem['status']>(['draft', 'pending', 'syncing']);

/**
 * Marks rooms that have an unsent scan in the queue (MOBILE §2.4). With the list's day and time zone,
 * a scan only marks the occurrence whose window it falls in: a late scan (D-19) completes nothing,
 * so an overdue occurrence stays overdue instead of looking "Pending sync".
 */
export function withQueue(
  items: readonly RoomItem[],
  queue: readonly QueueItem[],
  day: Pick<MyRoomsResponse, 'date' | 'timezone'> | null = null,
): RoomRow[] {
  const unsent = queue.filter((item) => UNSENT.has(item.status) && item.roomIdHint);
  if (!day) {
    const pendingRooms = new Set(unsent.map((item) => item.roomIdHint));
    return items.map((item) => ({ ...item, pendingSync: pendingRooms.has(item.room.id) }));
  }
  const local = unsent.map((item) => ({ roomId: item.roomIdHint, at: localDateTime(item.scannedAt, day.timezone) }));
  return items.map((item) => ({
    ...item,
    pendingSync: local.some(
      (scan) => scan.roomId === item.room.id && scan.at.date === day.date && insideWindow(scan.at.time, item.windowStart, item.windowEnd),
    ),
  }));
}

const ORDER: Readonly<Record<OccurrenceStatus, number>> = { overdue: 0, due: 1, missed: 2, done: 3 };

/** Overdue first, then due by window start, then done (MOBILE §2.4). */
export function sortRooms(rows: readonly RoomRow[]): RoomRow[] {
  return [...rows].sort(
    (a, b) => ORDER[a.status] - ORDER[b.status] || a.windowStart.localeCompare(b.windowStart) || a.room.name.localeCompare(b.room.name),
  );
}

/** Search (case-insensitive, room name), floor and status combine. */
export function filterRooms(rows: readonly RoomRow[], filters: RoomFilters): RoomRow[] {
  const search = filters.search.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (search === '' || row.room.name.toLowerCase().includes(search)) &&
      (filters.floor === null || row.room.floor === filters.floor) &&
      (filters.status === 'all' || row.status === filters.status),
  );
}

export function floorsOf(rows: readonly RoomRow[]): number[] {
  return [...new Set(rows.map((row) => row.room.floor))].sort((a, b) => a - b);
}

/** Counts per status, after search and floor but before the status filter (the tab badges). */
export function statusCounts(rows: readonly RoomRow[], filters: Omit<RoomFilters, 'status'>): Record<StatusFilter, number> {
  const scoped = filterRooms(rows, { ...filters, status: 'all' });
  const counts: Record<StatusFilter, number> = { all: scoped.length, due: 0, done: 0, overdue: 0, missed: 0 };
  for (const row of scoped) counts[row.status] += 1;
  return counts;
}

export interface RoomExtras {
  priority: RoomPriority | null;
  /** A signed URL of the room photo, or null (the card shows the bed-icon tile then). */
  photoUrl: string | null;
}

/**
 * Priority and photo of a room (D-44). Optional in the shared type so a rooms list cached before
 * D-44 still parses: then there is no chip, and the card shows the bed-icon tile.
 */
export function roomExtras(item: Pick<RoomItem, 'room'>): RoomExtras {
  return { priority: item.room.priority ?? null, photoUrl: item.room.photoUrl ?? null };
}

/** "08:00" → { time: "8:00", suffix: "AM" } in the active language (12-hour times on the cards). */
export function clockParts(hhmm: string): { time: string; suffix: string } | null {
  const [h, m] = hhmm.split(':');
  const hour = Number(h);
  const minute = Number(m);
  if (!Number.isInteger(hour) || m === undefined || !Number.isInteger(minute)) return null;
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return { time: `${formatNumber(hour12)}:${formatNumber(minute).padStart(2, formatNumber(0))}`, suffix: t(hour < 12 ? 'time.am' : 'time.pm') };
}

/** "08:00" → "8:00 AM" (Arabic: "٨:٠٠ ص"). */
export function formatClock(hhmm: string): string {
  const parts = clockParts(hhmm);
  return parts ? `${parts.time} ${parts.suffix}` : hhmm;
}
