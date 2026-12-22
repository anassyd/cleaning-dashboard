import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { cn } from '../../components/ui/cn';
import { ChevronLeftIcon, PrinterIcon } from '../../components/ui/icons';
import { Skeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { api, type DashboardRoom } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { renderQr } from './qr';
import { useT } from '../../lib/i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PrintCard {
  room: DashboardRoom;
  dataUrl: string;
}

function selectRooms(rooms: readonly DashboardRoom[] | undefined, isAll: boolean, idsKey: string): DashboardRoom[] {
  const ids = idsKey.split(',');
  return (rooms ?? []).filter((room) => isAll || ids.includes(room.id));
}

function keyOf(rooms: readonly DashboardRoom[]): string {
  return rooms.map((room) => `${room.id}:${room.qrPayload}`).join('|');
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let index = 0; index < items.length; index += size) pages.push(items.slice(index, index + size));
  return pages;
}

/**
 * Print sheet (DASHBOARD §3.4, D-27): one card per room with a QR ≥ 6 cm, the name, the floor and
 * "Scan on entry". A4, 1 or 4 per page. Opens the print dialog once every code is rendered.
 */
export function PrintSheetPage() {
  const { t } = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const ids = (searchParams.get('ids') ?? '').split(',').filter((value) => UUID.test(value));
  const isAll = searchParams.get('all') === '1';
  const perPage = searchParams.get('per') === '1' ? 1 : searchParams.get('per') === '4' ? 4 : ids.length === 1 ? 1 : 4;

  // "Print all" prints the active rooms; explicit ids may include an inactive room.
  const rooms = useQuery({ queryKey: queryKeys.roomsAll(!isAll), queryFn: () => api.rooms.all(!isAll) });
  const idsKey = ids.join(',');
  const selected = selectRooms(rooms.data, isAll, idsKey);
  const selectionKey = keyOf(selected);

  const [cards, setCards] = useState<{ key: string; items: PrintCard[] } | null>(null);
  const [renderError, setRenderError] = useState<unknown>(null);
  const hasPrinted = useRef(false);

  useEffect(() => {
    const targets = selectRooms(rooms.data, isAll, idsKey);
    if (targets.length === 0) return;
    let isActive = true;
    Promise.all(targets.map(async (room) => ({ room, dataUrl: await renderQr(room.qrPayload, 900) })))
      .then((items) => {
        if (isActive) setCards({ key: keyOf(targets), items });
      })
      .catch((error: unknown) => {
        if (isActive) setRenderError(error);
      });
    return () => {
      isActive = false;
    };
  }, [rooms.data, isAll, idsKey]);

  const ready = cards?.key === selectionKey ? cards.items : null;

  useEffect(() => {
    if (!ready || ready.length === 0 || hasPrinted.current) return;
    hasPrinted.current = true;
    const timer = window.setTimeout(() => {
      window.print();
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [ready]);

  function setPerPage(value: 1 | 4) {
    const next = new URLSearchParams(searchParams);
    next.set('per', String(value));
    setSearchParams(next, { replace: true });
  }

  const toolbar = (
    <div className="no-print sticky top-0 z-10 border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-3">
        <Link to="/rooms" className="inline-flex items-center gap-1 text-sm text-ink-muted hover:text-ink">
          <ChevronLeftIcon width={16} height={16} /> {t('print.back')}
        </Link>
        <div className="flex items-center gap-3">
          <div role="group" aria-label={t('print.perPageGroup')} className="inline-flex rounded-lg bg-surface-muted p-1">
            {([1, 4] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={perPage === value}
                onClick={() => {
                  setPerPage(value);
                }}
                className={cn('rounded-md px-3 py-1 text-xs font-medium', perPage === value ? 'bg-canvas text-ink shadow-sm' : 'text-ink-muted hover:text-ink')}
              >
                {t('print.perPage', { count: value })}
              </button>
            ))}
          </div>
          <Button
            icon={<PrinterIcon />}
            disabled={!ready || ready.length === 0}
            onClick={() => {
              window.print();
              toast.success(t('print.opened'));
            }}
          >
            {t('common.print')}
          </Button>
        </div>
      </div>
    </div>
  );

  let body;
  if (rooms.isPending || (selected.length > 0 && !ready && renderError === null)) {
    body = (
      <div role="status" aria-label={t('print.preparing')} className="grid gap-6 sm:grid-cols-2">
        {[0, 1].map((key) => (
          <Skeleton key={key} className="h-96 rounded-lg" />
        ))}
      </div>
    );
  } else if (rooms.isError || renderError !== null) {
    body = (
      <Card>
        <ErrorState error={rooms.error ?? renderError} onRetry={() => { setRenderError(null); void rooms.refetch(); }} title={t('print.error')} />
      </Card>
    );
  } else if (!ready || ready.length === 0) {
    body = (
      <Card>
        <EmptyState title={t('print.nothing')} description={isAll ? t('print.noActive') : t('print.notFound')} />
      </Card>
    );
  } else {
    body = chunk(ready, perPage).map((page, pageIndex) => (
      <section
        key={pageIndex}
        aria-label={t('print.sheet', { n: pageIndex + 1 })}
        className={cn(
          'mx-auto mb-8 grid w-full max-w-[210mm] gap-[8mm] border border-line bg-white p-[6mm] shadow-sm print:mb-0 print:border-0 print:max-w-none print:p-0 print:shadow-none',
          perPage === 4 ? 'grid-cols-2' : 'grid-cols-1',
          pageIndex < Math.ceil(ready.length / perPage) - 1 && 'break-after-page',
        )}
      >
        {page.map(({ room, dataUrl }) => (
          <article
            key={room.id}
            className={cn(
              'flex break-inside-avoid flex-col items-center justify-center rounded-[4mm] border-2 border-ink/80 text-center',
              perPage === 4 ? 'h-[128mm] gap-[3mm] p-[5mm]' : 'h-[260mm] gap-[8mm] p-[10mm]',
            )}
          >
            <p className={cn('font-medium text-ink-muted uppercase ltr:tracking-[0.2em]', perPage === 4 ? 'text-[9pt]' : 'text-[14pt]')}>{t('app.name')}</p>
            <img src={dataUrl} alt={t('qr.alt', { name: room.name })} className={perPage === 4 ? 'size-[70mm]' : 'size-[140mm]'} />
            <div>
              <p className={cn('font-bold text-ink', perPage === 4 ? 'text-[18pt]' : 'text-[34pt]')}>{room.name}</p>
              <p className={cn('text-ink-muted', perPage === 4 ? 'text-[11pt]' : 'text-[18pt]')}>{t('common.floorN', { floor: room.floor })}</p>
            </div>
            <p className={cn('rounded-md bg-primary px-[5mm] py-[1.5mm] font-semibold text-on-primary print:[print-color-adjust:exact]', perPage === 4 ? 'text-[11pt]' : 'text-[18pt]')}>
              {t('qr.scanOnEntry')}
            </p>
          </article>
        ))}
      </section>
    ));
  }

  return (
    <div className="force-light min-h-screen bg-surface-muted print:bg-white">
      {toolbar}
      <main className="mx-auto max-w-5xl px-6 py-8 print:p-0">{body}</main>
    </div>
  );
}
