import type { Scan } from '@cpm/shared';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Card, CardHeader } from '../../components/ui/Card';
import { cn } from '../../components/ui/cn';
import { ChevronRightIcon, ImageIcon } from '../../components/ui/icons';
import { Skeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { formatTime } from '../../lib/dates';
import { useLiveScans, type LiveStatus } from './use-live-scans';
import { useT, type MessageKey } from '../../lib/i18n';

const STATUS_STYLES: Record<LiveStatus, { label: MessageKey; dot: string; text: string }> = {
  live: { label: 'live.live', dot: 'bg-success animate-pulse', text: 'text-success-ink' },
  connecting: { label: 'live.connecting', dot: 'bg-warning', text: 'text-warning-ink' },
  disconnected: { label: 'live.disconnected', dot: 'bg-danger', text: 'text-danger-ink' },
};

function LiveIndicator({ status }: { status: LiveStatus }) {
  const { t } = useT();
  const style = STATUS_STYLES[status];
  return (
    <span role="status" aria-live="polite" className={cn('inline-flex items-center gap-1.5 text-xs font-semibold', style.text)}>
      <span aria-hidden="true" className={cn('size-2 rounded-full', style.dot)} />
      {t(style.label)}
    </span>
  );
}

function FeedRow({ scan }: { scan: Scan }) {
  const { t } = useT();
  // Rows are keyed by scan id, so the slide-in animation runs only when a row first mounts.
  return (
    <li className="animate-feed-in flex items-center gap-4 px-5 py-3">
      <span className="w-12 shrink-0 font-mono text-xs text-ink-muted">{formatTime(scan.scannedAt)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">
          {scan.room.name} <span className="font-normal text-ink-muted">· {t('common.floorN', { floor: scan.room.floor })}</span>
        </p>
        <p className="truncate text-xs text-ink-muted">{scan.user.name}</p>
      </div>
      {scan.photoUrl ? <ImageIcon className="text-ink-muted" aria-label={t('live.hasPhoto')} role="img" /> : null}
      {scan.withinWindow ? (
        <Badge tone="success">
          {t('scan.inWindow')}
        </Badge>
      ) : (
        <Badge tone="warning">{t('scan.outsideWindow')}</Badge>
      )}
    </li>
  );
}

/** Dashboard card: the last scans, updated in real time (bonus, D-48). */
export function LiveScanFeed() {
  const { t } = useT();
  const { status, feed } = useLiveScans();
  return (
    <Card>
      <CardHeader
        title={t('live.title')}
        description={
          status === 'disconnected'
            ? t('live.descPaused')
            : t('live.desc')
        }
        actions={
          <div className="flex items-center gap-4">
            <LiveIndicator status={status} />
            <Link to="/proof-trail?tab=scans&preset=today" className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted hover:text-ink">
              {t('live.proofTrail')} <ChevronRightIcon width={14} height={14} />
            </Link>
          </div>
        }
      />
      {feed.isPending ? (
        <div role="status" aria-label={t('common.loading')} className="space-y-3 px-6 pb-6">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-10 w-full" />
          ))}
        </div>
      ) : feed.isError ? (
        <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
      ) : feed.data.items.length === 0 ? (
        <EmptyState title={t('live.empty')} description={t('live.emptyDesc')} />
      ) : (
        <ul aria-label={t('live.list')} className="max-h-[28rem] divide-y divide-line overflow-y-auto">
          {feed.data.items.map((scan) => (
            <FeedRow key={scan.id} scan={scan} />
          ))}
        </ul>
      )}
    </Card>
  );
}
