import type { KeyValueStore } from '@/features/sync/types';

/** A device clock more than 2 minutes off is suspicious (D-17). */
export const CLOCK_WARNING_MS = 2 * 60_000;
const STORAGE_KEY = 'clock.offset_ms';

/**
 * Device clock minus server clock, as last seen on an API response (`Date` header). Kept on the
 * device, so a scan made offline still carries the last known offset. Only used to flag a wrong
 * clock; the scan time itself is never corrected (OFFLINE §8).
 */
export class ClockOffset {
  private offsetMs: number | null = null;

  constructor(private readonly store: KeyValueStore) {}

  async load(): Promise<void> {
    const saved = await this.store.get(STORAGE_KEY);
    const value = saved === null ? NaN : Number(saved);
    this.offsetMs = Number.isFinite(value) ? value : null;
  }

  /** The `Date` header has 1-second precision, which is plenty for a 2-minute threshold. */
  observe(serverTimeMs: number, receivedAtMs: number): void {
    const next = Math.round(receivedAtMs - serverTimeMs);
    const changed = this.offsetMs === null || Math.abs(next - this.offsetMs) >= 1000;
    this.offsetMs = next;
    if (changed) void this.store.set(STORAGE_KEY, String(next));
  }

  get(): number | null {
    return this.offsetMs;
  }

  isSuspicious(): boolean {
    return this.offsetMs !== null && Math.abs(this.offsetMs) > CLOCK_WARNING_MS;
  }
}
