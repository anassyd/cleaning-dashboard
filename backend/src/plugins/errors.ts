import { STATUS_CODES } from 'node:http';
import { ERROR_MESSAGES, type ErrorCode } from '@cpm/shared';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from 'fastify-type-provider-zod';
import { AppError, type ErrorDetail } from '../lib/app-error.js';

/** Default code for framework errors that only carry an HTTP status. */
const CODE_BY_STATUS: Readonly<Record<number, ErrorCode>> = {
  400: 'VALIDATION_FAILED',
  401: 'AUTH_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  406: 'UNSUPPORTED_MEDIA_TYPE',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'RATE_LIMITED',
};

interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  code: ErrorCode;
  details?: ErrorDetail[];
}

function body(statusCode: number, code: ErrorCode, message: string, details?: ErrorDetail[]): ErrorBody {
  return {
    statusCode,
    error: STATUS_CODES[statusCode] ?? 'Error',
    message,
    code,
    ...(details && details.length > 0 ? { details } : {}),
  };
}

function toDetailPath(instancePath: string, context: string | undefined): string {
  const path = instancePath.replace(/^\//, '').replace(/\//g, '.');
  // Body fields keep their own name. Query and params are prefixed so the client knows where to look.
  if (context && context !== 'body') return path ? `${context}.${path}` : context;
  return path;
}

/**
 * One error handler for the whole API (rules/error-handling.md):
 * `{ statusCode, error, message, code?, details? }`. Never leaks SQL, stack traces or paths.
 */
export const errorsPlugin = fp((app: FastifyInstance) => {
  app.setErrorHandler((error: FastifyError | AppError | Error, request: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof AppError) {
      if (error.statusCode >= 500) request.log.error({ err: error }, 'application error');
      return reply.status(error.statusCode).send(body(error.statusCode, error.code, error.message, error.details));
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.flatMap((issue) => {
        // Unknown keys (.strict()) are reported on the object, so name each key instead.
        const keys = (issue.params as { keys?: unknown }).keys;
        if (issue.keyword === 'unrecognized_keys' && Array.isArray(keys)) {
          const base = issue.instancePath === '/' ? '' : issue.instancePath;
          return keys.map((key) => ({
            path: toDetailPath(`${base}/${String(key)}`, error.validationContext),
            message: 'Unknown field',
          }));
        }
        return [{ path: toDetailPath(issue.instancePath, error.validationContext), message: issue.message ?? 'Invalid value' }];
      });
      return reply.status(400).send(body(400, 'VALIDATION_FAILED', ERROR_MESSAGES.VALIDATION_FAILED, details));
    }

    if (isResponseSerializationError(error)) {
      // Our response didn't match its own contract. That's our bug, not the client's.
      request.log.error({ err: error, issues: error.cause.issues }, 'response does not match its schema');
      return reply.status(500).send(body(500, 'INTERNAL_ERROR', ERROR_MESSAGES.INTERNAL_ERROR));
    }

    const status = 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (status >= 400 && status < 500) {
      const code = CODE_BY_STATUS[status] ?? 'VALIDATION_FAILED';
      const statusOut = code === 'UNSUPPORTED_MEDIA_TYPE' ? 415 : status;
      request.log.info({ errCode: (error as FastifyError).code, status }, 'client error');
      return reply.status(statusOut).send(body(statusOut, code, ERROR_MESSAGES[code]));
    }

    request.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send(body(500, 'INTERNAL_ERROR', ERROR_MESSAGES.INTERNAL_ERROR));
  });

  app.setNotFoundHandler((_request, reply) => reply.status(404).send(body(404, 'NOT_FOUND', ERROR_MESSAGES.NOT_FOUND)));
});
