/**
 * Facility time helpers. The facility time zone is owned by the database (D-13, `Africa/Cairo`);
 * the API takes and returns facility dates, so the dashboard shows times in the same zone.
 */
import { intlLocale, translate, type MessageKey } from './i18n';

export const FACILITY_TIMEZONE = 'Africa/Cairo';
export const MAX_REPORT_DAYS = 93;

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: FACILITY_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** `YYYY-MM-DD` of an instant in the facility time zone. */
export function facilityDate(instant: Date = new Date()): string {
  return dateFormatter.format(instant);
}

/** Minutes since midnight of an instant in the facility time zone. */
export function facilityMinutesOfDay(instant: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: FACILITY_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

/** `HH:mm` → minutes since midnight. */
export function minutesOf(time: string): number {
  const [hours = '0', minutes = '0'] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
}

/** Adds whole days to a `YYYY-MM-DD` date (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Inclusive number of days between two `YYYY-MM-DD` dates. */
export function daysBetweenInclusive(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export type PeriodPreset = 'today' | '7d' | 'month' | 'custom';

export const PERIOD_PRESETS: readonly { value: PeriodPreset; labelKey: MessageKey }[] = [
  { value: 'today', labelKey: 'period.today' },
  { value: '7d', labelKey: 'period.7d' },
  { value: 'month', labelKey: 'period.month' },
  { value: 'custom', labelKey: 'period.custom' },
];

/** The date range of a preset, in facility dates. */
export function presetRange(preset: Exclude<PeriodPreset, 'custom'>, today: string = facilityDate()): { from: string; to: string } {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: addDays(today, -6), to: today };
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
  }
}

// Display formatters follow the active language (cached per locale).
const displayFormatters = new Map<string, Intl.DateTimeFormat>();
function displayFormatter(kind: 'dateTime' | 'time' | 'longDate'): Intl.DateTimeFormat {
  const locale = intlLocale();
  const key = `${kind}|${locale}`;
  let formatter = displayFormatters.get(key);
  if (!formatter) {
    const options: Intl.DateTimeFormatOptions =
      kind === 'dateTime'
        ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
        : kind === 'time'
          ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
          : { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
    formatter = new Intl.DateTimeFormat(locale, { timeZone: FACILITY_TIMEZONE, ...options });
    displayFormatters.set(key, formatter);
  }
  return formatter;
}

/** "24 Dec, 08:15" in the facility time zone. */
export function formatDateTime(iso: string): string {
  return displayFormatter('dateTime').format(new Date(iso));
}

/** "08:15" in the facility time zone. */
export function formatTime(iso: string): string {
  return displayFormatter('time').format(new Date(iso));
}

/** "Thu, 24 Dec 2026" for a facility date. */
export function formatLongDate(date: string): string {
  return displayFormatter('longDate').format(new Date(`${date}T12:00:00Z`));
}

/** "1h 42m" / "35m". */
export function formatDuration(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours > 0 ? translate('duration.hm', { h: hours, m: rest }) : translate('duration.m', { m: rest });
}

export const WEEKDAYS: readonly { value: number; shortKey: MessageKey }[] = [
  { value: 1, shortKey: 'day.1' },
  { value: 2, shortKey: 'day.2' },
  { value: 3, shortKey: 'day.3' },
  { value: 4, shortKey: 'day.4' },
  { value: 5, shortKey: 'day.5' },
  { value: 6, shortKey: 'day.6' },
  { value: 7, shortKey: 'day.7' },
];
