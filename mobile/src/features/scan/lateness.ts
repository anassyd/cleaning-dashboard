import type { MyRoomsResponse } from '@cpm/shared';
import { formatClock } from '@/features/rooms/rooms-view';
import type { QueueItem } from '@/features/sync/types';
import { formatDate, t } from '@/lib/i18n';

/** A late scan, with what the warning shows (D-19: saved as proof, the occurrence stays overdue). */
export interface LateNotice {
  room: string;
  /** Scan time in the facility time zone, in the active language. */
  time: string;
  /** Today's windows of the room, e.g. "8:00 AM–9:00 AM, 3:00 PM–4:00 PM" (empty if unknown). */
  window: string;
}

/** Date ("YYYY-MM-DD") and time ("HH:mm:ss") of an instant in a time zone. */
export function localDateTime(iso: string, timeZone: string): { date: string; time: string } {
  const at = new Date(iso);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(at);
    const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? '00';
    return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}:${get('second')}` };
  } catch {
    // No time-zone data on this engine: the device is in the facility time zone (as in History).
    const pad = (value: number): string => String(value).padStart(2, '0');
    return {
      date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
      time: `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`,
    };
  }
}

/** Inside a window, bounds included (the server uses `time BETWEEN window_start AND window_end`). */
export function insideWindow(time: string, windowStart: string, windowEnd: string): boolean {
  return time >= `${windowStart}:00` && time <= `${windowEnd}:00`;
}

function roomWindows(rooms: MyRoomsResponse | null, roomId: string | null): MyRoomsResponse['items'] {
  if (!rooms || !roomId) return [];
  return rooms.items.filter((entry) => entry.room.id === roomId);
}

/**
 * Is the scan late? The server's `withinWindow` wins once synced. Before that, the device decides
 * from today's windows of the room in the cached rooms list. Null when it can't tell (unknown
 * room, or a rooms list of another day): then no warning is shown rather than a wrong one.
 */
export function isLate(item: QueueItem, rooms: MyRoomsResponse | null): boolean | null {
  if (item.serverWithinWindow !== null) return !item.serverWithinWindow;
  const windows = roomWindows(rooms, item.roomIdHint);
  if (!rooms || windows.length === 0) return null;
  const local = localDateTime(item.scannedAt, rooms.timezone);
  if (local.date !== rooms.date) return null;
  return !windows.some((entry) => insideWindow(local.time, entry.windowStart, entry.windowEnd));
}

/** The warning for a late scan, or null when the scan is on time, rejected, or can't be judged. */
export function lateNotice(item: QueueItem | null | undefined, rooms: MyRoomsResponse | null): LateNotice | null {
  if (!item || item.status === 'rejected' || isLate(item, rooms) !== true) return null;
  const windows = roomWindows(rooms, item.roomIdHint);
  let time: string;
  try {
    time = formatDate(new Date(item.scannedAt), { hour: '2-digit', minute: '2-digit', ...(rooms ? { timeZone: rooms.timezone } : {}) });
  } catch {
    time = formatDate(new Date(item.scannedAt), { hour: '2-digit', minute: '2-digit' });
  }
  return {
    room: item.roomNameHint ?? t('confirm.theRoom'),
    time,
    window: windows.map((entry) => `${formatClock(entry.windowStart)}–${formatClock(entry.windowEnd)}`).join(', '),
  };
}

/** The full late-scan sentence for the confirmation screen (en/ar). */
export function lateMessage(notice: LateNotice): string {
  return notice.window
    ? t('confirm.lateMessage', { room: notice.room, time: notice.time, window: notice.window })
    : t('confirm.lateMessageNoWindow', { room: notice.room, time: notice.time });
}
