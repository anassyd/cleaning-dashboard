import type { ReactNode } from 'react';
import { ApiError } from '../../lib/api/errors';
import { errorMessage } from '../../lib/api/errors';
import { Button } from './Button';
import { AlertIcon, InboxIcon, RefreshIcon } from './icons';
import { useT } from '../../lib/i18n';

export function EmptyState({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 px-6 py-10">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-ink-muted [&_svg]:size-4">{icon ?? <InboxIcon />}</span>
        <div>
          <p className="text-sm font-medium text-ink">{title}</p>
          {description ? <p className="mt-1 max-w-md text-sm text-ink-muted">{description}</p> : null}
        </div>
      </div>
      {action ? <div className="ps-7">{action}</div> : null}
    </div>
  );
}

/** Query failure with a retry and the request id for support (rules/error-handling.md). */
export function ErrorState({ error, onRetry, title }: { error: unknown; onRetry: () => void; title?: string }) {
  const { t } = useT();
  const requestId = error instanceof ApiError ? error.requestId : null;
  return (
    <div role="alert" className="flex flex-col items-start gap-3 px-6 py-8">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-danger-ink [&_svg]:size-4">
          <AlertIcon />
        </span>
        <div>
          <p className="text-sm font-medium text-ink">{title ?? t('common.loadError')}</p>
          <p className="mt-1 max-w-md text-sm text-ink-muted">{errorMessage(error)}</p>
          {requestId ? <p className="mt-1 font-mono text-xs text-ink-muted">{t('common.ref', { id: requestId })}</p> : null}
        </div>
      </div>
      <div className="ps-7">
        <Button variant="outline" size="sm" icon={<RefreshIcon />} onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </div>
    </div>
  );
}
