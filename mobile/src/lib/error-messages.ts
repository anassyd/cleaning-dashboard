import { isApiError } from './api/api-error';
import { t, useLanguageStore } from './i18n';

/** User-facing text for an error, in the active language. Never shows server internals (rules/error-handling.md). */
export function errorMessage(error: unknown): string {
  if (!isApiError(error)) return t('errors.generic');
  switch (error.code) {
    case 'NETWORK_ERROR':
      return t('errors.network');
    case 'TIMEOUT':
      return t('errors.timeout');
    case 'INVALID_CREDENTIALS':
      return t('errors.invalidCredentials');
    case 'RATE_LIMITED':
      return t('errors.rateLimited');
    case 'SERVICE_UNAVAILABLE':
      return t('errors.unavailable');
    case 'EMAIL_UNAVAILABLE':
      return t('errors.emailUnavailable');
    case 'AUTH_TOKEN_INVALID':
    case 'AUTH_REQUIRED':
      return t('errors.sessionEnded');
    default:
      if (error.status >= 500) return t('errors.server');
      // The server's own 4xx message is English only.
      return useLanguageStore.getState().language === 'en' ? error.message : t('errors.generic');
  }
}

/** Why the server refused a queued scan, and what to do about it (MOBILE §2.7). */
export function rejectionMessage(code: string | null): { title: string; message: string } {
  switch (code) {
    case 'QR_TOKEN_INVALID':
      return { title: t('reject.qrInvalid.title'), message: t('reject.qrInvalid.message') };
    case 'ROOM_NOT_ASSIGNED':
      return { title: t('reject.notAssigned.title'), message: t('reject.notAssigned.message') };
    case 'SCANNED_AT_OUT_OF_RANGE':
      return { title: t('reject.outOfRange.title'), message: t('reject.outOfRange.message') };
    case 'SCAN_ID_CONFLICT':
      return { title: t('reject.conflict.title'), message: t('reject.conflict.message') };
    case 'VALIDATION_FAILED':
      return { title: t('reject.validation.title'), message: t('reject.validation.message') };
    default:
      return { title: t('reject.default.title'), message: t('reject.default.message') };
  }
}
