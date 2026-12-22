import type { TrendPoint } from '@cpm/shared';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { cn } from '../../components/ui/cn';
import { useT, type MessageKey } from '../../lib/i18n';

/*
 * Hand-made SVG charts (no chart dependency). Colours come from the theme tokens
 * (--color-chart-done / -late / -missed), validated for light and dark surfaces.
 * Time runs left to right in both languages: the plot is wrapped in dir="ltr", while titles,
 * legends and tooltips use logical classes. Each chart ships a screen-reader data table.
 */

export type SeriesKey = 'done' | 'late' | 'missed';

export const SERIES: readonly { key: SeriesKey; labelKey: MessageKey; fill: string; bg: string }[] = [
  { key: 'done', labelKey: 'chart.done', fill: 'fill-chart-done', bg: 'bg-chart-done' },
  { key: 'late', labelKey: 'chart.late', fill: 'fill-chart-late', bg: 'bg-chart-late' },
  { key: 'missed', labelKey: 'chart.missed', fill: 'fill-chart-missed', bg: 'bg-chart-missed' },
];

/** Width of an element, kept in sync with ResizeObserver (falls back to a fixed width in tests). */
function useWidth(fallback: number): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next && next > 0) setWidth(Math.round(next));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [ref, width];
}

export function useDayFormatter(): (date: string) => string {
  const { locale } = useT();
  return useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return (date: string) => format.format(new Date(`${date}T00:00:00Z`));
  }, [locale]);
}

export function usePercent(): (value: number) => string {
  const { locale } = useT();
  return useMemo(() => {
    const format = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
    return (value: number) => format.format(value);
  }, [locale]);
}

/** A "nice" upper bound for a count axis: 1, 2, 5 × 10^n. */
function niceMax(value: number): number {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * power >= value) return step * power;
  }
  return 10 * power;
}

/** A bar with 4px rounded top corners, anchored square on the baseline. */
function roundedTop(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height);
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
}

export function Legend({ items }: { items: readonly { label: string; className: string }[] }) {
  const { t } = useT();
  return (
    <ul aria-label={t('chart.legend')} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('size-2.5 rounded-[3px]', item.className)} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  // Keep the tooltip inside the plot: anchor it on the hovered x, clamped to the edges.
  const clamped = Math.min(Math.max(x, 80), Math.max(width - 80, 80));
  return (
    <div
      role="presentation"
      className="pointer-events-none absolute top-0 z-10 w-40 -translate-x-1/2 rounded-xl border border-glass-edge bg-panel px-3 py-2 text-xs shadow-overlay"
      style={{ left: clamped }}
    >
      {children}
    </div>
  );
}

function TooltipRow({ swatch, label, value }: { swatch?: string; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="inline-flex items-center gap-1.5 text-ink-muted">
        {swatch ? <span aria-hidden="true" className={cn('size-2 rounded-[2px]', swatch)} /> : null}
        {label}
      </span>
      <span className="font-medium text-ink tabular-nums">{value}</span>
    </div>
  );
}

/** Visually hidden table view of a chart (identity is never colour alone). */
function DataTable({ title, columns, rows }: { title: string; columns: string[]; rows: (string | number)[][] }) {
  const { t } = useT();
  return (
    <table className="sr-only">
      <caption>{t('chart.dataTable', { title })}</caption>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, cellIndex) => (cellIndex === 0 ? <th key={cellIndex} scope="row">{cell}</th> : <td key={cellIndex}>{cell}</td>))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const PLOT_HEIGHT = 240;
const MARGIN = { top: 12, right: 8, bottom: 28, left: 36 };

function labelStep(count: number, plotWidth: number): number {
  return Math.max(1, Math.ceil(count / Math.max(1, Math.floor(plotWidth / 56))));
}

/** Every step-th day is labelled, plus the last one; a regular label too close to the last is dropped. */
function hasLabel(index: number, count: number, step: number): boolean {
  if (index === count - 1) return true;
  return index % step === 0 && count - 1 - index >= step;
}

function indexFromPointer(event: PointerEvent<SVGSVGElement>, count: number, plotWidth: number): number {
  const box = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - box.left - MARGIN.left;
  return Math.min(count - 1, Math.max(0, Math.floor((x / plotWidth) * count)));
}

/** "Cleanings over time": done / late / missed stacked per day. */
export function StackedBarChart({ series, title }: { series: readonly TrendPoint[]; title: string }) {
  const { t, formatNumber } = useT();
  const formatDay = useDayFormatter();
  const [ref, width] = useWidth(640);
  const [active, setActive] = useState<number | null>(null);

  const plotWidth = Math.max(10, width - MARGIN.left - MARGIN.right);
  const plotHeight = PLOT_HEIGHT - MARGIN.top - MARGIN.bottom;
  const max = niceMax(Math.max(0, ...series.map((point) => point.done + point.late + point.missed)));
  const band = plotWidth / Math.max(1, series.length);
  const barWidth = Math.max(3, Math.min(28, band * 0.62));
  const ticks = [0, max / 2, max];
  const step = labelStep(series.length, plotWidth);
  const y = (value: number) => MARGIN.top + plotHeight - (value / max) * plotHeight;
  const activePoint = active === null ? undefined : series[active];

  return (
    <div>
      <div ref={ref} dir="ltr" className="relative">
        <svg
          role="img"
          aria-label={title}
          width="100%"
          height={PLOT_HEIGHT}
          viewBox={`0 0 ${width} ${PLOT_HEIGHT}`}
          className="block touch-none select-none"
          onPointerMove={(event) => {
            setActive(indexFromPointer(event, series.length, plotWidth));
          }}
          onPointerLeave={() => {
            setActive(null);
          }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} className="stroke-chart-grid" strokeWidth={1} />
              <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-ink-muted text-[11px] tabular-nums">
                {formatNumber(tick)}
              </text>
            </g>
          ))}
          {series.map((point, index) => {
            const x = MARGIN.left + band * index + (band - barWidth) / 2;
            const isDimmed = active !== null && active !== index;
            let base = 0;
            const segments = SERIES.filter((item) => point[item.key] > 0);
            return (
              <g key={point.date} opacity={isDimmed ? 0.45 : 1}>
                {active === index ? (
                  <rect x={MARGIN.left + band * index} y={MARGIN.top} width={band} height={plotHeight} className="fill-accent-soft" />
                ) : null}
                {segments.map((item, segmentIndex) => {
                  const value = point[item.key];
                  const top = y(base + value);
                  const bottom = y(base);
                  base += value;
                  // 2px surface gap between stacked segments.
                  const height = Math.max(0, bottom - top - (segmentIndex > 0 ? 2 : 0));
                  const isTop = segmentIndex === segments.length - 1;
                  return isTop ? (
                    <path key={item.key} d={roundedTop(x, top, barWidth, height, 4)} className={item.fill} />
                  ) : (
                    <rect key={item.key} x={x} y={top} width={barWidth} height={height} className={item.fill} />
                  );
                })}
                {hasLabel(index, series.length, step) ? (
                  <text x={x + barWidth / 2} y={PLOT_HEIGHT - 8} textAnchor="middle" className="fill-ink-muted text-[11px]">
                    {formatDay(point.date)}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        {activePoint && active !== null ? (
          <Tooltip x={MARGIN.left + band * active + band / 2} width={width}>
            <p className="mb-1 font-medium text-ink">{formatDay(activePoint.date)}</p>
            {SERIES.map((item) => (
              <TooltipRow key={item.key} swatch={item.bg} label={t(item.labelKey)} value={formatNumber(activePoint[item.key])} />
            ))}
            <TooltipRow label={t('chart.scheduled')} value={formatNumber(activePoint.scheduled)} />
          </Tooltip>
        ) : null}
      </div>
      <DataTable
        title={title}
        columns={[t('chart.date'), ...SERIES.map((item) => t(item.labelKey)), t('chart.scheduled')]}
        rows={series.map((point) => [formatDay(point.date), point.done, point.late, point.missed, point.scheduled])}
      />
    </div>
  );
}

/** On-time rate per day (0–100 %), a 2px line over a light area. Days with nothing closed are gaps. */
export function RateChart({ series, title }: { series: readonly TrendPoint[]; title: string }) {
  const { t } = useT();
  const formatDay = useDayFormatter();
  const percent = usePercent();
  const [ref, width] = useWidth(420);
  const [active, setActive] = useState<number | null>(null);

  const plotWidth = Math.max(10, width - MARGIN.left - MARGIN.right);
  const plotHeight = PLOT_HEIGHT - MARGIN.top - MARGIN.bottom;
  const band = plotWidth / Math.max(1, series.length);
  const x = (index: number) => MARGIN.left + band * index + band / 2;
  const y = (value: number) => MARGIN.top + plotHeight - value * plotHeight;
  const step = labelStep(series.length, plotWidth);

  // Split into runs of consecutive non-null values, so gaps stay visible.
  const runs: { index: number; value: number }[][] = [];
  let run: { index: number; value: number }[] = [];
  series.forEach((point, index) => {
    if (point.onTimeRate === null) {
      if (run.length) runs.push(run);
      run = [];
    } else {
      run.push({ index, value: point.onTimeRate });
    }
  });
  if (run.length) runs.push(run);

  const activePoint = active === null ? undefined : series[active];

  return (
    <div>
      <div ref={ref} dir="ltr" className="relative">
        <svg
          role="img"
          aria-label={title}
          width="100%"
          height={PLOT_HEIGHT}
          viewBox={`0 0 ${width} ${PLOT_HEIGHT}`}
          className="block touch-none select-none"
          onPointerMove={(event) => {
            setActive(indexFromPointer(event, series.length, plotWidth));
          }}
          onPointerLeave={() => {
            setActive(null);
          }}
        >
          {[0, 0.5, 1].map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} className="stroke-chart-grid" strokeWidth={1} />
              <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-ink-muted text-[11px] tabular-nums">
                {percent(tick)}
              </text>
            </g>
          ))}
          {runs.map((points) => {
            const first = points[0];
            const last = points[points.length - 1];
            if (!first || !last) return null;
            const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(point.index)},${y(point.value)}`).join(' ');
            const area = `${line} L${x(last.index)},${y(0)} L${x(first.index)},${y(0)} Z`;
            return (
              <g key={first.index}>
                <path d={area} className="fill-chart-done" opacity={0.12} />
                <path d={line} fill="none" className="stroke-chart-done" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {points.length === 1 ? <circle cx={x(first.index)} cy={y(first.value)} r={3} className="fill-chart-done" /> : null}
              </g>
            );
          })}
          {series.map((point, index) =>
            hasLabel(index, series.length, step) ? (
              <text key={point.date} x={x(index)} y={PLOT_HEIGHT - 8} textAnchor="middle" className="fill-ink-muted text-[11px]">
                {formatDay(point.date)}
              </text>
            ) : null,
          )}
          {activePoint && active !== null ? (
            <g>
              <line x1={x(active)} x2={x(active)} y1={MARGIN.top} y2={MARGIN.top + plotHeight} className="stroke-ink-muted" strokeWidth={1} strokeDasharray="3 3" />
              {activePoint.onTimeRate !== null ? (
                <circle cx={x(active)} cy={y(activePoint.onTimeRate)} r={4.5} className="fill-chart-done stroke-panel" strokeWidth={2} />
              ) : null}
            </g>
          ) : null}
        </svg>
        {activePoint && active !== null ? (
          <Tooltip x={x(active)} width={width}>
            <p className="mb-1 font-medium text-ink">{formatDay(activePoint.date)}</p>
            <TooltipRow
              swatch="bg-chart-done"
              label={t('dashboard.onTimeRate')}
              value={activePoint.onTimeRate === null ? '—' : percent(activePoint.onTimeRate)}
            />
          </Tooltip>
        ) : null}
      </div>
      <DataTable
        title={title}
        columns={[t('chart.date'), t('dashboard.onTimeRate')]}
        rows={series.map((point) => [formatDay(point.date), point.onTimeRate === null ? '—' : percent(point.onTimeRate)])}
      />
    </div>
  );
}

/** A tiny trend line for a KPI tile: no axes, the last point marked. */
export function Sparkline({ values, label }: { values: readonly (number | null)[]; label: string }) {
  const width = 120;
  const height = 36;
  const numbers = values.filter((value): value is number => value !== null);
  if (numbers.length < 2) return null;
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const span = max - min || 1;
  const x = (index: number) => 2 + (index / Math.max(1, values.length - 1)) * (width - 4);
  const y = (value: number) => 3 + (1 - (value - min) / span) * (height - 6);
  let path = '';
  let isDrawing = false;
  values.forEach((value, index) => {
    if (value === null) {
      isDrawing = false;
      return;
    }
    path += `${isDrawing ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)} `;
    isDrawing = true;
  });
  const lastIndex = values.length - 1 - [...values].reverse().findIndex((value) => value !== null);
  const lastValue = values[lastIndex];
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="block overflow-visible">
      <path d={path} fill="none" className="stroke-chart-done" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {typeof lastValue === 'number' ? <circle cx={x(lastIndex)} cy={y(lastValue)} r={3} className="fill-chart-done" /> : null}
    </svg>
  );
}
