import type { Scan } from '@cpm/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { AlertIcon, ImageIcon } from '../../components/ui/icons';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { formatDateTime, formatDuration } from '../../lib/dates';
import type { FilterPatch, ProofFilters } from './use-proof-filters';
import { useT } from '../../lib/i18n';

const PAGE_SIZE = 20;
/** A scan synced this long after it was made was queued offline (spec: offline buffer). */
const LATE_SYNC_MINUTES = 2;

function SyncCell({ scan }: { scan: Scan }) {
  const { t } = useT();
  const delay = (Date.parse(scan.syncedAt) - Date.parse(scan.scannedAt)) / 60_000;
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="text-xs text-ink-muted">{formatDateTime(scan.syncedAt)}</span>
      {delay >= LATE_SYNC_MINUTES ? <Badge tone="info">{t('scans.offline', { duration: formatDuration(delay) })}</Badge> : null}
    </div>
  );
}

function ChecklistCell({ scan }: { scan: Scan }) {
  if (!scan.checklist || scan.checklist.length === 0) return <span className="text-xs text-ink-muted">—</span>;
  const done = scan.checklist.filter((item) => item.checked).length;
  const detail = scan.checklist.map((item) => `${item.checked ? '✓' : '✗'} ${item.label}`).join('\n');
  return (
    <Badge tone={done === scan.checklist.length ? 'success' : 'warning'} title={detail}>
      {done}/{scan.checklist.length}
    </Badge>
  );
}

export function ScansTab({ filters, onChange }: { filters: ProofFilters; onChange: (patch: FilterPatch) => void }) {
  const { t, formatNumber } = useT();
  const [photo, setPhoto] = useState<Scan | null>(null);
  const params = { page: filters.page, pageSize: PAGE_SIZE, roomId: filters.roomId, userId: filters.userId, from: filters.from, to: filters.to };
  const scans = useQuery({
    queryKey: queryKeys.scans(params),
    queryFn: () => api.scans.list(params),
    placeholderData: keepPreviousData,
    enabled: filters.rangeError === null,
  });

  if (filters.rangeError) return <EmptyState title={t('proof.adjustPeriod')} description={filters.rangeError} />;
  if (scans.isPending) return <TableSkeleton columns={7} />;
  if (scans.isError) return <ErrorState error={scans.error} onRetry={() => void scans.refetch()} title={t('scans.loadError')} />;
  if (scans.data.items.length === 0) return <EmptyState title={t('scans.empty')} description={t('proof.emptyDesc')} />;

  return (
    <>
      <Table label={t('scans.table')}>
        <THead>
          <tr>
            <Th>{t('scans.col.scanned')}</Th>
            <Th>{t('scans.col.synced')}</Th>
            <Th>{t('rooms.col.room')}</Th>
            <Th>{t('rooms.col.floor')}</Th>
            <Th>{t('scans.col.staff')}</Th>
            <Th>{t('scans.col.checklist')}</Th>
            <Th>{t('scans.col.photo')}</Th>
            <Th>{t('scans.col.window')}</Th>
          </tr>
        </THead>
        <tbody>
          {scans.data.items.map((scan) => (
            <Tr key={scan.id}>
              <Td className="whitespace-nowrap">
                <span className="font-medium text-ink">{formatDateTime(scan.scannedAt)}</span>
                {scan.clockSuspicious ? (
                  <Badge tone="warning" className="ms-2" title={t('scans.clockTitle')}>
                    <AlertIcon width={12} height={12} /> {t('scans.clock')}
                  </Badge>
                ) : null}
              </Td>
              <Td>
                <SyncCell scan={scan} />
              </Td>
              <Td className="font-semibold">{scan.room.name}</Td>
              <Td>{formatNumber(scan.room.floor)}</Td>
              <Td>{scan.user.name}</Td>
              <Td>
                <ChecklistCell scan={scan} />
              </Td>
              <Td>
                {scan.photoUrl ? (
                  <button
                    type="button"
                    onClick={() => { setPhoto(scan); }}
                    aria-label={t('scans.openPhoto', { name: scan.room.name })}
                    className="block overflow-hidden rounded-lg border border-line hover:border-accent"
                  >
                    <img src={scan.photoUrl} alt="" className="size-10 object-cover" loading="lazy" />
                  </button>
                ) : (
                  <span className="text-xs text-ink-muted">—</span>
                )}
              </Td>
              <Td>
                {scan.withinWindow ? (
                  <Badge tone="success">
                    {t('scans.in')}
                  </Badge>
                ) : (
                  <Badge tone="danger">
                    {t('scans.out')}
                  </Badge>
                )}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      <Pagination page={filters.page} pageSize={PAGE_SIZE} total={scans.data.total} onPageChange={(page) => { onChange({ page }); }} />
      <Modal isOpen={photo !== null} onClose={() => { setPhoto(null); }} title={photo ? `${photo.room.name} · ${formatDateTime(photo.scannedAt)}` : t('scans.photo')} description={photo ? t('scans.by', { name: photo.user.name }) : undefined} size="lg">
        {photo?.photoUrl ? (
          <img src={photo.photoUrl} alt={t('scans.photoAlt', { name: photo.room.name })} className="mx-auto max-h-[70vh] rounded-xl object-contain" />
        ) : (
          <EmptyState title={t('scans.photoUnavailable')} icon={<ImageIcon width={22} height={22} />} />
        )}
      </Modal>
    </>
  );
}
