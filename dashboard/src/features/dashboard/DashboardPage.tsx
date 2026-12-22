import type { Occurrence, TodayOccurrence, TrendTotals, TrendsResponse } from '@cpm/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Card, CardHeader } from '../../components/ui/Card';
import { cn } from '../../components/ui/cn';
import { AlertIcon, ChartIcon, CheckIcon, ClockIcon, UsersIcon } from '../../components/ui/icons';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { facilityDate, facilityMinutesOfDay, formatDuration, formatLongDate, minutesOf } from '../../lib/dates';
import { useT, type MessageKey } from '../../lib/i18n';
import { initialsOf, roomBadgeOf } from '../../lib/initials';
import { useAuth } from '../auth/auth-context';
import { LiveScanFeed } from '../live-feed/LiveScanFeed';
import { Legend, RateChart, SERIES, Sparkline, StackedBarChart, usePercent } from './charts';
import { PrintBanner } from './PrintBanner';

type Days = 7 | 14 | 30;
const DAY_OPTIONS: readonly Days[] = [7, 14, 30];
const KPI_DAYS: Days = 14;

function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, intervalMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [intervalMs]);
  return now;
}

function useTrends(days: Days) {
  return useQuery({ queryKey: queryKeys.trends(days), queryFn: () => api.reports.trends(days) });
}

function CardLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="text-sm font-medium text-accent hover:underline">
      {children}
    </Link>
  );
}

function InitialsTile({ name, text, className }: { name: string; text?: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-14 shrink-0 items-center justify-center rounded-2xl border border-glass-edge bg-white/70 text-base font-semibold text-accent shadow-card dark:bg-white/10',
        className,
      )}
    >
      {text ?? initialsOf(name)}
    </span>
  );
}

// ---------- Next due ----------

const STATUS: Record<TodayOccurrence['status'], { labelKey: MessageKey; tone: BadgeTone }> = {
  done: { labelKey: 'dashboard.statusDone', tone: 'success' },
  late: { labelKey: 'dashboard.statusLate', tone: 'warning' },
  overdue: { labelKey: 'dashboard.statusOverdue', tone: 'danger' },
  due: { labelKey: 'dashboard.statusDue', tone: 'info' },
};

function NextDueCard({ query, today }: { query: ReturnType<typeof useTrends>; today: string }) {
  const { t } = useT();
  const next = query.data
    ? (query.data.today.find((item) => item.status === 'overdue') ?? query.data.today.find((item) => item.status === 'due'))
    : undefined;
  return (
    <Card className="flex flex-col">
      <CardHeader title={t('dashboard.nextDue')} actions={<CardLink to="/rooms">{t('dashboard.viewSchedule')}</CardLink>} />
      <div className="flex flex-1 flex-col justify-center px-6 pb-6">
        {query.isPending ? (
          <div role="status" aria-label={t('common.loading')} className="flex items-center justify-between gap-4">
            <Skeleton className="size-14 rounded-2xl" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="size-14 rounded-2xl" />
          </div>
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !next ? (
          <EmptyState title={t('dashboard.allClear')} description={t('dashboard.allClearDesc')} icon={<CheckIcon />} />
        ) : (
          <>
            <p className="flex items-center justify-center gap-3 text-sm text-ink-muted tabular-nums">
              <span>{t('common.floorN', { floor: next.room.floor })}</span>
              <span aria-hidden="true" className="h-4 w-px bg-line" />
              <span>
                <span dir="ltr">{next.windowStart}–{next.windowEnd}</span>, {formatLongDate(today)}
              </span>
            </p>
            <div className="mt-4 flex items-center justify-center gap-3 sm:gap-5">
              <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
                <span className="truncate text-sm font-semibold text-ink sm:text-base">{next.room.name}</span>
                <InitialsTile name={next.room.name} text={roomBadgeOf(next.room.name)} />
              </div>
              <span
                className={cn(
                  'flex size-12 shrink-0 items-center justify-center rounded-full text-center text-[10px] leading-tight font-semibold text-white shadow-card',
                  next.status === 'overdue' ? 'bg-chart-missed' : 'bg-primary',
                )}
              >
                {t(STATUS[next.status].labelKey)}
              </span>
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <InitialsTile name={next.assignedTo.name} />
                <span className="truncate text-sm font-semibold text-ink sm:text-base">{next.assignedTo.name}</span>
              </div>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

// ---------- Today's progress ----------

function TodayProgressCard({ query }: { query: ReturnType<typeof useTrends> }) {
  const { t, formatNumber } = useT();
  const items = query.data?.today ?? [];
  const count = (status: TodayOccurrence['status']) => items.filter((item) => item.status === status).length;
  const done = count('done');
  const late = count('late');
  const pending = count('due');
  const overdue = count('overdue');
  const total = items.length;
  const segments = [
    { key: 'done', value: done, className: 'bg-chart-done' },
    { key: 'late', value: late, className: 'bg-chart-late' },
    { key: 'pending', value: pending, className: 'bg-chart-track' },
    { key: 'overdue', value: overdue, className: 'bg-chart-missed' },
  ].filter((segment) => segment.value > 0);
  const columns: { labelKey: MessageKey; value: number; note?: string }[] = [
    { labelKey: 'dashboard.colScheduled', value: total },
    { labelKey: 'dashboard.colDone', value: done + late, ...(late > 0 ? { note: t('dashboard.lateIncluded', { count: formatNumber(late) }) } : {}) },
    { labelKey: 'dashboard.colPending', value: pending },
    { labelKey: 'dashboard.colOverdue', value: overdue },
  ];

  return (
    <Card>
      <CardHeader title={t('dashboard.todayProgress')} actions={<CardLink to="/proof-trail">{t('dashboard.viewProofTrail')}</CardLink>} />
      <div className="px-6 pb-6">
        {query.isPending ? (
          <div role="status" aria-label={t('common.loading')} className="rounded-2xl border border-glass-edge p-4">
            <Skeleton className="h-2.5 w-full rounded-full" />
            <div className="mt-4 grid grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((key) => (
                <Skeleton key={key} className="h-8" />
              ))}
            </div>
          </div>
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : total === 0 ? (
          <EmptyState title={t('dashboard.noRoomsToday')} description={t('dashboard.noRoomsTodayDesc')} />
        ) : (
          <div className="rounded-2xl border border-glass-edge px-4 pt-4 pb-3">
            <div
              role="img"
              aria-label={t('dashboard.progressLabel', { done, late, pending, overdue, total })}
              className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full"
            >
              {segments.map((segment) => (
                <span key={segment.key} className={cn('h-full first:rounded-s-full last:rounded-e-full', segment.className)} style={{ flexGrow: segment.value }} />
              ))}
            </div>
            <dl className="mt-4 grid grid-cols-4 divide-x divide-line rtl:divide-x-reverse">
              {columns.map((column) => (
                <div key={column.labelKey} className="px-2 text-center first:ps-0 last:pe-0">
                  <dt className="text-[11px] font-medium tracking-[0.06em] text-ink-muted uppercase">{t(column.labelKey)}</dt>
                  <dd className="mt-1.5 text-base font-medium text-ink tabular-nums">{formatNumber(column.value)}</dd>
                  {column.note ? <dd className="text-[11px] text-ink-muted tabular-nums">{column.note}</dd> : null}
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------- KPI tiles ----------

/** Percentage change of a count against the previous period; null when there is nothing to compare with. */
function countDelta(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return (current - previous) / previous;
}

function DeltaBadge({ change, lowerIsBetter = false, isPoints = false, days }: { change: number | null; lowerIsBetter?: boolean; isPoints?: boolean; days: number }) {
  const { t, formatNumber } = useT();
  const percent = usePercent();
  if (change === null) return null;
  const rounded = isPoints ? Math.round(change * 100) : Math.round(change * 100) / 100;
  const isFlat = rounded === 0;
  const isUp = change > 0;
  const isBetter = lowerIsBetter ? !isUp : isUp;
  const magnitude = isPoints ? t('dashboard.points', { value: formatNumber(Math.abs(rounded)) }) : percent(Math.abs(change));
  const label = isFlat
    ? t('dashboard.deltaFlat', { days })
    : t(isUp ? 'dashboard.deltaUp' : 'dashboard.deltaDown', { value: magnitude, days });
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        'inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
        isFlat ? 'bg-surface-muted text-ink-muted' : isBetter ? 'bg-success-soft text-success-ink' : 'bg-danger-soft text-danger-ink',
      )}
    >
      <span aria-hidden="true">{isFlat ? '•' : isUp ? '▲' : '▼'}</span>
      <span aria-hidden="true">{isFlat ? '0' : magnitude}</span>
    </span>
  );
}

interface KpiTileProps {
  label: string;
  icon: ReactNode;
  tone: 'lavender' | 'pink' | 'peach' | 'teal';
  value: ReactNode;
  unit?: string;
  footer?: ReactNode;
  spark?: ReactNode;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

const TILE_TONES: Record<KpiTileProps['tone'], string> = {
  lavender: 'bg-tile-lavender/15 text-tile-lavender',
  pink: 'bg-tile-pink/15 text-tile-pink',
  peach: 'bg-tile-peach/15 text-tile-peach',
  teal: 'bg-tile-teal/15 text-tile-teal dark:text-accent',
};

function KpiTile({ label, icon, tone, value, unit, footer, spark, isLoading, error, onRetry }: KpiTileProps) {
  const { t } = useT();
  return (
    <Card className="p-5">
      {error ? (
        <ErrorState error={error} onRetry={onRetry} title={t('dashboard.kpiError', { label })} />
      ) : (
        <div className="flex items-start gap-3.5">
          <span aria-hidden="true" className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl [&_svg]:size-5', TILE_TONES[tone])}>
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium tracking-[0.06em] text-ink-muted uppercase">{label}</p>
            {isLoading ? (
              <>
                <Skeleton className="mt-2 h-8 w-20" />
                <Skeleton className="mt-2 h-4 w-28" />
              </>
            ) : (
              <>
                <p className="mt-1 text-[32px] leading-tight font-medium tracking-tight text-ink tabular-nums">
                  {value}
                  {unit ? <span className="ms-0.5 text-xl">{unit}</span> : null}
                </p>
                <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
                  <div className="min-w-0 text-xs text-ink-muted tabular-nums">{footer}</div>
                  {spark}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function KpiTiles({ trends, today }: { trends: ReturnType<typeof useTrends>; today: string }) {
  const { t, formatNumber } = useT();
  const percent = usePercent();
  const summary = useQuery({ queryKey: queryKeys.summary(today), queryFn: () => api.reports.summary(today) });
  const data = summary.data;
  const trendData: TrendsResponse | undefined = trends.data;
  const totals: TrendTotals | undefined = trendData?.totals;
  const previous: TrendTotals | undefined = trendData?.previous;
  const series = trendData?.series ?? [];
  const isLoading = summary.isPending || trends.isPending;
  const error = summary.error ?? trends.error;
  const onRetry = () => {
    void summary.refetch();
    void trends.refetch();
  };
  const sparkLabel = (label: string) => `${label}, ${t('dashboard.lastDays', { days: KPI_DAYS })}`;
  const onTime = totals?.onTimeRate ?? null;
  const onTimeParts = onTime === null ? null : Math.round(onTime * 100);
  const rateDelta = totals && previous && totals.onTimeRate !== null && previous.onTimeRate !== null ? totals.onTimeRate - previous.onTimeRate : null;
  const common = { isLoading, error, onRetry };

  return (
    <section aria-label={t('dashboard.keyFigures')} className="grid gap-5 sm:grid-cols-2">
      <KpiTile
        {...common}
        tone="teal"
        icon={<CheckIcon />}
        label={t('dashboard.cleaningsToday')}
        value={formatNumber(data?.cleaningsToday ?? 0)}
        footer={
          <span className="flex flex-col gap-1">
            {t('dashboard.ofScheduled', { count: formatNumber(data?.scheduledToday ?? 0) })}
            <span>
              <DeltaBadge change={totals && previous ? countDelta(totals.done, previous.done) : null} days={KPI_DAYS} />
            </span>
          </span>
        }
        spark={<Sparkline values={series.map((point) => point.done)} label={sparkLabel(t('chart.done'))} />}
      />
      <KpiTile
        {...common}
        tone="pink"
        icon={<AlertIcon />}
        label={t('dashboard.overdueMissed')}
        value={formatNumber(data ? data.overdueRooms + data.missedRooms : 0)}
        footer={
          <span className="flex flex-col gap-1">
            {t('dashboard.overdueMissedSub', { overdue: formatNumber(data?.overdueRooms ?? 0), missed: formatNumber(data?.missedRooms ?? 0) })}
            <span>
              <DeltaBadge change={totals && previous ? countDelta(totals.missed, previous.missed) : null} lowerIsBetter days={KPI_DAYS} />
            </span>
          </span>
        }
        spark={<Sparkline values={series.map((point) => point.missed)} label={sparkLabel(t('chart.missed'))} />}
      />
      <KpiTile
        {...common}
        tone="lavender"
        icon={<UsersIcon />}
        label={t('dashboard.staffOnDuty')}
        value={formatNumber(data?.staffOnDuty ?? 0)}
        footer={
          <span className="flex flex-col gap-1">
            {t('dashboard.windows', { count: formatNumber(data?.scheduledToday ?? 0) })}
            <span>
              <DeltaBadge change={totals && previous ? countDelta(totals.scheduled, previous.scheduled) : null} days={KPI_DAYS} />
            </span>
          </span>
        }
        spark={<Sparkline values={series.map((point) => point.scheduled)} label={sparkLabel(t('chart.scheduled'))} />}
      />
      <KpiTile
        {...common}
        tone="peach"
        icon={<ClockIcon />}
        label={t('dashboard.onTimeRate')}
        value={onTimeParts === null ? '—' : formatNumber(onTimeParts)}
        {...(onTimeParts === null ? {} : { unit: '%' })}
        footer={
          <span className="flex flex-col gap-1">
            {onTime === null ? t('dashboard.noRate') : t('dashboard.lastDays', { days: KPI_DAYS })}
            <span>
              <DeltaBadge change={rateDelta} isPoints days={KPI_DAYS} />
            </span>
          </span>
        }
        spark={<Sparkline values={series.map((point) => point.onTimeRate)} label={sparkLabel(`${t('dashboard.onTimeRate')} ${onTime === null ? '' : percent(onTime)}`)} />}
      />
    </section>
  );
}

// ---------- Rooms today ----------

function RoomsTodayCard({ query }: { query: ReturnType<typeof useTrends> }) {
  const { t, formatNumber } = useT();
  const items = query.data?.today ?? [];
  return (
    <Card>
      <CardHeader title={t('dashboard.roomsToday')} actions={<CardLink to="/rooms">{t('dashboard.viewAll')}</CardLink>} />
      {query.isPending ? (
        <div role="status" aria-label={t('common.loading')} className="space-y-3 px-6 pb-6">
          {[0, 1, 2, 3, 4].map((key) => (
            <Skeleton key={key} className="h-11 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title={t('dashboard.noRoomsToday')} description={t('dashboard.noRoomsTodayDesc')} />
      ) : (
        <div className="overflow-x-auto px-6 pb-4">
          <table aria-label={t('dashboard.roomsToday')} className="w-full text-sm">
            <thead>
              <tr className="text-[11px] font-medium tracking-[0.06em] text-ink-muted uppercase">
                <th scope="col" className="w-6 pb-2 text-start font-medium">#</th>
                <th scope="col" className="pb-2 text-start font-medium">{t('dashboard.thRoom')}</th>
                <th scope="col" className="pb-2 text-center font-medium">{t('dashboard.thFloor')}</th>
                <th scope="col" className="pb-2 text-center font-medium">{t('dashboard.thWindow')}</th>
                <th scope="col" className="pb-2 text-start font-medium">{t('dashboard.thStaff')}</th>
                <th scope="col" className="pb-2 text-end font-medium">{t('dashboard.thStatus')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.slice(0, 7).map((item, index) => (
                <tr key={item.scheduleId}>
                  <td className="py-3 align-middle text-xs text-ink-muted tabular-nums">{formatNumber(index + 1)}</td>
                  <td className="py-3">
                    <Link to={`/rooms/${item.room.id}`} className="flex min-w-0 items-center gap-3 hover:underline">
                      <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-glass-edge bg-white/70 text-[11px] font-semibold text-accent dark:bg-white/10">
                        {roomBadgeOf(item.room.name)}
                      </span>
                      <span className="max-w-[9rem] truncate font-semibold text-ink">{item.room.name}</span>
                    </Link>
                  </td>
                  <td className="py-3 text-center text-ink-muted tabular-nums">{formatNumber(item.room.floor)}</td>
                  <td className="py-3 text-center whitespace-nowrap text-ink-muted tabular-nums">
                    <span dir="ltr">{item.windowStart}–{item.windowEnd}</span>
                  </td>
                  <td className="py-3 text-ink-muted">
                    <span className="block max-w-[8rem] truncate">{item.assignedTo.name}</span>
                  </td>
                  <td className="py-3 text-end">
                    <Badge tone={STATUS[item.status].tone}>{t(STATUS[item.status].labelKey)}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------- Trend charts ----------

function ChartState({ query, height = 'h-60', children }: { query: ReturnType<typeof useTrends>; height?: string; children: (data: TrendsResponse) => ReactNode }) {
  const { t } = useT();
  if (query.isPending) {
    return (
      <div role="status" aria-label={t('common.loading')} className={cn('flex items-end gap-2 px-6 pb-6', height)}>
        {[40, 65, 50, 80, 55, 70, 45, 85, 60, 75].map((size, index) => (
          <div key={index} aria-hidden="true" className="flex-1 animate-pulse rounded-t-md bg-surface-muted" style={{ height: `${size}%` }} />
        ))}
      </div>
    );
  }
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} title={t('dashboard.chartError')} />;
  if (query.data.series.every((point) => point.scheduled === 0)) {
    return <EmptyState title={t('dashboard.chartEmpty')} description={t('dashboard.chartEmptyDesc')} icon={<ChartIcon />} />;
  }
  return <>{children(query.data)}</>;
}

function PeriodControl({ value, onChange }: { value: Days; onChange: (value: Days) => void }) {
  const { t, formatNumber } = useT();
  return (
    <div role="radiogroup" aria-label={t('dashboard.periodLabel')} className="inline-flex h-9 items-center rounded-xl bg-surface-muted p-1">
      {DAY_OPTIONS.map((option) => {
        const isSelected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => {
              onChange(option);
            }}
            className={cn(
              'h-7 rounded-lg px-3 text-xs font-semibold tabular-nums transition-colors',
              isSelected ? 'bg-primary text-on-primary shadow-pill' : 'text-ink-muted hover:text-accent',
            )}
          >
            {t('dashboard.periodDays', { days: formatNumber(option) })}
          </button>
        );
      })}
    </div>
  );
}

function TrendCharts() {
  const { t } = useT();
  const [days, setDays] = useState<Days>(14);
  const trends = useTrends(days);
  const legend = SERIES.map((item) => ({ label: t(item.labelKey), className: item.bg }));
  return (
    <div className="grid gap-5 xl:grid-cols-5">
      <Card className="xl:col-span-3">
        <CardHeader
          title={t('dashboard.cleaningsOverTime')}
          description={t('dashboard.cleaningsOverTimeDesc')}
          actions={<PeriodControl value={days} onChange={setDays} />}
        />
        <div className="px-6 pb-2">
          <Legend items={legend} />
        </div>
        <div className="px-4 pb-5">
          <ChartState query={trends}>{(data) => <StackedBarChart series={data.series} title={t('dashboard.cleaningsOverTime')} />}</ChartState>
        </div>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader title={t('dashboard.onTimeRate')} description={t('dashboard.onTimeRateDesc')} />
        <div className="px-4 pt-6 pb-5">
          <ChartState query={trends}>{(data) => <RateChart series={data.series} title={t('dashboard.onTimeRate')} />}</ChartState>
        </div>
      </Card>
    </div>
  );
}

// ---------- By staff ----------

function StaffBreakdownCard({ query }: { query: ReturnType<typeof useTrends> }) {
  const { t, formatNumber } = useT();
  const percent = usePercent();
  const byStaff = new Map<string, { name: string; done: number; total: number }>();
  for (const item of query.data?.today ?? []) {
    const entry = byStaff.get(item.assignedTo.id) ?? { name: item.assignedTo.name, done: 0, total: 0 };
    entry.total += 1;
    if (item.status === 'done' || item.status === 'late') entry.done += 1;
    byStaff.set(item.assignedTo.id, entry);
  }
  const rows = [...byStaff.values()].sort((a, b) => b.done / b.total - a.done / a.total || a.name.localeCompare(b.name));
  return (
    <Card>
      <CardHeader title={t('dashboard.byStaff')} description={t('dashboard.byStaffDesc')} actions={<CardLink to="/staff">{t('dashboard.viewAll')}</CardLink>} />
      {query.isPending ? (
        <div role="status" aria-label={t('common.loading')} className="space-y-4 px-6 pb-6">
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-8 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={t('dashboard.noRoomsToday')} description={t('dashboard.noRoomsTodayDesc')} />
      ) : (
        <ul className="space-y-4 px-6 pb-6">
          {rows.map((row) => (
            <li key={row.name}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate font-medium text-ink">{row.name}</span>
                <span className="shrink-0 text-xs text-ink-muted tabular-nums">
                  {t('dashboard.staffProgress', { done: formatNumber(row.done), total: formatNumber(row.total) })} · {percent(row.done / row.total)}
                </span>
              </div>
              <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-chart-track">
                <div className="h-full rounded-full bg-chart-done" style={{ width: `${(row.done / row.total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------- Overdue now (kept) ----------

function OverdueRow({ item, nowMinutes }: { item: Occurrence; nowMinutes: number }) {
  const { t } = useT();
  const lateBy = nowMinutes - minutesOf(item.schedule.windowEnd);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-ink">
          {item.room.name} <span className="font-normal text-ink-muted">· {t('common.floorN', { floor: item.room.floor })}</span>
        </p>
        <p className="text-xs text-ink-muted tabular-nums">
          <span dir="ltr">{item.schedule.windowStart}–{item.schedule.windowEnd}</span> · {item.assignedTo.name}
        </p>
      </div>
      <Badge tone="danger">{t('dashboard.overdueBy', { duration: formatDuration(lateBy) })}</Badge>
    </li>
  );
}

function OverdueCard({ today, now }: { today: string; now: Date }) {
  const { t } = useT();
  const overdueParams = { from: today, to: today, status: 'overdue' as const, page: 1, pageSize: 5 };
  const overdue = useQuery({ queryKey: queryKeys.overdue(overdueParams), queryFn: () => api.reports.overdue(overdueParams) });
  return (
    <Card>
      <CardHeader
        title={t('dashboard.overdueNow')}
        description={t('dashboard.overdueNowDesc')}
        actions={<CardLink to="/proof-trail?tab=overdue&preset=today">{t('dashboard.viewAll')}</CardLink>}
      />
      {overdue.isPending ? (
        <div role="status" aria-label={t('common.loading')} className="space-y-3 px-6 pb-6">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-10 w-full" />
          ))}
        </div>
      ) : overdue.isError ? (
        <ErrorState error={overdue.error} onRetry={() => void overdue.refetch()} />
      ) : overdue.data.items.length === 0 ? (
        <EmptyState title={t('dashboard.nothingOverdue')} description={t('dashboard.nothingOverdueDesc')} icon={<CheckIcon />} />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {overdue.data.items.map((item) => (
            <OverdueRow key={`${item.schedule.id}-${item.date}`} item={item} nowMinutes={facilityMinutesOfDay(now)} />
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------- Page ----------

export function DashboardPage() {
  const { t } = useT();
  const { state } = useAuth();
  const now = useNow();
  const today = facilityDate(now);
  const trends = useTrends(KPI_DAYS);
  const name = state.status === 'admin' ? (state.profile.name.split(/\s+/)[0] ?? state.profile.name) : t('layout.admin');

  return (
    <>
      <PageHeader eyebrow={t('dashboard.welcome', { name })} title={t('nav.dashboard')} />

      <div className="grid gap-5 xl:grid-cols-2">
        <div className="flex flex-col gap-5">
          <NextDueCard query={trends} today={today} />
          <RoomsTodayCard query={trends} />
        </div>
        <div className="flex flex-col gap-5">
          <TodayProgressCard query={trends} />
          <KpiTiles trends={trends} today={today} />
          <PrintBanner />
        </div>
      </div>

      <div className="mt-5">
        <TrendCharts />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
        <StaffBreakdownCard query={trends} />
        <OverdueCard today={today} now={now} />
        <div className="lg:col-span-2 xl:col-span-1">
          <LiveScanFeed />
        </div>
      </div>
    </>
  );
}
