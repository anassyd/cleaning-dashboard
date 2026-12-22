/* eslint-disable no-console -- the one sanctioned wrapper (rules/logging.md): silent in production builds. */
const isEnabled = import.meta.env.DEV && import.meta.env.MODE !== 'test';

/** Dev-only logger. Never pass tokens, QR tokens or full API responses. */
export const logger = {
  warn(message: string, context?: Record<string, unknown>): void {
    if (isEnabled) console.warn(message, context ?? '');
  },
  error(message: string, context?: Record<string, unknown>): void {
    if (isEnabled) console.error(message, context ?? '');
  },
};
