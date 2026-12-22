import { RETRYABLE_STATUS, isErrorCode, type ErrorCode } from '@cpm/shared';

/** Codes the client adds for failures that never reached the API. */
export type ClientErrorCode = 'NETWORK_ERROR' | 'TIMEOUT' | 'INVALID_RESPONSE';

export interface ApiErrorDetail {
  path: string;
  message: string;
}

/**
 * A failed API call, mirroring the API's error body `{ statusCode, error, message, code, details }`.
 * `status` is 0 when no HTTP response arrived (offline, timeout). Clients branch on `code`.
 */
export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: ErrorCode | ClientErrorCode,
    message: string,
    readonly details: ApiErrorDetail[] = [],
  ) {
    super(message);
  }

  /** Worth retrying later (OFFLINE §4.1): no response, timeouts, rate limits and server errors. */
  get retryable(): boolean {
    return this.status === 0 || RETRYABLE_STATUS.has(this.status);
  }

  /** Builds an ApiError from an error response body, tolerating bodies that don't match. */
  static fromResponse(status: number, body: unknown): ApiError {
    const record = (typeof body === 'object' && body !== null ? body : {}) as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
    };
    const code = typeof record.code === 'string' && isErrorCode(record.code) ? record.code : fallbackCode(status);
    const message = typeof record.message === 'string' ? record.message : `Request failed (${status})`;
    const details = Array.isArray(record.details)
      ? record.details.filter(
          (detail): detail is ApiErrorDetail =>
            typeof detail === 'object' && detail !== null && typeof (detail as ApiErrorDetail).path === 'string',
        )
      : [];
    return new ApiError(status, code, message, details);
  }
}

function fallbackCode(status: number): ErrorCode {
  if (status === 401) return 'AUTH_REQUIRED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 503) return 'SERVICE_UNAVAILABLE';
  if (status >= 500) return 'INTERNAL_ERROR';
  return 'VALIDATION_FAILED';
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
