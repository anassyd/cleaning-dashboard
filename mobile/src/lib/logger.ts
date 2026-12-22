/**
 * The only logger of the app (rules/logging.md). Silent in production builds. Never pass tokens,
 * QR tokens, SecureStore values or full API responses to it.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

function write(level: Level, message: string, context?: Record<string, unknown>): void {
  if (!__DEV__) return;
  // eslint-disable-next-line no-console -- the one sanctioned console use, dev builds only
  console[level === 'debug' ? 'log' : level](`[cpm] ${message}`, context ?? '');
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => {
    write('debug', message, context);
  },
  info: (message: string, context?: Record<string, unknown>) => {
    write('info', message, context);
  },
  warn: (message: string, context?: Record<string, unknown>) => {
    write('warn', message, context);
  },
  error: (message: string, context?: Record<string, unknown>) => {
    write('error', message, context);
  },
};
