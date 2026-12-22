import { makeItem } from '@/features/sync/test-helpers';
import { filterRooms, floorsOf, formatClock, roomExtras, sortRooms, statusCounts, withQueue, type RoomItem } from './rooms-view';

function room(name: string, floor: number, status: RoomItem['status'], windowStart: string, id = name): RoomItem {
  return {
    scheduleId: `s-${name}-${windowStart}`,
    room: { id, name, floor },
    windowStart,
    windowEnd: '23:00',
    status,
    completedScan: null,
    qrTokenHash: 'h',
  };
}

const ITEMS = [
  room('Room 201', 2, 'done', '08:00'),
  room('Room 101', 1, 'due', '11:00'),
  room('Room 102', 1, 'overdue', '09:00'),
  room('Room 103', 1, 'due', '08:00'),
];

describe('rooms view', () => {
  it('orders overdue first, then due by window start, then done', () => {
    expect(sortRooms(withQueue(ITEMS, [])).map((row) => row.room.name)).toEqual(['Room 102', 'Room 103', 'Room 101', 'Room 201']);
  });

  it('marks rooms with an unsent scan as pending sync, but not after the scan synced', () => {
    const rows = withQueue(ITEMS, [makeItem({ roomIdHint: 'Room 101', status: 'pending' }), makeItem({ roomIdHint: 'Room 201', status: 'synced' })]);
    expect(rows.find((row) => row.room.name === 'Room 101')?.pendingSync).toBe(true);
    expect(rows.find((row) => row.room.name === 'Room 201')?.pendingSync).toBe(false);
  });

  it('combines search, floor and status', () => {
    const rows = withQueue(ITEMS, []);
    expect(filterRooms(rows, { search: '10', floor: 1, status: 'due' }).map((row) => row.room.name).sort()).toEqual(['Room 101', 'Room 103']);
    expect(filterRooms(rows, { search: 'room 2', floor: null, status: 'all' })).toHaveLength(1);
    expect(filterRooms(rows, { search: 'nothing', floor: null, status: 'all' })).toHaveLength(0);
  });

  it('derives floors and status counts (counts follow search and floor, not the status tab)', () => {
    const rows = withQueue(ITEMS, []);
    expect(floorsOf(rows)).toEqual([1, 2]);
    expect(statusCounts(rows, { search: '', floor: 1 })).toEqual({ all: 3, due: 2, overdue: 1, done: 0, missed: 0 });
  });
});

describe('room extras and times (reference design)', () => {
  const base = { id: 'r1', name: 'Room 1', floor: 1 };

  it('reads the priority and the signed photo URL of the room (D-44)', () => {
    expect(roomExtras({ room: { ...base, priority: 'high', photoUrl: 'https://cdn.test/r1.jpg' } })).toEqual({ priority: 'high', photoUrl: 'https://cdn.test/r1.jpg' });
    expect(roomExtras({ room: { ...base, priority: 'low', photoUrl: null } })).toEqual({ priority: 'low', photoUrl: null });
  });

  it('falls back to no chip and the icon tile for a list cached before D-44', () => {
    expect(roomExtras({ room: base })).toEqual({ priority: null, photoUrl: null });
  });

  it('formats HH:mm as a 12-hour time', () => {
    expect(formatClock('08:00')).toBe('8:00 AM');
    expect(formatClock('12:30')).toBe('12:30 PM');
    expect(formatClock('00:15')).toBe('12:15 AM');
    expect(formatClock('17:45')).toBe('5:45 PM');
  });
});
