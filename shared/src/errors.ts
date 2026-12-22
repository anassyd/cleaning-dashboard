/**
 * Stable error codes for the whole system (API_SPECIFICATION §1.1, D-22).
 * Clients branch on `code`, never on `message`.
 */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'AUTH_REQUIRED',
  'AUTH_TOKEN_INVALID',
  'INVALID_CREDENTIALS',
  'EMAIL_UNAVAILABLE',
  'USER_EMAIL_TAKEN',
  'FORBIDDEN',
  'ROOM_NOT_ASSIGNED',
  'NOT_FOUND',
  'SCAN_ID_CONFLICT',
  'ROOM_NAME_TAKEN',
  'ROOM_INACTIVE',
  'PHOTO_ALREADY_ATTACHED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'QR_TOKEN_INVALID',
  'SCANNED_AT_OUT_OF_RANGE',
  'ASSIGNEE_NOT_STAFF',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  'STAFF_ADMIN_UNAVAILABLE',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** HTTP status for each code. */
export const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = {
  VALIDATION_FAILED: 400,
  AUTH_REQUIRED: 401,
  AUTH_TOKEN_INVALID: 401,
  INVALID_CREDENTIALS: 401,
  EMAIL_UNAVAILABLE: 409,
  USER_EMAIL_TAKEN: 409,
  FORBIDDEN: 403,
  ROOM_NOT_ASSIGNED: 403,
  NOT_FOUND: 404,
  SCAN_ID_CONFLICT: 409,
  ROOM_NAME_TAKEN: 409,
  ROOM_INACTIVE: 409,
  PHOTO_ALREADY_ATTACHED: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  QR_TOKEN_INVALID: 422,
  SCANNED_AT_OUT_OF_RANGE: 422,
  ASSIGNEE_NOT_STAFF: 400,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
  STAFF_ADMIN_UNAVAILABLE: 503,
};

/** Default human-readable message per code. Never includes internal details. */
export const ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = {
  VALIDATION_FAILED: 'The request is not valid.',
  AUTH_REQUIRED: 'Authentication is required.',
  AUTH_TOKEN_INVALID: 'The session is invalid or has expired.',
  INVALID_CREDENTIALS: 'Invalid email or password.',
  EMAIL_UNAVAILABLE: 'This email cannot be used to register.',
  USER_EMAIL_TAKEN: 'A user with this email already exists.',
  FORBIDDEN: 'You do not have permission to do this.',
  ROOM_NOT_ASSIGNED: 'You are not assigned to this room.',
  NOT_FOUND: 'The resource was not found.',
  SCAN_ID_CONFLICT: 'This scan id is already used for a different scan.',
  ROOM_NAME_TAKEN: 'A room with this name already exists on this floor.',
  ROOM_INACTIVE: 'The room is inactive.',
  PHOTO_ALREADY_ATTACHED: 'A photo is already attached to this scan.',
  PAYLOAD_TOO_LARGE: 'The upload is too large.',
  UNSUPPORTED_MEDIA_TYPE: 'The file type is not supported.',
  QR_TOKEN_INVALID: 'Invalid QR code.',
  SCANNED_AT_OUT_OF_RANGE: 'The scan time is outside the accepted range.',
  ASSIGNEE_NOT_STAFF: 'Schedules can only be assigned to cleaning staff.',
  RATE_LIMITED: 'Too many requests. Please try again later.',
  INTERNAL_ERROR: 'Something went wrong on our side.',
  SERVICE_UNAVAILABLE: 'The service is temporarily unavailable. Please try again shortly.',
  STAFF_ADMIN_UNAVAILABLE: 'Staff management is not configured on this server.',
};

/** True if a string is one of the known codes. */
export function isErrorCode(value: string): value is ErrorCode {
  return (ERROR_CODES as readonly string[]).includes(value);
}

/** Sync failures the client may retry (OFFLINE_SYNC_DESIGN §4.1). Everything else is permanent. */
export const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
