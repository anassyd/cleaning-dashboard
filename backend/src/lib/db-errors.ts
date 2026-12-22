import type { ErrorCode } from '@cpm/shared';
import { AppError } from './app-error.js';

/**
 * The single mapping table from database errors to API errors (rules/error-handling.md).
 * SQL functions raise SQLSTATE P0001 with the code as the message.
 */
const DOMAIN_CODES: Readonly<Record<string, ErrorCode>> = {
  QR_TOKEN_INVALID: 'QR_TOKEN_INVALID',
  ROOM_NOT_ASSIGNED: 'ROOM_NOT_ASSIGNED',
  SCAN_ID_CONFLICT: 'SCAN_ID_CONFLICT',
  SCANNED_AT_OUT_OF_RANGE: 'SCANNED_AT_OUT_OF_RANGE',
  FORBIDDEN: 'FORBIDDEN',
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  ASSIGNEE_NOT_STAFF: 'ASSIGNEE_NOT_STAFF',
  PHOTO_ALREADY_ATTACHED: 'PHOTO_ALREADY_ATTACHED',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  // Not-found codes from SQL become the generic NOT_FOUND, so the API never says which part was missing.
  SCAN_NOT_FOUND: 'NOT_FOUND',
  ROOM_NOT_FOUND: 'NOT_FOUND',
  STAFF_NOT_FOUND: 'NOT_FOUND',
};

export interface DbErrorLike {
  code?: string | null;
  message?: string | null;
}

export interface DbErrorContext {
  /** What a unique violation (23505) means for this call, for example ROOM_NAME_TAKEN. */
  uniqueViolation?: ErrorCode;
}

/** A database failure we did not expect. Logged in full, rendered as a generic 500. */
export class UnexpectedDbError extends Error {
  override readonly name = 'UnexpectedDbError';

  constructor(readonly dbCode: string | null, dbMessage: string | null) {
    super(`Unexpected database error${dbCode ? ` (${dbCode})` : ''}: ${dbMessage ?? 'no message'}`);
  }
}

/** Maps a SQL domain code (the P0001 message) to an API code, or undefined if unknown. */
export function domainCode(message: string | null | undefined): ErrorCode | undefined {
  return message ? DOMAIN_CODES[message] : undefined;
}

/** Converts a PostgREST / Postgres error into an AppError, or an UnexpectedDbError for a 500. */
export function toAppError(error: DbErrorLike, context: DbErrorContext = {}, httpStatus?: number): AppError | UnexpectedDbError {
  const code = error.code ?? null;
  const message = error.message ?? null;

  // PostgREST got no HTTP response at all (time limit, network down, connection refused): 503 (D-38).
  if (httpStatus === 0) return AppError.of('SERVICE_UNAVAILABLE');

  if (code === 'P0001') {
    const mapped = domainCode(message);
    if (mapped) return AppError.of(mapped);
  }
  if (code === '23505' && context.uniqueViolation) return AppError.of(context.uniqueViolation);
  // Check violations, bad text representations and invalid date/time values are input problems.
  if (code === '23514' || code === '22P02' || code === '22007' || code === '22008' || code === '22023') {
    return AppError.of('VALIDATION_FAILED');
  }
  // Insufficient privilege or an RLS refusal: the caller may not do this.
  if (code === '42501') return AppError.of('FORBIDDEN');
  // PostgREST: `.single()` found no row.
  if (code === 'PGRST116') return AppError.of('NOT_FOUND');
  // PostgREST is up but the database isn't reachable (PGRST000–PGRST003).
  if (code !== null && /^PGRST00[0-3]$/.test(code)) return AppError.of('SERVICE_UNAVAILABLE');

  return new UnexpectedDbError(code, message);
}

/** The data type of a response's success branch (PostgREST: success has `error: null`). */
export type SuccessData<R> = R extends { error: null; data: infer D } ? D : never;

/**
 * Throws if a Supabase response carries an error; otherwise returns the data.
 * The cast is safe: once `error` is null, the response is the success branch of the union.
 */
export function unwrap<R extends { data: unknown; error: DbErrorLike | null; status?: number }>(response: R, context?: DbErrorContext): SuccessData<R> {
  if (response.error) throw toAppError(response.error, context, response.status);
  return response.data as SuccessData<R>;
}
