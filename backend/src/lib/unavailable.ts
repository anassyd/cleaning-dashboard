/**
 * Recognises "Supabase didn't answer" across the three client libraries (D-38):
 *  - fetch itself: `TimeoutError` (our time limit), `AbortError`, or a network `TypeError`;
 *  - auth-js: `AuthRetryableFetchError` (no response, or a 5xx from Auth);
 *  - storage-js: `StorageUnknownError` (no usable response).
 * PostgREST calls are recognised by `status === 0` on the response (see db-errors).
 */
const UNAVAILABLE_NAMES = new Set(['TimeoutError', 'AbortError', 'AuthRetryableFetchError', 'StorageUnknownError']);

export function isUpstreamUnavailable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as { name?: unknown; message?: unknown; cause?: unknown; originalError?: unknown };
  if (typeof record.name === 'string' && UNAVAILABLE_NAMES.has(record.name)) return true;
  if (record.name === 'TypeError' && typeof record.message === 'string' && record.message.includes('fetch failed')) return true;
  return isUpstreamUnavailable(record.cause) || isUpstreamUnavailable(record.originalError);
}
