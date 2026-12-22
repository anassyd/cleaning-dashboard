import type { MyRoomsResponse } from '@cpm/shared';
import { MemoryKeyValueStore, MemoryQueueStore } from '@/features/sync/memory-stores';
import { ClockOffset } from '@/lib/clock';
import { captureScan, checklistFromTemplate, confirmScan } from './capture';
import { ScanDebouncer, parseQrPayload } from './qr';

const TOKEN = 'Pi2lI5AXx76c4oasJRvCz5wDMyqEp1L92EdNtZCdE4Y_';

describe('QR payload', () => {
  it('accepts cpm:v1:<token>', () => {
    expect(parseQrPayload(`cpm:v1:${TOKEN}`)).toEqual({ ok: true, token: TOKEN });
    expect(parseQrPayload(`  cpm:v1:${TOKEN}\n`)).toEqual({ ok: true, token: TOKEN });
  });

  it('refuses foreign codes and malformed tokens', () => {
    expect(parseQrPayload('https://example.com')).toEqual({ ok: false, reason: 'foreign' });
    expect(parseQrPayload('cpm:v2:abc')).toEqual({ ok: false, reason: 'foreign' });
    expect(parseQrPayload('cpm:v1:short')).toEqual({ ok: false, reason: 'malformed' });
    expect(parseQrPayload(`cpm:v1:${TOKEN}<script>`)).toEqual({ ok: false, reason: 'malformed' });
  });

  it('ignores the same code for 5 seconds (Q-15), but not a different one', () => {
    let now = 0;
    const debouncer = new ScanDebouncer(5_000, () => now);
    expect(debouncer.accept('A')).toBe(true);
    now = 4_999;
    expect(debouncer.accept('A')).toBe(false);
    expect(debouncer.accept('B')).toBe(true);
    now = 20_000;
    expect(debouncer.accept('B')).toBe(true);
  });
});

const ROOMS: MyRoomsResponse = {
  date: '2026-12-20',
  timezone: 'Africa/Cairo',
  checklistVersion: 3,
  checklistTemplate: [{ key: 'floor_mopped', label: 'Floor mopped' }],
  items: [
    {
      scheduleId: 'a2000000-0000-4000-8000-000000000001',
      room: { id: 'a1000000-0000-4000-8000-000000000001', name: 'Room 101', floor: 1 },
      windowStart: '08:00',
      windowEnd: '09:00',
      status: 'due',
      completedScan: null,
      qrTokenHash: 'hash-of-token',
    },
  ],
};

function deps(queue: MemoryQueueStore, rooms: MyRoomsResponse | null = ROOMS) {
  return {
    queue,
    userId: 'user-1',
    clockOffsetMs: -4200,
    rooms,
    uuid: () => '4b6f0000-0000-4000-8000-000000000001',
    sha256Hex: (text: string) => Promise.resolve(text === TOKEN ? 'hash-of-token' : 'other'),
    now: () => new Date('2026-12-20T08:15:00.000Z'),
  };
}

describe('capturing a scan', () => {
  it('writes a draft to the queue first, recognising the room offline from the token hash', async () => {
    const queue = new MemoryQueueStore();
    const { item, room } = await captureScan(TOKEN, deps(queue));
    expect(room?.name).toBe('Room 101');
    expect(await queue.get(item.scanId)).toMatchObject({
      status: 'draft',
      qrToken: TOKEN,
      roomIdHint: 'a1000000-0000-4000-8000-000000000001',
      scannedAt: '2026-12-20T08:15:00.000Z',
      clientClockOffsetMs: -4200,
      checklistVersion: 3,
    });
  });

  it('still saves a scan of an unknown room (the server decides at sync time)', async () => {
    const queue = new MemoryQueueStore();
    const { item, room } = await captureScan('X'.repeat(40), deps(queue));
    expect(room).toBeNull();
    expect((await queue.get(item.scanId))?.status).toBe('draft');
  });

  it('confirming adds the checklist with its version and makes the scan sendable', async () => {
    const queue = new MemoryQueueStore();
    const { item } = await captureScan(TOKEN, deps(queue));
    await confirmScan(queue, item.scanId, { checklist: [{ key: 'floor_mopped', label: 'Floor mopped', checked: true }], photoPath: 'file:///p.jpg' });
    expect(await queue.get(item.scanId)).toMatchObject({ status: 'pending', checklistVersion: 3, photoPath: 'file:///p.jpg' });
  });

  it('skipping keeps the scan (no manual check-off, but the scan itself always counts)', async () => {
    const queue = new MemoryQueueStore();
    const { item } = await captureScan(TOKEN, deps(queue));
    await confirmScan(queue, item.scanId, { checklist: null, photoPath: null });
    expect(await queue.get(item.scanId)).toMatchObject({ status: 'pending', checklist: null, checklistVersion: null });
  });

  it('confirms only drafts (a second tap changes nothing)', async () => {
    const queue = new MemoryQueueStore();
    const { item } = await captureScan(TOKEN, deps(queue));
    await confirmScan(queue, item.scanId, { checklist: null, photoPath: null });
    await queue.update(item.scanId, { status: 'synced' });
    await confirmScan(queue, item.scanId, { checklist: [{ key: 'floor_mopped', label: 'x', checked: true }], photoPath: null });
    expect((await queue.get(item.scanId))?.checklist).toBeNull();
  });

  it('builds unchecked rows from the template', () => {
    expect(checklistFromTemplate(ROOMS.checklistTemplate)).toEqual([{ key: 'floor_mopped', label: 'Floor mopped', checked: false }]);
  });
});

describe('clock offset (D-17)', () => {
  it('remembers the last offset across restarts and flags more than 2 minutes', async () => {
    const store = new MemoryKeyValueStore();
    const clock = new ClockOffset(store);
    await clock.load();
    expect(clock.get()).toBeNull();
    clock.observe(Date.UTC(2026, 11, 20, 9, 0, 0), Date.UTC(2026, 11, 20, 9, 3, 0));
    expect(clock.get()).toBe(180_000);
    expect(clock.isSuspicious()).toBe(true);

    const restarted = new ClockOffset(store);
    await restarted.load();
    expect(restarted.get()).toBe(180_000);

    restarted.observe(Date.UTC(2026, 11, 20, 9, 0, 0), Date.UTC(2026, 11, 20, 9, 0, 30));
    expect(restarted.isSuspicious()).toBe(false);
  });
});
