import type { MyRoomsResponse, Scan } from '@cpm/shared';
import { adminGet, createApp, jpegFile, notAnImageFile, scanRoom, type App } from './harness';

/**
 * The mobile app's own code (SessionManager, ApiClient, SyncEngine, capture) against the REAL API
 * and the local Supabase stack. Only the network is controlled, to simulate offline and lost answers.
 * Each staff account signs in at most a few times (the API allows 5 logins a minute per email).
 */
async function seededRoom(app: App): Promise<{ rooms: MyRoomsResponse; roomId: string; token: string }> {
  const rooms = await app.endpoints.myRooms();
  // A seeded room (its token has been valid for days). Not Room 105: the seed rotated its QR.
  const match = rooms.items.find((item) => /^Room [12]0[1-6]$/.test(item.room.name) && item.room.name !== 'Room 105');
  if (!match) throw new Error('No seeded room for this staff member. Run npm run db:reset -w backend.');
  const room = await adminGet<{ qrToken: string }>(`/rooms/${match.room.id}`);
  return { rooms, roomId: match.room.id, token: room.qrToken };
}

async function serverScans(app: App): Promise<Scan[]> {
  return (await app.endpoints.myScans(1, 100)).items;
}

describe('offline queue → automatic sync (staff 1)', () => {
  let app: App;
  let rooms: MyRoomsResponse;
  let token: string;

  beforeAll(async () => {
    app = createApp();
    await app.session.login('staff@cleaningplan.test', 'Staff-Demo-2026');
    ({ rooms, token } = await seededRoom(app));
  });

  it('a scan made offline is kept, then sent exactly once when the network is back', async () => {
    app.network.offline = true;
    const scanId = await scanRoom(app, token, rooms);
    const offline = await app.engine.run();
    expect(offline.stopped).toBe('offline');
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'pending', attempts: 1, lastErrorCode: 'NETWORK_ERROR' });

    app.network.offline = false;
    await app.engine.syncNow();
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'synced', serverResult: 'created' });

    await app.engine.syncNow();
    expect((await serverScans(app)).filter((scan) => scan.id === scanId)).toHaveLength(1);
  });

  it('an answer lost after the server stored the scan: the retry, with the same scanId, is a duplicate (no double cleaning)', async () => {
    const scanId = await scanRoom(app, token, rooms);
    app.network.loseNextResponse = true;
    await app.engine.run();
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'pending' });

    await app.engine.syncNow();
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'synced', serverResult: 'duplicate' });
    expect((await serverScans(app)).filter((scan) => scan.id === scanId)).toHaveLength(1);
  });

  it('an app killed in the middle of a sync recovers and still syncs once', async () => {
    const scanId = await scanRoom(app, token, rooms);
    await app.queue.update(scanId, { status: 'syncing' }); // the state left behind by a crash
    await app.engine.recover();
    await app.engine.run();
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'synced', serverResult: 'created' });
  });

  it('sends the checklist with the version it was made with, and the device clock offset', async () => {
    const scanId = await scanRoom(app, token, rooms, { checklist: true });
    await app.engine.run();
    const scan = (await serverScans(app)).find((entry) => entry.id === scanId);
    expect(scan?.checklistVersion).toBe(rooms.checklistVersion);
    expect(scan?.checklist).toHaveLength(rooms.checklistTemplate.length);
    expect(app.clock.get()).not.toBeNull();
  });

  it('uploads the photo after the scan, and retries it after a dropped connection', async () => {
    const photo = jpegFile();
    const scanId = await scanRoom(app, token, rooms, { photoPath: photo });
    app.network.failOnce.add(`/scans/${scanId}/photo`);

    await app.engine.run();
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'synced', photoStatus: 'pending', photoAttempts: 1 });

    await app.engine.syncNow();
    expect(await app.queue.get(scanId)).toMatchObject({ photoStatus: 'uploaded', photoPath: null });
    expect(app.removedPhotos).toContain(photo);
    const scan = (await serverScans(app)).find((entry) => entry.id === scanId);
    expect(scan?.photoUrl).toMatch(/\/storage\/v1\/object\/sign\/scan-photos\//);
  });

  it('a photo the server refuses is marked failed, and the cleaning still counts', async () => {
    const scanId = await scanRoom(app, token, rooms, { photoPath: notAnImageFile() });
    await app.engine.run();
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'synced', photoStatus: 'failed', lastErrorCode: 'UNSUPPORTED_MEDIA_TYPE' });
    expect((await serverScans(app)).some((scan) => scan.id === scanId)).toBe(true);
  });
});

describe('data conflicts (staff 2)', () => {
  it('a reused scanId, an unknown QR and an unassigned room are rejected per item; the valid scan still syncs', async () => {
    const staff1 = createApp();
    await staff1.session.login('staff@cleaningplan.test', 'Staff-Demo-2026');
    const { rooms: rooms1, token: token1 } = await seededRoom(staff1);
    const taken = await scanRoom(staff1, token1, rooms1);
    await staff1.engine.run();

    const staff2 = createApp();
    await staff2.session.login('staff2@cleaningplan.test', 'Staff-Demo-2026');
    const { rooms: rooms2, token: token2 } = await seededRoom(staff2);

    const valid = await scanRoom(staff2, token2, rooms2);
    const unknownQr = await scanRoom(staff2, 'Z'.repeat(43), rooms2);
    // staff 2 scanning staff 1's room: in the seed each room's schedule belongs to one staff member
    expect(rooms2.items.some((item) => rooms1.items.some((other) => other.room.id === item.room.id && other.qrTokenHash === item.qrTokenHash && item.room.id === rooms1.items[0]?.room.id))).toBe(false);
    const notAssigned = await scanRoom(staff2, token1, rooms2);
    // the same scanId as staff 1's synced scan
    const conflict = await scanRoom(staff2, token2, rooms2);
    const conflicting = await staff2.queue.get(conflict);
    if (conflicting) {
      await staff2.queue.remove(conflict);
      await staff2.queue.add({ ...conflicting, scanId: taken });
    }

    const report = await staff2.engine.run();
    expect(report.created).toBe(1);
    expect(await staff2.queue.get(valid)).toMatchObject({ status: 'synced' });
    expect(await staff2.queue.get(unknownQr)).toMatchObject({ status: 'rejected', lastErrorCode: 'QR_TOKEN_INVALID' });
    expect(await staff2.queue.get(notAssigned)).toMatchObject({ status: 'rejected', lastErrorCode: 'ROOM_NOT_ASSIGNED' });
    expect(await staff2.queue.get(taken)).toMatchObject({ status: 'rejected', lastErrorCode: 'SCAN_ID_CONFLICT' });

    // Rejected items are not retried in a loop.
    const again = await staff2.engine.syncNow();
    expect(again.sent).toBe(0);
  });
});

describe('session expiry', () => {
  it('an expired access token is renewed silently and the queue syncs (staff 3)', async () => {
    const app = createApp();
    await app.session.login('staff3@cleaningplan.test', 'Staff-Demo-2026');
    const { rooms, token } = await seededRoom(app);
    const scanId = await scanRoom(app, token, rooms);

    // The access token stops working (as after its 1-hour lifetime), the refresh token still works.
    const stored = await app.storage.load();
    if (!stored) throw new Error('no session');
    await app.storage.save({ ...stored, accessToken: 'expired.or.invalid.token' });
    await app.session.restore();

    await app.engine.run();
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'synced' });
    expect(app.session.current.status).toBe('signedIn');
    expect((await app.storage.load())?.accessToken).not.toBe('expired.or.invalid.token');
  });

  it('when the session can\'t be renewed: auto-logout, the queue is KEPT, and it syncs after the next login (staff 4)', async () => {
    const app = createApp();
    await app.session.login('staff4@cleaningplan.test', 'Staff-Demo-2026');
    const { rooms, token } = await seededRoom(app);

    app.network.offline = true;
    const scanId = await scanRoom(app, token, rooms);
    await app.engine.run();

    // The session is revoked on the server, and the access token is no longer valid.
    app.network.offline = false;
    const stored = await app.storage.load();
    if (!stored) throw new Error('no session');
    await app.endpoints.logout();
    await app.storage.save({ ...stored, accessToken: 'expired.or.invalid.token' });
    await app.session.restore();

    const report = await app.engine.syncNow();
    expect(report.stopped).toBe('session');
    expect(app.session.current).toMatchObject({ status: 'signedOut', notice: 'expired' });
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'pending' });

    await app.session.login('staff4@cleaningplan.test', 'Staff-Demo-2026');
    await app.engine.syncNow();
    expect(await app.queue.get(scanId)).toMatchObject({ status: 'synced', serverResult: 'created' });
  });
});
