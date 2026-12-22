import { makeItem } from '@/features/sync/test-helpers';
import type { MyRoomsResponse } from '@cpm/shared';
import { describe as describeScan } from './ConfirmationScreen';
import { isLate, lateNotice } from './lateness';

jest.mock('expo-router', () => ({ useRouter: () => ({}), useLocalSearchParams: () => ({}) }));

describe('confirmation messages (MOBILE §2.7)', () => {
  it('recorded, and already recorded (idempotent success)', () => {
    expect(describeScan(makeItem({ status: 'synced', serverResult: 'created', roomNameHint: 'Room 101' }), true, 0)).toMatchObject({ title: 'Cleaning Completed!', message: 'Room 101 has been cleaned successfully.' });
    expect(describeScan(makeItem({ status: 'synced', serverResult: 'duplicate' }), true, 0).title).toBe('Already recorded');
  });

  it('offline: saved on the device, with the number waiting', () => {
    expect(describeScan(makeItem({ status: 'pending' }), false, 3)).toMatchObject({ title: 'No Internet Connection', message: expect.stringContaining('saved') as string });
  });

  it('sending while online', () => {
    expect(describeScan(makeItem({ status: 'syncing' }), true, 1).title).toBe('Sync in Progress');
  });

  it('a replaced QR code tells the user to scan the new one', () => {
    const view = describeScan(makeItem({ status: 'rejected', lastErrorCode: 'QR_TOKEN_INVALID' }), true, 0);
    expect(view.title).toBe('QR code not valid');
    expect(view.message).toMatch(/Scan the new code/);
  });

  it('a room not assigned to the user is explained', () => {
    expect(describeScan(makeItem({ status: 'rejected', lastErrorCode: 'ROOM_NOT_ASSIGNED' }), true, 0).title).toBe('Not your room');
  });
});

describe('late scans (D-19)', () => {
  const ROOM = '7d1f0000-0000-4000-8000-000000000101';
  const window = (windowStart: string, windowEnd: string): MyRoomsResponse['items'][number] => ({
    scheduleId: '00000000-0000-4000-8000-0000000000' + windowStart.slice(0, 2),
    room: { id: ROOM, name: 'Room 101', floor: 1 },
    windowStart,
    windowEnd,
    status: 'overdue',
    completedScan: null,
    qrTokenHash: 'a'.repeat(64),
  });
  const ROOMS: MyRoomsResponse = { date: '2026-12-20', timezone: 'Africa/Cairo', checklistVersion: 1, checklistTemplate: [], items: [window('08:00', '09:00'), window('15:00', '16:00')] };
  // 11:56Z = 13:56 in Cairo: outside both windows.
  const lateItem = (overrides = {}) => makeItem({ roomIdHint: ROOM, roomNameHint: 'Room 101', scannedAt: '2026-12-20T11:56:00.000Z', ...overrides });

  it('is judged on the device from today\'s windows, and the server verdict wins once synced', () => {
    expect(isLate(lateItem(), ROOMS)).toBe(true);
    expect(isLate(lateItem({ scannedAt: '2026-12-20T06:30:00.000Z' }), ROOMS)).toBe(false);
    expect(isLate(lateItem({ scannedAt: '2026-12-20T14:00:00.000Z' }), ROOMS)).toBe(false); // 16:00 Cairo, end included
    expect(isLate(lateItem({ status: 'synced', serverWithinWindow: true }), ROOMS)).toBe(false);
    expect(isLate(lateItem({ scannedAt: '2026-12-20T06:30:00.000Z', status: 'synced', serverWithinWindow: false }), ROOMS)).toBe(true);
    expect(isLate(lateItem({ roomIdHint: null }), ROOMS)).toBeNull();
    expect(isLate(lateItem({ scannedAt: '2026-12-21T11:56:00.000Z' }), ROOMS)).toBeNull(); // rooms list of another day
  });

  it('a synced late scan is a warning, never "Cleaning Completed!"', () => {
    const item = lateItem({ status: 'synced', serverResult: 'created', serverWithinWindow: false });
    const view = describeScan(item, true, 0, lateNotice(item, ROOMS));
    expect(view.title).toBe('Late scan');
    expect(view.tone).toBe('overdue');
    expect(view.message).toMatch(/outside its cleaning window \(8:00 AM–9:00 AM, 3:00 PM–4:00 PM\)/);
    expect(view.message).toMatch(/still counts as overdue/);
  });

  it('offline, the offline state stays the headline (the screen adds the late banner)', () => {
    const item = lateItem({ status: 'pending' });
    expect(lateNotice(item, ROOMS)).not.toBeNull();
    expect(describeScan(item, false, 1, lateNotice(item, ROOMS)).title).toBe('No Internet Connection');
  });
});
