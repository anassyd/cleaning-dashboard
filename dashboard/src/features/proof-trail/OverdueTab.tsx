import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Badge } from '../../components/ui/Badge';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { CheckIcon } from '../../components/ui/icons';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { formatDateTime, formatLongDate } from '../../lib/dates';
import type { FilterPatch, ProofFilters } from './use-proof-filters';
import { useT } from '../../lib/i18n';

const PAGE_SIZE = 20;

export function OverdueTab({ filters, onChange }: { filters: ProofFilters; onChange: (patch: FilterPatch) => void }) {
  const { t, formatNumber } = useT();
  const params = { page: filters.page, pageSize: PAGE_SIZE, roomId: filters.roomId, userId: filters.userId, from: filters.from, to: filters.to };
  const overdue = useQuery({
    queryKey: queryKeys.overdue(params),
    queryFn: () => api.reports.overdue(params),
    placeholderData: keepPreviousData,
    enabled: filters.rangeError === null,
  });

  if (filters.rangeError) return <EmptyState title={t('proof.adjustPeriod')} description={filters.rangeError} />;
  if (overdue.isPending) return <TableSkeleton columns={6} />;
  if (overdue.isError) return <ErrorState error={overdue.error} onRetry={() => void overdue.refetch()} title={t('overdue.loadError')} />;
  if (overdue.data.items.length === 0) {
    return <EmptyState title={t('overdue.empty')} description={t('overdue.emptyDesc')} icon={<CheckIcon width={22} height={22} />} />;
  }

  return (
    <>
      <Table label={t('overdue.table')}>
        <THead>
          <tr>
            <Th>{t('overdue.col.date')}</Th>
            <Th>{t('rooms.col.room')}</Th>
            <Th>{t('rooms.col.floor')}</Th>
            <Th>{t('room.col.window')}</Th>
            <Th>{t('room.col.assigned')}</Th>
            <Th>{t('rooms.col.status')}</Th>
            <Th>{t('overdue.col.lateScan')}</Th>
          </tr>
        </THead>
        <tbody>
          {overdue.data.items.map((item) => (
            <Tr key={`${item.schedule.id}-${item.date}`}>
              <Td className="whitespace-nowrap">{formatLongDate(item.date)}</Td>
              <Td className="font-semibold">{item.room.name}</Td>
              <Td>{formatNumber(item.room.floor)}</Td>
              <Td dir="ltr" className="font-mono text-xs text-start">
                {item.schedule.windowStart}–{item.schedule.windowEnd}
              </Td>
              <Td>{item.assignedTo.name}</Td>
              <Td>{item.status === 'overdue' ? <Badge tone="danger">{t('overdue.overdue')}</Badge> : <Badge tone="missed">{t('overdue.missed')}</Badge>}</Td>
              <Td className="text-xs text-ink-muted">{item.lateScan ? t('overdue.scannedAt', { date: formatDateTime(item.lateScan.scannedAt) }) : '—'}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      <Pagination page={filters.page} pageSize={PAGE_SIZE} total={overdue.data.total} onPageChange={(page) => { onChange({ page }); }} />
    </>
  );
}
