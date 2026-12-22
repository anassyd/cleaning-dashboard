import { createScheduleBodySchema, scheduleShapeIssues, updateScheduleBodySchema, type Frequency, type Schedule, type UpdateScheduleBody } from '@cpm/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { SelectField, Switch, TextField } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { cn } from '../../components/ui/cn';
import { ApiError, api, fieldErrorsOf } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { WEEKDAYS } from '../../lib/dates';
import { toastError } from '../../lib/toast';
import { translate, useT } from '../../lib/i18n';

type FieldName = 'assignedTo' | 'frequency' | 'daysOfWeek' | 'windowStart' | 'windowEnd';
type Errors = Partial<Record<FieldName | 'form', string>>;

function toErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Errors {
  const errors: Errors = {};
  for (const issue of issues) {
    const key = issue.path[0];
    const field: FieldName | 'form' =
      key === 'assignedTo' || key === 'frequency' || key === 'daysOfWeek' || key === 'windowStart' || key === 'windowEnd' ? key : 'form';
    const message =
      field === 'assignedTo' ? translate('schedule.chooseStaff') : field === 'windowEnd' && issue.message.includes('after') ? translate('schedule.endAfterStart') : issue.message;
    errors[field] ??= message;
  }
  return errors;
}

export interface ScheduleDrawerProps {
  roomId: string;
  isOpen: boolean;
  onClose: () => void;
  schedule?: Schedule | undefined;
}

/** Add / edit a schedule (DASHBOARD §3.3). Editing the who/when replaces the schedule (D-12). */
export function ScheduleDrawer(props: ScheduleDrawerProps) {
  return props.isOpen ? <ScheduleForm key={props.schedule?.id ?? 'new'} {...props} /> : null;
}

function ScheduleForm({ roomId, onClose, schedule }: ScheduleDrawerProps) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const isEdit = schedule !== undefined;
  const staff = useQuery({ queryKey: queryKeys.staff, queryFn: () => api.staff.list() });
  const [assignedTo, setAssignedTo] = useState(schedule?.assignedTo.id ?? '');
  const [frequency, setFrequency] = useState<Frequency>(schedule?.frequency ?? 'daily');
  const [days, setDays] = useState<number[]>(schedule?.daysOfWeek ?? []);
  const [windowStart, setWindowStart] = useState(schedule?.windowStart ?? '08:00');
  const [windowEnd, setWindowEnd] = useState(schedule?.windowEnd ?? '09:00');
  const [isActive, setIsActive] = useState(schedule?.isActive ?? true);
  const [errors, setErrors] = useState<Errors>({});

  const save = useMutation({
    mutationFn: (input: { kind: 'create'; body: Parameters<typeof api.schedules.create>[1] } | { kind: 'update'; id: string; body: UpdateScheduleBody }) =>
      input.kind === 'create' ? api.schedules.create(roomId, input.body) : api.schedules.update(input.id, input.body),
    onSuccess: async (saved) => {
      const replaced = isEdit && saved.id !== schedule.id;
      toast.success(translate(isEdit ? 'schedule.updated' : 'schedule.added'), {
        description: replaced ? translate('schedule.replacedDesc') : `${saved.windowStart}–${saved.windowEnd} · ${saved.assignedTo.name}`,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'ASSIGNEE_NOT_STAFF') setErrors({ assignedTo: error.message });
      else setErrors(fieldErrorsOf(error));
      toastError(error, translate(isEdit ? 'schedule.updateError' : 'schedule.addError'));
    },
  });

  function toggleDay(day: number) {
    setDays((current) => (current.includes(day) ? current.filter((value) => value !== day) : [...current, day].sort((a, b) => a - b)));
  }

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const daysOfWeek = frequency === 'weekly' ? days : null;
    if (!isEdit) {
      const parsed = createScheduleBodySchema.safeParse({ assignedTo, frequency, daysOfWeek, windowStart, windowEnd });
      if (!parsed.success) {
        setErrors(toErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      save.mutate({ kind: 'create', body: parsed.data });
      return;
    }

    const shapeIssues = scheduleShapeIssues({ frequency, daysOfWeek, windowStart, windowEnd });
    if (!assignedTo) shapeIssues.push({ path: 'assignedTo', message: 'required' });
    if (shapeIssues.length > 0) {
      setErrors(toErrors(shapeIssues.map((issue) => ({ path: [issue.path], message: issue.message }))));
      return;
    }
    const patch: UpdateScheduleBody = {};
    if (assignedTo !== schedule.assignedTo.id) patch.assignedTo = assignedTo;
    if (frequency !== schedule.frequency) patch.frequency = frequency;
    // Switching to daily clears the days server-side; weekly days are sent when they change.
    if (frequency === 'weekly' && JSON.stringify(days) !== JSON.stringify(schedule.daysOfWeek ?? [])) patch.daysOfWeek = days;
    if (windowStart !== schedule.windowStart) patch.windowStart = windowStart;
    if (windowEnd !== schedule.windowEnd) patch.windowEnd = windowEnd;
    if (isActive !== schedule.isActive) patch.isActive = isActive;
    if (Object.keys(patch).length === 0) {
      toast.info(translate('common.noChanges'));
      onClose();
      return;
    }
    const parsed = updateScheduleBodySchema.safeParse(patch);
    if (!parsed.success) {
      setErrors(toErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate({ kind: 'update', id: schedule.id, body: parsed.data });
  }

  const staffItems = staff.data?.items ?? [];

  return (
    <Modal
      isOpen
      variant="drawer"
      onClose={onClose}
      title={isEdit ? t('schedule.editTitle') : t('schedule.addTitle')}
      description={isEdit ? t('schedule.editDesc') : t('schedule.addDesc')}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="schedule-form" isLoading={save.isPending}>
            {isEdit ? t('common.saveChanges') : t('schedule.addTitle')}
          </Button>
        </>
      }
    >
      <form id="schedule-form" noValidate onSubmit={onSubmit} className="space-y-5">
        <SelectField
          label={t('schedule.assigned')}
          value={assignedTo}
          onChange={(event) => {
            setAssignedTo(event.target.value);
          }}
          error={errors.assignedTo}
          disabled={staff.isPending}
          hint={staff.isError ? t('schedule.staffLoadError') : staff.isSuccess && staffItems.length === 0 ? t('schedule.noStaff') : undefined}
          data-autofocus
        >
          <option value="">{staff.isPending ? t('schedule.loadingStaff') : t('schedule.choosePlaceholder')}</option>
          {staffItems.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name} · {person.email}
            </option>
          ))}
        </SelectField>
        {staff.isError ? (
          <Button variant="outline" size="sm" onClick={() => void staff.refetch()}>
            {t('schedule.retryStaff')}
          </Button>
        ) : null}

        <fieldset>
          <legend className="text-xs font-medium text-ink">{t('schedule.frequency')}</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {(['daily', 'weekly'] as const).map((value) => (
              <label
                key={value}
                className={cn(
                  'flex cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-sm font-semibold transition-colors has-focus-visible:ring-3 has-focus-visible:ring-accent-soft',
                  frequency === value ? 'border-primary bg-primary text-on-primary' : 'border-line text-ink-muted hover:bg-surface-muted',
                )}
              >
                <input
                  type="radio"
                  name="frequency"
                  value={value}
                  checked={frequency === value}
                  onChange={() => {
                    setFrequency(value);
                  }}
                  className="sr-only"
                />
                {t(value === 'weekly' ? 'freq.weekly' : 'freq.daily')}
              </label>
            ))}
          </div>
        </fieldset>

        {frequency === 'weekly' ? (
          <fieldset>
            <legend className="text-xs font-medium text-ink">{t('schedule.days')}</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day) => {
                const isChecked = days.includes(day.value);
                return (
                  <label
                    key={day.value}
                    className={cn(
                      'flex h-9 min-w-12 px-2 cursor-pointer items-center justify-center rounded-lg border text-xs font-semibold transition-colors has-focus-visible:ring-3 has-focus-visible:ring-accent-soft',
                      isChecked ? 'border-accent bg-accent text-on-primary' : 'border-line text-ink-muted hover:bg-surface-muted',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {
                        toggleDay(day.value);
                      }}
                      className="sr-only"
                    />
                    {t(day.shortKey)}
                  </label>
                );
              })}
            </div>
            {errors.daysOfWeek ? (
              <p role="alert" className="mt-1.5 text-xs font-medium text-danger-ink">
                {t('schedule.chooseDay')}
              </p>
            ) : null}
          </fieldset>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('schedule.windowStart')}
            type="time"
            step={900}
            value={windowStart}
            onChange={(event) => {
              setWindowStart(event.target.value);
            }}
            error={errors.windowStart}
          />
          <TextField
            label={t('schedule.windowEnd')}
            type="time"
            step={900}
            value={windowEnd}
            onChange={(event) => {
              setWindowEnd(event.target.value);
            }}
            error={errors.windowEnd}
          />
        </div>
        <p className="text-xs text-ink-muted">{t('schedule.timesNote')}</p>

        {isEdit ? <Switch checked={isActive} onChange={setIsActive} label={isActive ? t('common.active') : t('common.inactive')} /> : null}
        {errors.form ? (
          <p role="alert" className="text-xs font-medium text-danger-ink">
            {errors.form}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
