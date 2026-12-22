import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Badge } from '../../components/ui/Badge';
import { Button, IconButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Switch, ToolbarSelect } from '../../components/ui/Field';
import { EditIcon, PlusIcon, PrinterIcon, RefreshIcon, RoomsIcon, SearchIcon } from '../../components/ui/icons';
import { PageHeader } from '../../components/ui/PageHeader';
import { Pagination } from '../../components/ui/Pagination';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { api, type DashboardRoom } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { PriorityBadge } from './PriorityBadge';
import { QrImage } from './QrImage';
import { QrPreviewModal } from './QrPreviewModal';
import { useRoomActions } from './use-room-actions';
import { useT } from '../../lib/i18n';
import { RoomFormModal } from './RoomFormModal';

const PAGE_SIZE = 20;

function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [value, delayMs]);
  return debounced;
}

type Confirm = { kind: 'regenerate' | 'deactivate'; room: DashboardRoom } | null;

export function RoomsPage() {
  const { t, formatNumber } = useT();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [floor, setFloor] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<DashboardRoom | 'new' | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [preview, setPreview] = useState<DashboardRoom | null>(null);
  const { setActive, regenerateQr } = useRoomActions();

  const debouncedSearch = useDebounced(search.trim());
  const params = {
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    floor: floor === '' ? undefined : Number(floor),
    includeInactive,
  };
  const rooms = useQuery({ queryKey: queryKeys.roomsList(params), queryFn: () => api.rooms.list(params), placeholderData: keepPreviousData });
  const floors = useQuery({ queryKey: queryKeys.roomsAll(true), queryFn: () => api.rooms.all(true) });
  const floorOptions = [...new Set((floors.data ?? []).map((room) => room.floor))].sort((a, b) => a - b);
  const hasFilters = params.search !== undefined || params.floor !== undefined;
  function onConfirm() {
    if (!confirm) return;
    if (confirm.kind === 'regenerate') {
      regenerateQr.mutate(confirm.room, {
        onSuccess: (room) => {
          setPreview(room);
        },
        onSettled: () => {
          setConfirm(null);
        },
      });
    } else {
      setActive.mutate({ room: confirm.room, isActive: false }, { onSettled: () => { setConfirm(null); } });
    }
  }

  return (
    <>
      <PageHeader
        title={t('rooms.title')}
        description={t('rooms.description')}
        actions={
          <>
            <Link
              to="/rooms/print?all=1"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted"
            >
              <PrinterIcon /> {t('rooms.printAll')}
            </Link>
            <Button icon={<PlusIcon />} onClick={() => { setEditing('new'); }}>
              {t('rooms.new')}
            </Button>
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <div className="relative min-w-52 flex-1">
            <SearchIcon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              aria-label={t('rooms.searchLabel')}
              placeholder={t('rooms.searchPlaceholder')}
              value={search}
              maxLength={100}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="h-9 w-full rounded-lg border border-line bg-surface ps-9 pe-3 text-sm focus:border-accent focus:ring-3 focus:ring-accent-soft focus:outline-none"
            />
          </div>
          <ToolbarSelect
            label={t('rooms.floor')}
            value={floor}
            onChange={(event) => {
              setFloor(event.target.value);
              setPage(1);
            }}
          >
            <option value="">{t('rooms.allFloors')}</option>
            {floorOptions.map((value) => (
              <option key={value} value={value}>
                {t('common.floorN', { floor: value })}
              </option>
            ))}
          </ToolbarSelect>
          <Switch
            checked={includeInactive}
            onChange={(checked) => {
              setIncludeInactive(checked);
              setPage(1);
            }}
            label={t('common.showInactive')}
          />
        </div>

        {rooms.isPending ? (
          <TableSkeleton columns={6} />
        ) : rooms.isError ? (
          <ErrorState error={rooms.error} onRetry={() => void rooms.refetch()} title={t('rooms.loadError')} />
        ) : rooms.data.items.length === 0 ? (
          hasFilters ? (
            <EmptyState title={t('rooms.noMatch')} description={t('rooms.noMatchDesc')} icon={<SearchIcon width={22} height={22} />} />
          ) : (
            <EmptyState
              title={t('rooms.empty')}
              description={t('rooms.emptyDesc')}
              icon={<RoomsIcon width={22} height={22} />}
              action={
                <Button icon={<PlusIcon />} onClick={() => { setEditing('new'); }}>
                  {t('rooms.createFirst')}
                </Button>
              }
            />
          )
        ) : (
          <>
            <Table label={t('rooms.table')}>
              <THead>
                <tr>
                  <Th className="w-20 text-center">{t('rooms.col.qr')}</Th>
                  <Th>{t('rooms.col.room')}</Th>
                  <Th className="text-center">{t('rooms.col.floor')}</Th>
                  <Th className="text-center">{t('rooms.col.priority')}</Th>
                  <Th className="text-center">{t('rooms.col.status')}</Th>
                  <Th className="text-center">{t('rooms.col.schedules')}</Th>
                  <Th className="text-center">{t('rooms.col.actions')}</Th>
                </tr>
              </THead>
              <tbody>
                {rooms.data.items.map((room) => (
                  <Tr key={room.id} className={room.isActive ? undefined : 'opacity-70'}>
                    <Td className="w-20 text-center">
                      <button
                        type="button"
                        aria-label={t('rooms.showQr', { name: room.name })}
                        onClick={() => { setPreview(room); }}
                        className="inline-flex shrink-0 rounded-md border border-line bg-white p-0.5 hover:border-accent"
                      >
                        <QrImage payload={room.qrPayload} roomName={room.name} width={120} className="block size-10 max-w-none shrink-0 object-contain" />
                      </button>
                    </Td>
                    <Td>
                      <div className="flex items-center gap-3">
                        {room.photoUrl ? (
                          <img src={room.photoUrl} alt="" className="size-9 rounded-lg object-cover" />
                        ) : null}
                        <Link to={`/rooms/${room.id}`} className="font-medium text-ink hover:underline underline-offset-4">
                          {room.name}
                        </Link>
                      </div>
                    </Td>
                    <Td className="text-center">{formatNumber(room.floor)}</Td>
                    <Td className="text-center">
                        <PriorityBadge priority={room.priority} />
                      </Td>
                    <Td className="text-center">{room.isActive ? <Badge tone="success">{t('common.active')}</Badge> : <Badge>{t('common.inactive')}</Badge>}</Td>
                    <Td className="text-center">
                      <Link to={`/rooms/${room.id}`} className="text-ink underline-offset-4 hover:underline">
                        {room.schedulesCount === 1 ? t('rooms.scheduleOne') : t('rooms.scheduleMany', { count: formatNumber(room.schedulesCount) })}
                      </Link>
                    </Td>
                    <Td>
                      <div className="flex items-center justify-center gap-1">
                        <IconButton label={t('rooms.editNamed', { name: room.name })} onClick={() => { setEditing(room); }}>
                          <EditIcon />
                        </IconButton>
                        <IconButton label={t('rooms.printNamed', { name: room.name })} onClick={() => void navigate(`/rooms/print?ids=${room.id}`)}>
                          <PrinterIcon />
                        </IconButton>
                        <IconButton label={t('rooms.regenerateNamed', { name: room.name })} onClick={() => { setConfirm({ kind: 'regenerate', room }); }}>
                          <RefreshIcon />
                        </IconButton>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={setActive.isPending}
                          onClick={() => {
                            if (room.isActive) setConfirm({ kind: 'deactivate', room });
                            else setActive.mutate({ room, isActive: true });
                          }}
                        >
                          {room.isActive ? t('common.deactivate') : t('common.activate')}
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={rooms.data.total} onPageChange={setPage} />
          </>
        )}
      </Card>

      <RoomFormModal isOpen={editing !== null} room={editing === 'new' ? undefined : (editing ?? undefined)} onClose={() => { setEditing(null); }} />
      <QrPreviewModal room={preview} onClose={() => { setPreview(null); }} />
      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.kind === 'regenerate' ? t('rooms.regenerateTitle', { name: confirm.room.name }) : t('rooms.deactivateTitle', { name: confirm?.room.name ?? '' })}
        confirmLabel={confirm?.kind === 'regenerate' ? t('rooms.regenerateQr') : t('common.deactivate')}
        tone="danger"
        isPending={regenerateQr.isPending || setActive.isPending}
        onConfirm={onConfirm}
        onCancel={() => { setConfirm(null); }}
      >
        {confirm?.kind === 'regenerate'
          ? t('rooms.regenerateWarning')
          : t('rooms.deactivateBody')}
      </ConfirmDialog>
    </>
  );
}
