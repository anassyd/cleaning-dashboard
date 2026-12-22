import type { FastifyBaseLogger } from 'fastify';
import { AppError } from './app-error.js';
import type { Db } from './supabase.js';
import { isUpstreamUnavailable } from './unavailable.js';

/**
 * The real Storage status. Storage answers errors with HTTP 400 and puts the actual code in
 * `statusCode` (a string, for example "409" for a duplicate), so that wins over `status`.
 */
export function storageStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const record = error as { status?: unknown; statusCode?: unknown };
  if (typeof record.statusCode === 'string' && /^\d+$/.test(record.statusCode)) return Number(record.statusCode);
  if (typeof record.statusCode === 'number') return record.statusCode;
  if (typeof record.status === 'number') return record.status;
  return undefined;
}

/**
 * Signs storage paths in one call with the CALLER's client, so the bucket's object policies decide
 * what may be signed. Returns path → signed URL. A path that can't be signed is logged and left out
 * (its URL becomes null). Paths and URLs are never logged together with tokens.
 */
export async function signPaths(
  client: Db,
  bucket: string,
  paths: string[],
  ttlSeconds: number,
  log: FastifyBaseLogger,
): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  const unique = [...new Set(paths)];
  if (unique.length === 0) return signed;

  const { data, error } = await client.storage.from(bucket).createSignedUrls(unique, ttlSeconds);
  if (error) {
    if (isUpstreamUnavailable(error)) throw AppError.of('SERVICE_UNAVAILABLE');
    throw new Error(`Could not sign ${bucket} URLs (storage status ${storageStatus(error) ?? 'unknown'})`);
  }
  for (const item of data) {
    if (item.path && item.signedUrl) signed.set(item.path, item.signedUrl);
    else log.warn({ bucket, path: item.path }, 'object could not be signed');
  }
  return signed;
}
