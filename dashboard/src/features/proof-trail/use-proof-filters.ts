import { useSearchParams } from 'react-router';
import { translate } from '../../lib/i18n';
import { daysBetweenInclusive, facilityDate, MAX_REPORT_DAYS, presetRange, type PeriodPreset } from '../../lib/dates';

export type ProofTab = 'scans' | 'audit' | 'overdue';
const TABS: readonly ProofTab[] = ['scans', 'audit', 'overdue'];
const PRESETS: readonly PeriodPreset[] = ['today', '7d', 'month', 'custom'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ProofFilters {
  tab: ProofTab;
  roomId: string | undefined;
  userId: string | undefined;
  preset: PeriodPreset;
  from: string;
  to: string;
  page: number;
  /** Why the period can't be queried, or null when it is valid. */
  rangeError: string | null;
}

export type FilterPatch = Partial<Pick<ProofFilters, 'tab' | 'roomId' | 'userId' | 'preset' | 'from' | 'to' | 'page'>>;

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.find((item) => item === value) ?? fallback;
}

/** Proof Trail filters, kept in the URL query string so views can be shared and reloaded (DASHBOARD §3.5). */
export function useProofFilters(): { filters: ProofFilters; update: (patch: FilterPatch) => void } {
  const [params, setParams] = useSearchParams();
  const today = facilityDate();
  const preset = pick(params.get('preset'), PRESETS, '7d');
  const roomParam = params.get('roomId');
  const userParam = params.get('userId');

  let from: string;
  let to: string;
  if (preset === 'custom') {
    const fallback = presetRange('7d', today);
    const fromParam = params.get('from');
    const toParam = params.get('to');
    from = fromParam && DATE.test(fromParam) ? fromParam : fallback.from;
    to = toParam && DATE.test(toParam) ? toParam : fallback.to;
  } else {
    ({ from, to } = presetRange(preset, today));
  }

  let rangeError: string | null = null;
  if (to < from) rangeError = translate('proof.endBeforeStart');
  else if (daysBetweenInclusive(from, to) > MAX_REPORT_DAYS) rangeError = translate('proof.maxDays', { days: MAX_REPORT_DAYS });

  const pageNumber = Number(params.get('page') ?? '1');
  const filters: ProofFilters = {
    tab: pick(params.get('tab'), TABS, 'scans'),
    roomId: roomParam && UUID.test(roomParam) ? roomParam : undefined,
    userId: userParam && UUID.test(userParam) ? userParam : undefined,
    preset,
    from,
    to,
    page: Number.isInteger(pageNumber) && pageNumber >= 1 ? pageNumber : 1,
    rangeError,
  };

  function update(patch: FilterPatch) {
    const next = new URLSearchParams(params);
    const set = (key: string, value: string | number | undefined) => {
      if (value === undefined || value === '') next.delete(key);
      else next.set(key, String(value));
    };
    if ('tab' in patch) set('tab', patch.tab);
    if ('roomId' in patch) set('roomId', patch.roomId);
    if ('userId' in patch) set('userId', patch.userId);
    if ('preset' in patch) {
      set('preset', patch.preset);
      if (patch.preset === 'custom') {
        set('from', patch.from ?? from);
        set('to', patch.to ?? to);
      } else {
        next.delete('from');
        next.delete('to');
      }
    } else {
      if ('from' in patch) set('from', patch.from);
      if ('to' in patch) set('to', patch.to);
    }
    // Any filter change starts again from the first page.
    set('page', 'page' in patch && patch.page !== undefined && patch.page > 1 ? patch.page : undefined);
    setParams(next, { replace: true });
  }

  return { filters, update };
}
