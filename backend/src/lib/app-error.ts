import { ERROR_MESSAGES, ERROR_STATUS, type ErrorCode } from '@cpm/shared';

export interface ErrorDetail {
  path: string;
  message: string;
}

/**
 * An expected, client-facing error. The global error handler renders it as
 * `{ statusCode, error, message, code, details? }`. Anything that isn't an AppError becomes a 500.
 */
export class AppError extends Error {
  override readonly name = 'AppError';

  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message?: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message ?? ERROR_MESSAGES[code]);
  }

  /** The usual way to raise a known code with its standard status and message. */
  static of(code: ErrorCode, message?: string, details?: ErrorDetail[]): AppError {
    return new AppError(ERROR_STATUS[code], code, message, details);
  }
}
