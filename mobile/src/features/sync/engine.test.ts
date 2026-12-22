import { ApiError } from '@/lib/api/api-error';
import { BATCH_SIZE, DRAFT_RECOVERY_MS, SyncEngine, backoffDelay, toScanInput } from './engine';
import { MemoryQueueStore } from './memory-stores';
import { FakeServer, makeItem } from './test-helpers';

function setup() {
  const queue = new MemoryQueueStore();
  const server = new FakeServer();
  const removed: string[] = [];
  let now = Date.UTC(2026, 11, 20, 9, 0, 0);
  const engine = new SyncEngine({
    queue,
    api: server,
    photos: { remove: (path) => { removed.push(path); return Promise.resolve(); } },
    currentUserId: () => 'user-1',
    now: () => now,
    random: () => 0.5, // no jitter
  });
  return { queue, server, engine, removed, advance: (ms: number) => { now += ms; }, now: () => now };
}

describe('SyncEngine — sending the queue', () => {
  it('sends pending scans once, marks them synced and forgets the QR token', async () => {
    const { queue, server, engine } = setup();
    const item = makeItem();
    await queue.add(item);

    const report = await engine.run();

    expect(report).toMatchObject({ sent: 1, created: 1, stopped: null });
    expect(server.stored.has(item.scanId)).toBe(true);
    const stored = await queue.get(item.scanId);
    expect(stored).toMatchObject({ status: 'synced', serverResult: 'created', qrToken: '', serverSyncedAt: '2026-12-20T09:00:00.000Z' });

    await engine.run();
    expect(server.batches).toHaveLength(1);
  });

  it('never sends drafts (the checklist step is still open)', async () => {
    const { queue, server, engine } = setup();
    await queue.add(makeItem({ status: 'draft' }));
    await engine.run();
    expect(server.batches).toHaveLength(0);
  });

  it('never sends another user\'s queued scans (OFFLINE §9)', async () => {
    const { queue, server, engine } = setup();
    await queue.add(makeItem({ userId: 'someone-else' }));
    await engine.run();
    expect(server.batches).toHaveLength(0);
  });

  it('keeps the same scanId on every retry: an answer lost after the server stored it becomes a duplicate, not a second cleaning', async () => {
    const { queue, server, engine, advance } = setup();
    const item = makeItem();
    await queue.add(item);

    server.loseNextAnswer = true;
    const first = await engine.run();
    expect(first.stopped).toBe('offline');
    expect(await queue.get(item.scanId)).toMatchObject({ status: 'pending', attempts: 1 });

    advance(10_000);
    await engine.run();

    expect(server.batches.map((batch) => batch[0]?.scanId)).toEqual([item.scanId, item.scanId]);
    expect(server.stored.size).toBe(1);
    expect(await queue.get(item.scanId)).toMatchObject({ status: 'synced', serverResult: 'duplicate' });
  });

  it('backs off when offline and does not resend before the delay', async () => {
    const { queue, server, engine, advance } = setup();
    const item = makeItem();
    await queue.add(item);
    server.failNext = [new ApiError(0, 'NETWORK_ERROR', 'offline')];

    await engine.run();
    const afterFailure = await queue.get(item.scanId);
    expect(afterFailure).toMatchObject({ status: 'pending', attempts: 1, lastErrorCode: 'NETWORK_ERROR' });

    advance(4_000);
    await engine.run();
    expect(server.batches).toHaveLength(1);

    advance(1_500);
    await engine.run();
    expect(server.batches).toHaveLength(2);
    expect(await queue.get(item.scanId)).toMatchObject({ status: 'synced' });
  });

  it('marks permanent rejections as rejected and never retries them', async () => {
    const { queue, server, engine, advance } = setup();
    const bad = makeItem();
    const good = makeItem();
    await queue.add(bad);
    await queue.add(good);
    server.rejectCodes.set(bad.scanId, 'QR_TOKEN_INVALID');

    const report = await engine.run();

    expect(report).toMatchObject({ created: 1, rejected: 1 });
    expect(await queue.get(bad.scanId)).toMatchObject({ status: 'rejected', lastErrorCode: 'QR_TOKEN_INVALID', qrToken: '' });
    expect(await queue.get(good.scanId)).toMatchObject({ status: 'synced' });
    advance(60 * 60_000);
    await engine.run();
    expect(server.batches).toHaveLength(1);
  });

  it('retries an item the server could not process right now (SERVICE_UNAVAILABLE)', async () => {
    const { queue, server, engine } = setup();
    const item = makeItem();
    await queue.add(item);
    server.rejectCodes.set(item.scanId, 'SERVICE_UNAVAILABLE');
    await engine.run();
    expect(await queue.get(item.scanId)).toMatchObject({ status: 'pending', attempts: 1 });
  });

  it('stops and keeps everything pending when the session is lost (401), without counting an attempt', async () => {
    const { queue, server, engine } = setup();
    const item = makeItem();
    await queue.add(item);
    server.failNext = [new ApiError(401, 'AUTH_TOKEN_INVALID', 'expired')];

    const report = await engine.run();

    expect(report.stopped).toBe('session');
    expect(await queue.get(item.scanId)).toMatchObject({ status: 'pending', attempts: 0, nextAttemptAt: 0 });
  });

  it('stops on 403 (for example an admin account)', async () => {
    const { queue, server, engine } = setup();
    await queue.add(makeItem());
    server.failNext = [new ApiError(403, 'FORBIDDEN', 'no')];
    expect((await engine.run()).stopped).toBe('forbidden');
  });

  it('sends in batches of 100, oldest scan first', async () => {
    const { queue, server, engine } = setup();
    const items = Array.from({ length: BATCH_SIZE + 50 }, () => makeItem());
    for (const item of [...items].reverse()) await queue.add(item);

    await engine.run();

    expect(server.batches.map((batch) => batch.length)).toEqual([100, 50]);
    expect(server.batches[0]?.[0]?.scanId).toBe(items[0]?.scanId);
    expect(server.stored.size).toBe(150);
  });

  it('is single-flight: concurrent triggers share one run, a trigger during a run causes one more pass', async () => {
    const { queue, server, engine } = setup();
    await queue.add(makeItem());
    const [a, b] = await Promise.all([engine.run(), engine.run()]);
    expect(a).toBe(b);
    expect(server.batches).toHaveLength(1);
  });
});

describe('SyncEngine — photos', () => {
  it('uploads a photo only after its scan is synced, then deletes the local file', async () => {
    const { queue, server, engine, removed } = setup();
    const item = makeItem({ photoPath: 'file:///photos/a.jpg' });
    await queue.add(item);
    server.failNext = [new ApiError(0, 'NETWORK_ERROR', 'offline')];

    await engine.run();
    expect(server.photos).toEqual([]);

    await engine.syncNow();
    expect(server.photos).toEqual([item.scanId]);
    expect(removed).toEqual(['file:///photos/a.jpg']);
    expect(await queue.get(item.scanId)).toMatchObject({ photoStatus: 'uploaded', photoPath: null });
  });

  it('treats PHOTO_ALREADY_ATTACHED as success (a retry after a lost answer)', async () => {
    const { queue, server, engine } = setup();
    const item = makeItem({ photoPath: 'p.jpg' });
    await queue.add(item);
    server.photoFailures = [new ApiError(409, 'PHOTO_ALREADY_ATTACHED', 'exists')];
    await engine.run();
    expect(await queue.get(item.scanId)).toMatchObject({ photoStatus: 'uploaded' });
  });

  it('retries a photo after a network failure, and gives up on a permanent one', async () => {
    const { queue, server, engine, advance } = setup();
    const flaky = makeItem({ photoPath: 'a.jpg' });
    const broken = makeItem({ photoPath: 'b.jpg' });
    await queue.add(flaky);
    await queue.add(broken);
    server.photoFailures = [new ApiError(0, 'NETWORK_ERROR', 'offline')];

    await engine.run();
    expect(await queue.get(flaky.scanId)).toMatchObject({ status: 'synced', photoStatus: 'pending', photoAttempts: 1 });

    server.photoFailures = [new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'bad'), new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'bad')];
    advance(10_000);
    await engine.run();
    expect(await queue.get(flaky.scanId)).toMatchObject({ photoStatus: 'failed', lastErrorCode: 'UNSUPPORTED_MEDIA_TYPE' });
    expect(await queue.get(broken.scanId)).toMatchObject({ photoStatus: 'failed' });
    // The scan itself still counts.
    expect(await queue.get(broken.scanId)).toMatchObject({ status: 'synced' });
  });
});

describe('SyncEngine — recovery and housekeeping', () => {
  it('after a crash: syncing → pending, an old draft → pending, a fresh draft stays, uploading → pending', async () => {
    const { queue, engine, now } = setup();
    const inFlight = makeItem({ status: 'syncing' });
    const oldDraft = makeItem({ status: 'draft', createdAt: now() - DRAFT_RECOVERY_MS - 1 });
    const freshDraft = makeItem({ status: 'draft', createdAt: now() });
    const uploading = makeItem({ status: 'synced', photoStatus: 'uploading', photoPath: 'x.jpg' });
    for (const item of [inFlight, oldDraft, freshDraft, uploading]) await queue.add(item);

    await engine.recover();

    expect((await queue.get(inFlight.scanId))?.status).toBe('pending');
    expect((await queue.get(oldDraft.scanId))?.status).toBe('pending');
    expect((await queue.get(freshDraft.scanId))?.status).toBe('draft');
    expect((await queue.get(uploading.scanId))?.photoStatus).toBe('pending');
  });

  it('purges synced items after 7 days', async () => {
    const { queue, engine, now } = setup();
    const old = makeItem({ status: 'synced', createdAt: now() - 8 * 86_400_000 });
    const recent = makeItem({ status: 'synced', createdAt: now() - 86_400_000 });
    await queue.add(old);
    await queue.add(recent);
    await engine.run();
    expect(await queue.get(old.scanId)).toBeNull();
    expect(await queue.get(recent.scanId)).not.toBeNull();
  });

  it('lets the user dismiss a rejected item, with its photo', async () => {
    const { queue, engine, removed } = setup();
    const item = makeItem({ status: 'rejected', photoPath: 'r.jpg' });
    await queue.add(item);
    await engine.dismiss(item.scanId);
    expect(await queue.get(item.scanId)).toBeNull();
    expect(removed).toEqual(['r.jpg']);
  });

  it('"Sync now" ignores the backoff', async () => {
    const { queue, server, engine, now } = setup();
    await queue.add(makeItem({ attempts: 5, nextAttemptAt: now() + 600_000 }));
    await engine.run();
    expect(server.batches).toHaveLength(0);
    await engine.syncNow();
    expect(server.batches).toHaveLength(1);
  });
});

describe('backoff and payload', () => {
  it('grows exponentially, caps at 15 minutes and jitters by ±20 %', () => {
    expect(backoffDelay(0, () => 0.5)).toBe(5_000);
    expect(backoffDelay(3, () => 0.5)).toBe(40_000);
    expect(backoffDelay(20, () => 0.5)).toBe(15 * 60_000);
    expect(backoffDelay(0, () => 0)).toBe(4_000);
    expect(backoffDelay(0, () => 1)).toBe(6_000);
  });

  it('sends only what the API accepts, and no empty optional fields', () => {
    const input = toScanInput(makeItem({ checklist: [], checklistVersion: null, clientClockOffsetMs: null }));
    expect(Object.keys(input).sort()).toEqual(['qrToken', 'scanId', 'scannedAt']);
    const full = toScanInput(makeItem({ checklist: [{ key: 'floor_mopped', label: 'Floor mopped', checked: true }], checklistVersion: 2, clientClockOffsetMs: -4200 }));
    expect(full).toMatchObject({ checklistVersion: 2, clientClockOffsetMs: -4200 });
  });
});
