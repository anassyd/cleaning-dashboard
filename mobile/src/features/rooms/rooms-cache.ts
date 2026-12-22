import { myRoomsResponseSchema, type MyRoomsResponse } from '@cpm/shared';
import type { KeyValueStore } from '@/features/sync/types';

/**
 * The last rooms list seen online, per user (D-14). It lets the Rooms screen show the list while
 * offline, and lets the scanner recognise a room offline from its token hash (OFFLINE §3).
 * It holds token HASHES only, never tokens.
 */
export class RoomsCache {
  private readonly memory = new Map<string, MyRoomsResponse>();

  constructor(private readonly store: KeyValueStore) {}

  private key(userId: string): string {
    return `rooms.${userId}`;
  }

  async load(userId: string): Promise<MyRoomsResponse | null> {
    const raw = await this.store.get(this.key(userId));
    if (!raw) return null;
    try {
      const parsed = myRoomsResponseSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return null;
      this.memory.set(userId, parsed.data);
      return parsed.data;
    } catch {
      return null;
    }
  }

  get(userId: string): MyRoomsResponse | null {
    return this.memory.get(userId) ?? null;
  }

  async save(userId: string, rooms: MyRoomsResponse): Promise<void> {
    this.memory.set(userId, rooms);
    await this.store.set(this.key(userId), JSON.stringify(rooms));
  }
}
