import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { formatDateTime } from '../../lib/dates';
import { CopyHash } from './CopyHash';
import { useT, type MessageKey } from '../../lib/i18n';
import type { FilterPatch, ProofFilters } from './use-proof-filters';

const PAGE_SIZE = 25;

const ACTION_LABELS: Record<string, MessageKey> = {
  scan_created: 'audit.action.scan_created',
  photo_attached: 'audit.action.photo_attached',
  qr_regenerated: 'audit.action.qr_regenerated',
  checklist_published: 'audit.action.checklist_published',
};

function actionLabel(action: string, t: (key: MessageKey) => string): string {
  const key = ACTION_LABELS[action];
  return key ? t(key) : action.replace(/_/g, ' ');
}

const ACTION_TONES: Record<string, BadgeTone> = {
  scan_created: 'success',
  photo_attached: 'info',
  qr_regenerated: 'warning',
};

export function AuditTab({ filters, onChange }: { filters: ProofFilters; onChange: (patch: FilterPatch) => void }) {
  const { t, formatNumber } = useT();
  const params = { page: filters.page, pageSize: PAGE_SIZE, roomId: filters.roomId, userId: filters.userId, from: filters.from, to: filters.to };
  const audit = useQuery({
    queryKey: queryKeys.audit(params),
    queryFn: () => api.audit.list(params),
    placeholderData: keepPreviousData,
    enabled: filters.rangeError === null,
  });

  if (filters.rangeError) return <EmptyState title={t('proof.adjustPeriod')} description={filters.rangeError} />;
  if (audit.isPending) return <TableSkeleton columns={6} />;
  if (audit.isError) return <ErrorState error={audit.error} onRetry={() => void audit.refetch()} title={t('audit.loadError')} />;
  if (audit.data.items.length === 0) return <EmptyState title={t('audit.empty')} description={t('proof.emptyDesc')} />;

  return (
    <>
      <Table label={t('audit.table')}>
        <THead>
          <tr>
            <Th>#</Th>
            <Th>{t('audit.col.time')}</Th>
            <Th>{t('audit.col.action')}</Th>
            <Th>{t('audit.col.actor')}</Th>
            <Th>{t('audit.col.room')}</Th>
            <Th>{t('audit.col.scan')}</Th>
            <Th>{t('audit.col.hash')}</Th>
            <Th>{t('audit.col.prevHash')}</Th>
          </tr>
        </THead>
        <tbody>
          {audit.data.items.map((entry) => (
            <Tr key={entry.id}>
              <Td className="font-mono text-xs text-ink-muted">{formatNumber(entry.id)}</Td>
              <Td className="whitespace-nowrap">{formatDateTime(entry.createdAt)}</Td>
              <Td>
                <Badge tone={ACTION_TONES[entry.action] ?? 'neutral'}>{actionLabel(entry.action, t)}</Badge>
              </Td>
              <Td>{entry.actor.name}</Td>
              <Td>{entry.room?.name ?? '—'}</Td>
              <Td>{entry.scanId ? <CopyHash value={entry.scanId} label={t('audit.scanId')} /> : <span className="text-xs text-ink-muted">—</span>}</Td>
              <Td>
                <CopyHash value={entry.hash} label={t('audit.hash')} />
              </Td>
              <Td>
                <CopyHash value={entry.prevHash} label={t('audit.prevHash')} />
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      <Pagination page={filters.page} pageSize={PAGE_SIZE} total={audit.data.total} onPageChange={(page) => { onChange({ page }); }} />
    </>
  );
}
