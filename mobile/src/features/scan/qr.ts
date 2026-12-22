import { QR_PAYLOAD_PREFIX } from '@cpm/shared';

export type QrParseResult = { ok: true; token: string } | { ok: false; reason: 'foreign' | 'malformed' };

/** Tokens are URL-safe base64 (DATABASE §3.2): letters, digits, "-" and "_", 20–128 characters. */
const TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

/**
 * Validates a scanned payload before it is used (rules/validation.md): `cpm:v1:<token>`.
 * Anything else (a URL, another app's code) is refused without touching the queue.
 */
export function parseQrPayload(data: string): QrParseResult {
  const value = data.trim();
  if (!value.startsWith(QR_PAYLOAD_PREFIX)) return { ok: false, reason: 'foreign' };
  const token = value.slice(QR_PAYLOAD_PREFIX.length);
  return TOKEN.test(token) ? { ok: true, token } : { ok: false, reason: 'malformed' };
}

/** The same QR is ignored for 5 s after a scan (Q-15, MOBILE §2.5). */
export class ScanDebouncer {
  private last: { data: string; at: number } | null = null;

  constructor(
    private readonly windowMs = 5_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** True when this payload should be handled now. */
  accept(data: string): boolean {
    const at = this.now();
    if (this.last && this.last.data === data && at - this.last.at < this.windowMs) return false;
    this.last = { data, at };
    return true;
  }
}
