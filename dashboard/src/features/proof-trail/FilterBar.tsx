import { useQuery } from '@tanstack/react-query';
import { TextField, ToolbarSelect } from '../../components/ui/Field';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { PERIOD_PRESETS, type PeriodPreset } from '../../lib/dates';
import type { FilterPatch, ProofFilters } from './use-proof-filters';
import { useT } from '../../lib/i18n';

/** Room · Staff · Period, shared by every Proof Trail tab. */
export function FilterBar({ filters, onChange }: { filters: ProofFilters; onChange: (patch: FilterPatch) => void }) {
  const { t, locale } = useT();
  const rooms = useQuery({ queryKey: queryKeys.roomsAll(true), queryFn: () => api.rooms.all(true) });
  const staff = useQuery({ queryKey: queryKeys.staff, queryFn: () => api.staff.list() });
  const roomOptions = [...(rooms.data ?? [])].sort((a, b) => a.floor - b.floor || a.name.localeCompare(b.name, locale));

  return (
    <div className="flex flex-wrap items-end gap-3">
      <ToolbarSelect
        label={t('filter.room')}
        value={filters.roomId ?? ''}
        disabled={rooms.isPending}
        onChange={(event) => {
          onChange({ roomId: event.target.value || undefined });
        }}
        className="min-w-44"
      >
        <option value="">{rooms.isError ? t('filter.roomsUnavailable') : t('filter.allRooms')}</option>
        {roomOptions.map((room) => (
          <option key={room.id} value={room.id}>
            {room.name} · {t('filter.floorShort', { floor: room.floor })}
            {room.isActive ? '' : t('filter.inactiveSuffix')}
          </option>
        ))}
      </ToolbarSelect>
      <ToolbarSelect
        label={t('filter.staff')}
        value={filters.userId ?? ''}
        disabled={staff.isPending}
        onChange={(event) => {
          onChange({ userId: event.target.value || undefined });
        }}
        className="min-w-44"
      >
        <option value="">{staff.isError ? t('filter.staffUnavailable') : t('filter.allStaff')}</option>
        {(staff.data?.items ?? []).map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </ToolbarSelect>
      <ToolbarSelect
        label={t('filter.period')}
        value={filters.preset}
        onChange={(event) => {
          const preset = PERIOD_PRESETS.find((item) => item.value === event.target.value)?.value;
          if (preset) onChange({ preset: preset satisfies PeriodPreset });
        }}
      >
        {PERIOD_PRESETS.map((preset) => (
          <option key={preset.value} value={preset.value}>
            {t(preset.labelKey)}
          </option>
        ))}
      </ToolbarSelect>
      {filters.preset === 'custom' ? (
        <>
          <TextField
            label={t('filter.from')}
            type="date"
            value={filters.from}
            max={filters.to}
            containerClassName="w-40"
            className="h-9"
            onChange={(event) => {
              if (event.target.value) onChange({ from: event.target.value });
            }}
          />
          <TextField
            label={t('filter.to')}
            type="date"
            value={filters.to}
            min={filters.from}
            containerClassName="w-40"
            className="h-9"
            onChange={(event) => {
              if (event.target.value) onChange({ to: event.target.value });
            }}
          />
        </>
      ) : (
        <p dir="ltr" className="pb-2 text-xs text-ink-muted">
          {filters.from === filters.to ? filters.from : `${filters.from} – ${filters.to}`}
        </p>
      )}
    </div>
  );
}
