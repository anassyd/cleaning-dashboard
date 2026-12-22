import { errorResponseSchema, type ErrorCode } from '@cpm/shared';
import { translate, translatedErrorCode } from '../i18n';

/** A typed API failure. UI branches on `code`, never on `message` (rules/error-handling.md). */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode | undefined;
  readonly details: readonly { path: string; message: string }[];
  readonly requestId: string | null;

  constructor(input: {
    statusCode: number;
    message: string;
    code?: ErrorCode | undefined;
    details?: readonly { path: string; message: string }[] | undefined;
    requestId?: string | null | undefined;
  }) {
    super(input.message);
    this.name = 'ApiError';
    this.statusCode = input.statusCode;
    this.code = input.code;
    this.details = input.details ?? [];
    this.requestId = input.requestId ?? null;
  }
}

/** Builds an ApiError from a failed response, whatever its body looks like. */
export async function apiErrorFrom(response: Response): Promise<ApiError> {
  const requestId = response.headers.get('x-request-id');
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON (proxy page, empty body): fall back to the status line below.
  }
  const parsed = errorResponseSchema.safeParse(body);
  if (parsed.success) {
    return new ApiError({ ...parsed.data, requestId });
  }
  return new ApiError({
    statusCode: response.status,
    message: response.statusText || `Request failed with status ${response.status}`,
    requestId,
  });
}

/** The error message to show a user. Network failures get a friendly sentence. */
export function errorMessage(error: unknown, fallback?: string): string {
  if (error instanceof ApiError) return translatedErrorCode(error.code) ?? error.message;
  if (error instanceof TypeError) return translate('common.networkError');
  return fallback ?? translate('common.genericError');
}

/**
 * Field errors from a 400 response, keyed by the last path segment (`body.name` → `name`),
 * so forms can show the server's validation next to the field.
 */
export function fieldErrorsOf(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_FAILED') return {};
  const fields: Record<string, string> = {};
  for (const detail of error.details) {
    const key = detail.path.split(/[./]/).filter(Boolean).pop();
    if (key && !(key in fields)) fields[key] = detail.message;
  }
  return fields;
}
