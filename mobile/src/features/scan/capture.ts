import type { ChecklistItem, MyRoomsResponse } from '@cpm/shared';
import type { QueueItem, QueueStore } from '@/features/sync/types';

export interface CaptureDeps {
  queue: QueueStore;
  userId: string;
  /** Last known device clock offset, or null if the device was never online (D-17). */
  clockOffsetMs: number | null;
  /** The last rooms list seen online (cached for offline use, D-14). */
  rooms: MyRoomsResponse | null;
  uuid: () => string;
  sha256Hex: (text: string) => Promise<string>;
  now: () => Date;
}

/**
 * The checklist a scan of this room uses (D-51): the room's own template from the rooms list, else
 * the global one (also for a list cached before D-51, whose items have no per-room template).
 */
export function roomChecklist(
  rooms: MyRoomsResponse | null,
  roomId: string | null,
): { version: number; template: MyRoomsResponse['checklistTemplate'] } | null {
  if (!rooms) return null;
  const entry = roomId ? rooms.items.find((candidate) => candidate.room.id === roomId) : undefined;
  if (entry?.checklistVersion !== undefined && entry.checklistTemplate) {
    return { version: entry.checklistVersion, template: entry.checklistTemplate };
  }
  return { version: rooms.checklistVersion, template: rooms.checklistTemplate };
}

export interface CapturedScan {
  item: QueueItem;
  /** The room, if the token matches a cached room (offline recognition, OFFLINE §3). */
  room: { id: string; name: string; floor: number } | null;
}

/**
 * Step 1 of a scan (MOBILE §2.5): the scan is written to the device queue BEFORE any network call,
 * as a draft. The scanId is generated once here and never changes, so every retry of this scan is
 * the same scan on the server (no duplicate cleanings).
 */
export async function captureScan(token: string, deps: CaptureDeps): Promise<CapturedScan> {
  const hash = await deps.sha256Hex(token);
  const match = deps.rooms?.items.find((entry) => entry.qrTokenHash === hash) ?? null;
  const now = deps.now();
  const item: QueueItem = {
    scanId: deps.uuid(),
    userId: deps.userId,
    qrToken: token,
    roomIdHint: match?.room.id ?? null,
    roomNameHint: match ? match.room.name : null,
    scannedAt: now.toISOString(),
    clientClockOffsetMs: deps.clockOffsetMs,
    checklist: null,
    checklistVersion: roomChecklist(deps.rooms, match?.room.id ?? null)?.version ?? null,
    photoPath: null,
    status: 'draft',
    photoStatus: 'none',
    attempts: 0,
    nextAttemptAt: 0,
    photoAttempts: 0,
    photoNextAttemptAt: 0,
    lastErrorCode: null,
    lastErrorMessage: null,
    serverSyncedAt: null,
    serverResult: null,
    serverWithinWindow: null,
    createdAt: now.getTime(),
  };
  await deps.queue.add(item);
  return { item, room: match?.room ?? null };
}

/**
 * Step 2 (MOBILE §2.6): the checklist and the photo are added, and the draft becomes pending, so
 * the sync engine may send it. "Skip" calls this with no extras: the scan still counts.
 */
export async function confirmScan(
  queue: QueueStore,
  scanId: string,
  extras: { checklist: ChecklistItem[] | null; photoPath: string | null },
): Promise<void> {
  const item = await queue.get(scanId);
  if (!item || item.status !== 'draft') return;
  await queue.update(scanId, {
    status: 'pending',
    nextAttemptAt: 0,
    checklist: extras.checklist && extras.checklist.length > 0 ? extras.checklist : null,
    // Without a checklist, the version carries no meaning: don't send it.
    checklistVersion: extras.checklist && extras.checklist.length > 0 ? item.checklistVersion : null,
    photoPath: extras.photoPath,
  });
}

/**
 * Records (or clears) the photo of a draft as soon as it is taken, so the queue row and the file are
 * never separated by a crash on the checklist step (D-39). Drafts only.
 */
export async function attachDraftPhoto(queue: QueueStore, scanId: string, photoPath: string | null): Promise<void> {
  const item = await queue.get(scanId);
  if (!item || item.status !== 'draft') return;
  await queue.update(scanId, { photoPath });
}

/** The checklist rows offered on the confirm step, from the template of the scan's version. */
export function checklistFromTemplate(template: readonly { key: string; label: string }[]): ChecklistItem[] {
  return template.map((entry) => ({ key: entry.key, label: entry.label, checked: false }));
}
