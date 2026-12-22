import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ApiError } from '@/lib/api/api-error';
import { attachDraftPhoto, confirmScan } from '@/features/scan/capture';
import { DRAFT_RECOVERY_MS, SyncEngine } from './engine';
import { NodeSqliteDatabase } from './node-sqlite';
import { SqliteKeyValueStore, SqliteQueueStore, migrate } from './sqlite-stores';
import { FakeServer, makeItem } from './test-helpers';

/**
 * The real SQLite queue (sqlite-stores.ts) on a real SQLite database file. "Killing the app" closes the
 * connection without any cleanup and opens the same file again with new objects, as a restart does.
 */

const files: string[] = [];
const NOW = Date.UTC(2026, 11, 20, 9, 0, 0);

function dbFile(): string {
  const file = path.join(os.tmpdir(), `cpm-queue-${randomUUID()}.db`);
  files.push(file, `${file}-wal`, `${file}-shm`);
  return file;
}

function photoFile(): string {
  const file = path.join(os.tmpdir(), `cpm-photo-${randomUUID()}.jpg`);
  fs.writeFileSync(file, 'jpeg bytes');
  files.push(file);
  return file;
}

afterAll(() => {
  for (const file of files) fs.rmSync(file, { force: true });
});

/** One "launch" of the app on a database file: open, migrate, build the stores and the engine. */
async function launch(file: string, server = new FakeServer(), now = () => NOW) {
  const db = new NodeSqliteDatabase(file);
  await migrate(db);
  const queue = new SqliteQueueStore(db);
  const kv = new SqliteKeyValueStore(db);
  const errors: string[] = [];
  const engine = new SyncEngine({
    queue,
    api: server,
    // Like the app: the photo file is deleted from disk.
    photos: { remove: (photo) => { fs.rmSync(photo, { force: true }); return Promise.resolve(); } },
    currentUserId: () => 'user-1',
    now,
    random: () => 0.5,
    onError: (message) => { errors.push(message); },
  });
  return { db, queue, kv, engine, server, errors };
}

describe('SQLite queue — schema and persistence', () => {
  it('creates the schema once (user_version 2, WAL) and a second migrate changes nothing', async () => {
    const file = dbFile();
    const { db, queue } = await launch(file);
    await queue.add(makeItem());
    await migrate(db);

    expect(db.query<{ user_version: number }>('PRAGMA user_version')[0]?.user_version).toBe(2);
    expect(db.query<{ journal_mode: string }>('PRAGMA journal_mode')[0]?.journal_mode).toBe('wal');
    expect(db.query<{ n: number }>('SELECT COUNT(*) AS n FROM scan_queue')[0]?.n).toBe(1);
    db.close();
  });

  it('stores every field and reads it back unchanged (checklist JSON, nulls, numbers)', async () => {
    const { db, queue } = await launch(dbFile());
    const item = makeItem({
      roomIdHint: '7d1f0000-0000-4000-8000-000000000001',
      roomNameHint: 'Room 101',
      clientClockOffsetMs: -4200,
      checklist: [{ key: 'floor_mopped', label: 'Floor mopped', checked: true }],
      checklistVersion: 2,
      photoPath: '/docs/pending-photos/x.jpg',
      status: 'draft',
      attempts: 3,
      nextAttemptAt: NOW + 5_000,
      serverWithinWindow: false,
    });
    await queue.add(item);
    expect(await queue.get(item.scanId)).toEqual(item);
    db.close();
  });

  it('a scan saved before the app is killed is still there, unchanged, after a restart', async () => {
    const file = dbFile();
    const first = await launch(file);
    const item = makeItem({ checklist: [{ key: 'bin_emptied', label: 'Bin emptied', checked: false }], checklistVersion: 1 });
    await first.queue.add(item);
    await first.kv.set('clock.offset', '1200');
    first.db.close(); // killed: no cleanup

    const second = await launch(file);
    expect(await second.queue.get(item.scanId)).toEqual(item);
    expect(await second.kv.get('clock.offset')).toBe('1200');
    second.db.close();
  });

  it('the scanId is the primary key: the same scan can never be queued twice', async () => {
    const { db, queue } = await launch(dbFile());
    const item = makeItem();
    await queue.add(item);
    await expect(queue.add(item)).rejects.toThrow(/UNIQUE|PRIMARY KEY/i);
    expect(await queue.list('user-1')).toHaveLength(1);
    db.close();
  });

  it('updateMany is all-or-nothing: a failure in the middle leaves every row as it was', async () => {
    const { db, queue } = await launch(dbFile());
    const a = makeItem();
    const b = makeItem();
    await queue.add(a);
    await queue.add(b);

    db.faults.failTransactionAtStatement = 2;
    await expect(
      queue.updateMany([
        { scanId: a.scanId, patch: { status: 'synced' } },
        { scanId: b.scanId, patch: { status: 'synced' } },
      ]),
    ).rejects.toThrow('injected storage failure');

    expect((await queue.get(a.scanId))?.status).toBe('pending');
    expect((await queue.get(b.scanId))?.status).toBe('pending');
    db.close();
  });
});

describe('SQLite queue — the queries the engine relies on', () => {
  it('due(): only pending items of this user whose backoff is over, oldest first, at most the limit', async () => {
    const { db, queue } = await launch(dbFile());
    const old = makeItem({ scannedAt: '2026-12-20T07:00:00.000Z' });
    const recent = makeItem({ scannedAt: '2026-12-20T08:00:00.000Z' });
    const third = makeItem({ scannedAt: '2026-12-20T08:30:00.000Z' });
    const waiting = makeItem({ nextAttemptAt: NOW + 60_000 });
    const draft = makeItem({ status: 'draft' });
    const otherUser = makeItem({ userId: 'user-2' });
    const synced = makeItem({ status: 'synced' });
    for (const item of [recent, third, old, waiting, draft, otherUser, synced]) await queue.add(item);

    const due = await queue.due('user-1', NOW, 2);
    expect(due.map((item) => item.scanId)).toEqual([old.scanId, recent.scanId]);
    db.close();
  });

  it('photosDue(): photos of synced scans only, after their backoff', async () => {
    const { db, queue } = await launch(dbFile());
    const ready = makeItem({ status: 'synced', photoStatus: 'pending', photoPath: '/a.jpg' });
    const later = makeItem({ status: 'synced', photoStatus: 'pending', photoPath: '/b.jpg', photoNextAttemptAt: NOW + 1 });
    const notSynced = makeItem({ status: 'pending', photoStatus: 'pending', photoPath: '/c.jpg' });
    for (const item of [ready, later, notSynced]) await queue.add(item);

    expect((await queue.photosDue('user-1', NOW)).map((item) => item.scanId)).toEqual([ready.scanId]);
    db.close();
  });

  it('recover(): syncing → pending, uploading → pending, old drafts → pending, recent drafts untouched', async () => {
    const { db, queue } = await launch(dbFile());
    const syncing = makeItem({ status: 'syncing' });
    const uploading = makeItem({ status: 'synced', photoStatus: 'uploading', photoPath: '/p.jpg' });
    const oldDraft = makeItem({ status: 'draft', createdAt: NOW - DRAFT_RECOVERY_MS - 1 });
    const freshDraft = makeItem({ status: 'draft', createdAt: NOW - 1_000 });
    for (const item of [syncing, uploading, oldDraft, freshDraft]) await queue.add(item);

    await queue.recover(NOW - DRAFT_RECOVERY_MS);

    expect((await queue.get(syncing.scanId))?.status).toBe('pending');
    expect((await queue.get(uploading.scanId))?.photoStatus).toBe('pending');
    expect((await queue.get(oldDraft.scanId))?.status).toBe('pending');
    expect((await queue.get(freshDraft.scanId))?.status).toBe('draft');
    db.close();
  });

  it('syncedBefore(): never offers an item whose photo is still waiting to be uploaded', async () => {
    const { db, queue } = await launch(dbFile());
    const old = NOW - 8 * 24 * 60 * 60_000;
    const done = makeItem({ status: 'synced', createdAt: old });
    const photoWaiting = makeItem({ status: 'synced', photoStatus: 'pending', photoPath: '/w.jpg', createdAt: old });
    const pending = makeItem({ status: 'pending', createdAt: old });
    for (const item of [done, photoWaiting, pending]) await queue.add(item);

    expect((await queue.syncedBefore(NOW)).map((item) => item.scanId)).toEqual([done.scanId]);
    db.close();
  });
});

describe('SQLite queue + sync engine — restarts, crashes and failures', () => {
  it('offline scan → app killed → relaunched → online: sent exactly once', async () => {
    const file = dbFile();
    const server = new FakeServer();
    const first = await launch(file, server);
    const item = makeItem();
    await first.queue.add(item);
    server.failNext = [new ApiError(0, 'NETWORK_ERROR', 'offline')];
    expect((await first.engine.run()).stopped).toBe('offline');
    first.db.close();

    const second = await launch(file, server, () => NOW + 60_000);
    await second.engine.recover();
    await second.engine.run();
    await second.engine.syncNow();

    expect(await second.queue.get(item.scanId)).toMatchObject({ status: 'synced', serverResult: 'created', qrToken: '' });
    expect(server.batches.flat().filter((scan) => scan.scanId === item.scanId)).toHaveLength(2); // the failed try + the real one
    expect(server.stored.size).toBe(1);
    second.db.close();
  });

  it('killed in the middle of a sync (rows left "syncing"): the relaunch resends with the same scanId → duplicate, no second cleaning', async () => {
    const file = dbFile();
    const server = new FakeServer();
    const first = await launch(file, server);
    const item = makeItem();
    await first.queue.add(item);
    // The server stores the scan; the app dies before it writes the answer.
    server.stored.set(item.scanId, { scanId: item.scanId, qrToken: item.qrToken, scannedAt: item.scannedAt });
    await first.queue.update(item.scanId, { status: 'syncing' });
    first.db.close();

    const second = await launch(file, server);
    await second.engine.recover();
    await second.engine.run();

    expect(await second.queue.get(item.scanId)).toMatchObject({ status: 'synced', serverResult: 'duplicate' });
    expect(server.stored.size).toBe(1);
    second.db.close();
  });

  it('the answer is lost after the server stored the scan, then the app restarts: the retry is a duplicate', async () => {
    const file = dbFile();
    const server = new FakeServer();
    const first = await launch(file, server);
    const item = makeItem();
    await first.queue.add(item);
    server.loseNextAnswer = true;
    await first.engine.run();
    expect((await first.queue.get(item.scanId))?.status).toBe('pending');
    first.db.close();

    const second = await launch(file, server, () => NOW + 60_000);
    await second.engine.recover();
    await second.engine.syncNow();
    expect(await second.queue.get(item.scanId)).toMatchObject({ status: 'synced', serverResult: 'duplicate' });
    expect(server.stored.size).toBe(1);
    second.db.close();
  });

  it('a storage failure while saving the answers: the run ends with "error" (no exception), nothing is left "syncing", the next run finishes it', async () => {
    const { db, queue, engine, server, errors } = await launch(dbFile());
    const item = makeItem();
    await queue.add(item);

    const realUpdateMany = queue.updateMany.bind(queue);
    let call = 0;
    queue.updateMany = async (updates) => {
      call += 1;
      if (call === 2) db.faults.failTransactionAtStatement = 1; // the "save the answers" transaction
      return realUpdateMany(updates);
    };

    const report = await engine.run();
    expect(report.stopped).toBe('error');
    expect(errors).toEqual(['sync run failed']);
    expect((await queue.get(item.scanId))?.status).toBe('pending');

    queue.updateMany = realUpdateMany;
    await engine.run();
    expect(await queue.get(item.scanId)).toMatchObject({ status: 'synced', serverResult: 'duplicate' });
    expect(server.stored.size).toBe(1);
    db.close();
  });

  it('a draft is never sent; confirming it makes it pending with its checklist and photo', async () => {
    const { db, queue, engine, server } = await launch(dbFile());
    const draft = makeItem({ status: 'draft', checklistVersion: 3 });
    await queue.add(draft);
    await engine.run();
    expect(server.batches).toHaveLength(0);

    const photo = photoFile();
    await confirmScan(queue, draft.scanId, { checklist: [{ key: 'floor_mopped', label: 'Floor mopped', checked: true }], photoPath: photo });
    await engine.run();
    expect(server.stored.get(draft.scanId)).toMatchObject({ checklistVersion: 3, checklist: [{ key: 'floor_mopped', label: 'Floor mopped', checked: true }] });
    db.close();
  });

  it('saving the checklist fails: the scan stays a draft with its photo; confirming again works', async () => {
    const { db, queue } = await launch(dbFile());
    const draft = makeItem({ status: 'draft' });
    await queue.add(draft);
    const photo = photoFile();
    await attachDraftPhoto(queue, draft.scanId, photo);

    db.faults.failNextWrite = true;
    await expect(confirmScan(queue, draft.scanId, { checklist: null, photoPath: photo })).rejects.toThrow('injected storage failure');
    expect(await queue.get(draft.scanId)).toMatchObject({ status: 'draft', photoPath: photo });

    await confirmScan(queue, draft.scanId, { checklist: null, photoPath: photo });
    expect(await queue.get(draft.scanId)).toMatchObject({ status: 'pending', photoPath: photo });
    db.close();
  });

  it('killed on the checklist step after taking a photo: the next launch (10 min later) recovers the draft WITH its photo and sends both', async () => {
    const file = dbFile();
    const server = new FakeServer();
    const first = await launch(file, server);
    const draft = makeItem({ status: 'draft', createdAt: NOW });
    await first.queue.add(draft);
    const photo = photoFile();
    await attachDraftPhoto(first.queue, draft.scanId, photo);
    first.db.close();

    // Relaunched within 10 minutes: the draft may still be on screen, it's left alone.
    const early = await launch(file, server, () => NOW + 60_000);
    await early.engine.recover();
    await early.engine.run();
    expect((await early.queue.get(draft.scanId))?.status).toBe('draft');
    early.db.close();

    const late = await launch(file, server, () => NOW + DRAFT_RECOVERY_MS + 1);
    await late.engine.recover();
    const report = await late.engine.run();
    expect(report).toMatchObject({ created: 1, photosUploaded: 1 });
    expect(server.photos).toEqual([draft.scanId]);
    expect(await late.queue.get(draft.scanId)).toMatchObject({ status: 'synced', photoStatus: 'uploaded', photoPath: null });
    expect(fs.existsSync(photo)).toBe(false); // deleted only after the upload succeeded
    late.db.close();
  });

  it('the local photo is kept through failed uploads and a restart, and deleted only after the upload succeeds', async () => {
    const file = dbFile();
    const server = new FakeServer();
    const photo = photoFile();
    const first = await launch(file, server);
    const item = makeItem({ photoPath: photo });
    await first.queue.add(item);
    server.photoFailures = [new ApiError(0, 'NETWORK_ERROR', 'offline')];
    const report = await first.engine.run();
    expect(report).toMatchObject({ created: 1, photosUploaded: 0, stopped: 'offline' });
    expect(fs.existsSync(photo)).toBe(true);
    first.db.close();

    const second = await launch(file, server, () => NOW + 60_000);
    await second.engine.recover();
    expect(await second.queue.get(item.scanId)).toMatchObject({ status: 'synced', photoStatus: 'pending', photoPath: photo });
    server.photoFailures = [new ApiError(503, 'SERVICE_UNAVAILABLE', 'down')];
    await second.engine.run();
    expect(fs.existsSync(photo)).toBe(true);

    await second.engine.syncNow();
    expect(await second.queue.get(item.scanId)).toMatchObject({ photoStatus: 'uploaded', photoPath: null });
    expect(fs.existsSync(photo)).toBe(false);
    second.db.close();
  });

  it('killed during a photo upload ("uploading"): the relaunch uploads it again; 409 PHOTO_ALREADY_ATTACHED counts as done', async () => {
    const file = dbFile();
    const server = new FakeServer();
    const photo = photoFile();
    const first = await launch(file, server);
    const item = makeItem({ status: 'synced', photoStatus: 'uploading', photoPath: photo });
    await first.queue.add(item);
    first.db.close();

    const second = await launch(file, server);
    await second.engine.recover();
    server.photoFailures = [new ApiError(409, 'PHOTO_ALREADY_ATTACHED', 'already attached')];
    await second.engine.run();
    expect(await second.queue.get(item.scanId)).toMatchObject({ photoStatus: 'uploaded', photoPath: null });
    expect(fs.existsSync(photo)).toBe(false);
    second.db.close();
  });

  it('after any run, no item is left in a transient state (syncing / uploading)', async () => {
    const { db, queue, engine, server } = await launch(dbFile());
    const items = [makeItem(), makeItem({ photoPath: photoFile() }), makeItem(), makeItem({ status: 'draft' })];
    for (const item of items) await queue.add(item);
    server.rejectCodes.set(items[2]?.scanId ?? '', 'QR_TOKEN_INVALID');
    server.photoFailures = [new ApiError(500, 'INTERNAL_ERROR', 'boom')];

    await engine.run();
    const stuck = db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM scan_queue WHERE status = 'syncing' OR photo_status = 'uploading'`);
    expect(stuck[0]?.n).toBe(0);
    db.close();
  });
});
