import type { Schedule } from '@cpm/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Button, IconButton } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ChevronLeftIcon, DownloadIcon, EditIcon, PlusIcon, PrinterIcon, RefreshIcon } from '../../components/ui/icons';
import { Skeleton, TableSkeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { ApiError, api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { formatDateTime, WEEKDAYS } from '../../lib/dates';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { toastError } from '../../lib/toast';
import { PriorityBadge } from './PriorityBadge';
import { QrImage } from './QrImage';
import { useQrImage } from './qr';
import { RoomFormModal } from './RoomFormModal';
import { RoomChecklistCard } from './RoomChecklistCard';
import { RoomPhotoCard } from './RoomPhotoCard';
import { ScheduleDrawer } from './ScheduleDrawer';
import { useRoomActions } from './use-room-actions';
import { getLang, translate, useT } from '../../lib/i18n';

function describeDays(schedule: Schedule): string {
  if (schedule.frequency === 'daily' || !schedule.daysOfWeek) return translate('room.everyDay');
  return schedule.daysOfWeek
    .map((day) => {
      const item = WEEKDAYS.find((weekday) => weekday.value === day);
      return item ? translate(item.shortKey) : String(day);
    })
    .join(getLang() === 'ar' ? '، ' : ', ');
}

function fileSafe(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'room';
}

export function RoomDetailPage() {
  const { t } = useT();
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const room = useQuery({ queryKey: queryKeys.room(id), queryFn: () => api.rooms.get(id) });
  const scansParams = { roomId: id, page: 1, pageSize: 10 };
  const scans = useQuery({ queryKey: queryKeys.scans(scansParams), queryFn: () => api.scans.list(scansParams), enabled: room.isSuccess });
  const qr = useQrImage(room.data?.qrPayload, 1024);
  const { setActive, regenerateQr } = useRoomActions();
  const [isEditing, setIsEditing] = useState(false);
  const [isRegenerateOpen, setIsRegenerateOpen] = useState(false);
  const [drawer, setDrawer] = useState<{ schedule?: Schedule } | null>(null);

  const toggleSchedule = useMutation({
    mutationFn: (schedule: Schedule) => api.schedules.update(schedule.id, { isActive: !schedule.isActive }),
    onSuccess: async (schedule) => {
      toast.success(translate(schedule.isActive ? 'room.scheduleActivated' : 'room.scheduleDeactivated'));
      await queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
    },
    onError: (error) => {
      toastError(error, translate('room.scheduleError'));
    },
  });

  if (room.isPending) {
    return (
      <div role="status" aria-label={t('common.loading')} className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <Skeleton className="h-80 rounded-lg" />
          <Skeleton className="h-80 rounded-lg" />
        </div>
      </div>
    );
  }
  if (room.isError) {
    const isMissing = room.error instanceof ApiError && (room.error.statusCode === 404 || room.error.code === 'VALIDATION_FAILED');
    return (
      <Card>
        {isMissing ? (
          <EmptyState
            title={t('room.notFound')}
            description={t('room.notFoundDesc')}
            action={
              <Link to="/rooms" className="text-sm font-medium text-ink underline underline-offset-4">
                {t('room.backToRooms')}
              </Link>
            }
          />
        ) : (
          <ErrorState error={room.error} onRetry={() => void room.refetch()} title={t('room.loadError')} />
        )}
      </Card>
    );
  }

  const data = room.data;
  const schedules = data.schedules;

  return (
    <>
      <Link to="/rooms" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-muted hover:text-ink">
        <ChevronLeftIcon width={14} height={14} /> {t('room.back')}
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">{data.name}</h1>
            {data.isActive ? <Badge tone="success">{t('common.active')}</Badge> : <Badge>{t('common.inactive')}</Badge>}
            <PriorityBadge priority={data.priority} />
          </div>
          <p className="mt-1 text-sm text-ink-muted">{t('room.meta', { floor: data.floor, date: formatDateTime(data.createdAt) })}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" icon={<EditIcon />} onClick={() => { setIsEditing(true); }}>
            {t('room.edit')}
          </Button>
          <Button
            variant={data.isActive ? 'outline' : 'default'}
            isLoading={setActive.isPending}
            onClick={() => { setActive.mutate({ room: data, isActive: !data.isActive }); }}
          >
            {data.isActive ? t('common.deactivate') : t('common.activate')}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title={t('room.qrTitle')} description={t('room.qrDesc')} />
            <div className="flex flex-col items-center gap-4 p-5">
              <QrImage payload={data.qrPayload} roomName={data.name} width={1024} className="w-full max-w-60 rounded-xl border border-line" />
              <div className="grid w-full grid-cols-2 gap-2">
                {qr?.dataUrl ? (
                  <a
                    href={qr.dataUrl}
                    download={`qr_${fileSafe(data.name)}.png`}
                    onClick={() => toast.success(t('room.qrDownloaded'))}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-muted"
                  >
                    <DownloadIcon width={14} height={14} /> PNG
                  </a>
                ) : (
                  <Button variant="outline" size="sm" disabled>
                    PNG
                  </Button>
                )}
                <Link
                  to={`/rooms/print?ids=${data.id}`}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-muted"
                >
                  <PrinterIcon width={14} height={14} /> {t('common.print')}
                </Link>
              </div>
              <Button variant="ghost" size="sm" icon={<RefreshIcon width={14} height={14} />} className="w-full text-danger-ink hover:bg-danger-soft hover:text-danger-ink" onClick={() => { setIsRegenerateOpen(true); }}>
                {t('room.regenerateQrCode')}
              </Button>
            </div>
          </Card>
          <RoomPhotoCard room={data} />
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader
              title={t('room.schedules')}
              description={t('room.schedulesDesc')}
              actions={
                <Button size="sm" icon={<PlusIcon width={14} height={14} />} disabled={!data.isActive} title={data.isActive ? undefined : t('room.activateToAdd')} onClick={() => { setDrawer({}); }}>
                  {t('room.addSchedule')}
                </Button>
              }
            />
            {schedules.length === 0 ? (
              <EmptyState
                title={t('room.noSchedules')}
                description={data.isActive ? t('room.noSchedulesDesc') : t('room.activateToAdd')}
                action={
                  data.isActive ? (
                    <Button size="sm" icon={<PlusIcon width={14} height={14} />} onClick={() => { setDrawer({}); }}>
                      {t('room.addSchedule')}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table label={t('room.schedules')}>
                <THead>
                  <tr>
                    <Th>{t('room.col.frequency')}</Th>
                    <Th>{t('room.col.window')}</Th>
                    <Th>{t('room.col.assigned')}</Th>
                    <Th>{t('rooms.col.status')}</Th>
                    <Th className="text-end">{t('rooms.col.actions')}</Th>
                  </tr>
                </THead>
                <tbody>
                  {schedules.map((schedule) => (
                    <Tr key={schedule.id} className={schedule.isActive ? undefined : 'text-ink-muted'}>
                      <Td>
                        <p className="font-semibold">{t(schedule.frequency === 'weekly' ? 'freq.weekly' : 'freq.daily')}</p>
                        <p className="text-xs text-ink-muted">{describeDays(schedule)}</p>
                      </Td>
                      <Td dir="ltr" className="font-mono text-xs text-start">
                        {schedule.windowStart}–{schedule.windowEnd}
                      </Td>
                      <Td>{schedule.assignedTo.name}</Td>
                      <Td>{schedule.isActive ? <Badge tone="success">{t('common.active')}</Badge> : <Badge>{t('common.inactive')}</Badge>}</Td>
                      <Td>
                        <div className="flex items-center justify-end gap-1">
                          {schedule.isActive ? (
                            <IconButton label={t('room.editSchedule')} onClick={() => { setDrawer({ schedule }); }}>
                              <EditIcon />
                            </IconButton>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={toggleSchedule.isPending || (!schedule.isActive && !data.isActive)}
                            onClick={() => { toggleSchedule.mutate(schedule); }}
                          >
                            {schedule.isActive ? t('common.deactivate') : t('common.activate')}
                          </Button>
                        </div>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <RoomChecklistCard roomId={data.id} />

          <Card>
            <CardHeader
              title={t('room.recentScans')}
              description={t('room.recentScansDesc')}
              actions={
                <Link to={`/proof-trail?tab=scans&roomId=${data.id}&preset=month`} className="text-sm font-medium text-ink-muted hover:text-ink">
                  {t('room.openInProof')}
                </Link>
              }
            />
            {scans.isPending ? (
              <TableSkeleton rows={3} columns={4} />
            ) : scans.isError ? (
              <ErrorState error={scans.error} onRetry={() => void scans.refetch()} />
            ) : scans.data.items.length === 0 ? (
              <EmptyState title={t('room.noScans')} description={t('room.noScansDesc')} />
            ) : (
              <ul className="divide-y divide-line">
                {scans.data.items.map((scan) => (
                  <li key={scan.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-ink">{scan.user.name}</p>
                      <p className="text-xs text-ink-muted">{formatDateTime(scan.scannedAt)}</p>
                    </div>
                    {scan.withinWindow ? <Badge tone="success">{t('scan.inWindow')}</Badge> : <Badge tone="warning">{t('scan.outsideWindow')}</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <RoomFormModal isOpen={isEditing} room={data} onClose={() => { setIsEditing(false); }} />
      <ScheduleDrawer roomId={data.id} isOpen={drawer !== null} schedule={drawer?.schedule} onClose={() => { setDrawer(null); }} />
      <ConfirmDialog
        isOpen={isRegenerateOpen}
        title={t('rooms.regenerateTitle', { name: data.name })}
        confirmLabel={t('rooms.regenerateQr')}
        tone="danger"
        isPending={regenerateQr.isPending}
        onConfirm={() => {
          regenerateQr.mutate(data, { onSettled: () => { setIsRegenerateOpen(false); } });
        }}
        onCancel={() => { setIsRegenerateOpen(false); }}
      >
        {t('rooms.regenerateWarning')}
      </ConfirmDialog>
    </>
  );
}
