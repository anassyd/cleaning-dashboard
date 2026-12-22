import { toast } from 'sonner';
import { ApiError, errorMessage } from './api/errors';
import { translate } from './i18n';

/** The error toast every failed action shows (spec: toasts on all actions). */
export function toastError(error: unknown, title: string): void {
  const requestId = error instanceof ApiError ? error.requestId : null;
  toast.error(title, { description: requestId ? `${errorMessage(error)} (${translate('common.ref', { id: requestId })})` : errorMessage(error) });
}
