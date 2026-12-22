import { unwrap } from './db-errors.js';
import type { Db } from './supabase.js';

const DEFAULT_TIMEZONE = 'Africa/Cairo';

/**
 * The facility time zone, owned by the database (app_settings.app_timezone, D-13).
 * Readable by admins through RLS. Staff get it inside get_my_rooms.
 */
export async function facilityTimezone(client: Db): Promise<string> {
  const row = unwrap(await client.from('app_settings').select('value').eq('key', 'app_timezone').maybeSingle());
  return typeof row?.value === 'string' ? row.value : DEFAULT_TIMEZONE;
}

/** Escapes the LIKE wildcards in user input, so a search is always literal. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** `[from, to]` row range for a page (PostgREST `range`). */
export function pageRange(page: number, pageSize: number): [number, number] {
  const from = (page - 1) * pageSize;
  return [from, from + pageSize - 1];
}
