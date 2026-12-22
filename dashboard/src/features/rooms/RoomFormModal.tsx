import { createRoomBodySchema, updateRoomBodySchema } from '@cpm/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { SelectField, Switch, TextField } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { ApiError, api, fieldErrorsOf, type DashboardRoom, type RoomPriority } from '../../lib/api';
import type { RoomInput, RoomPatch } from '../../lib/api/endpoints';
import { queryKeys } from '../../lib/api/query-keys';
import { ROOM_PRIORITIES } from '../../lib/api/schemas';
import { toastError } from '../../lib/toast';
import { translate, useT } from '../../lib/i18n';

type Errors = Partial<Record<'name' | 'floor' | 'priority' | 'form', string>>;

function issuesToErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Errors {
  const errors: Errors = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (key === 'name') errors.name ??= translate('roomForm.nameError');
    else if (key === 'floor') errors.floor ??= translate('roomForm.floorError');
    else if (key === 'priority') errors.priority ??= issue.message;
    else errors.form ??= issue.message;
  }
  return errors;
}

export interface RoomFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Edit this room; create a new one when omitted. */
  room?: DashboardRoom | undefined;
  onSaved?: (room: DashboardRoom) => void;
}

/** Create / edit a room (DASHBOARD §3.2). Validated with the shared schemas; 409 is shown on the name. */
export function RoomFormModal({ isOpen, onClose, room, onSaved }: RoomFormModalProps) {
  // Remount on open so the form starts from the room's current values.
  return isOpen ? <RoomForm key={room?.id ?? 'new'} onClose={onClose} room={room} onSaved={onSaved} /> : null;
}

function RoomForm({ onClose, room, onSaved }: Omit<RoomFormModalProps, 'isOpen'>) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const isEdit = room !== undefined;
  const [name, setName] = useState(room?.name ?? '');
  const [floor, setFloor] = useState(room ? String(room.floor) : '');
  const [isActive, setIsActive] = useState(room?.isActive ?? true);
  const [priority, setPriority] = useState<RoomPriority>(room?.priority ?? 'medium');
  const [errors, setErrors] = useState<Errors>({});

  const save = useMutation({
    mutationFn: (payload: { kind: 'create'; body: RoomInput } | { kind: 'update'; id: string; body: RoomPatch }) =>
      payload.kind === 'create' ? api.rooms.create(payload.body) : api.rooms.update(payload.id, payload.body),
    onSuccess: async (saved) => {
      toast.success(translate(isEdit ? 'roomForm.updated' : 'roomForm.created', { name: saved.name }), {
        description: isEdit ? undefined : translate('roomForm.createdDesc'),
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.rooms });
      onSaved?.(saved);
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'ROOM_NAME_TAKEN') {
        setErrors({ name: translate('roomForm.nameTaken') });
      } else {
        const fields = fieldErrorsOf(error);
        setErrors({ name: fields.name, floor: fields.floor, priority: fields.priority });
      }
      toastError(error, translate(isEdit ? 'roomForm.updateError' : 'roomForm.createError'));
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const floorNumber = floor.trim() === '' ? Number.NaN : Number(floor);

    if (!isEdit) {
      const parsed = createRoomBodySchema.safeParse({ name, floor: floorNumber, isActive, priority });
      if (!parsed.success) {
        setErrors(issuesToErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      save.mutate({ kind: 'create', body: parsed.data });
      return;
    }

    const patch: RoomPatch = {};
    if (name.trim() !== room.name) patch.name = name;
    if (floorNumber !== room.floor) patch.floor = floorNumber;
    if (isActive !== room.isActive) patch.isActive = isActive;
    if (priority !== room.priority) patch.priority = priority;
    if (Object.keys(patch).length === 0) {
      toast.info(translate('common.noChanges'));
      onClose();
      return;
    }
    const parsed = updateRoomBodySchema.safeParse(patch);
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate({ kind: 'update', id: room.id, body: parsed.data });
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isEdit ? t('roomForm.editTitle') : t('roomForm.newTitle')}
      description={isEdit ? undefined : t('roomForm.newDesc')}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="room-form" isLoading={save.isPending}>
            {isEdit ? t('common.saveChanges') : t('roomForm.create')}
          </Button>
        </>
      }
    >
      <form id="room-form" noValidate onSubmit={onSubmit} className="space-y-4">
        <TextField
          label={t('roomForm.name')}
          value={name}
          maxLength={100}
          onChange={(event) => {
            setName(event.target.value);
          }}
          error={errors.name}
          placeholder={t('roomForm.namePlaceholder')}
          data-autofocus
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('roomForm.floor')}
            type="number"
            inputMode="numeric"
            min={-5}
            max={200}
            step={1}
            value={floor}
            onChange={(event) => {
              setFloor(event.target.value);
            }}
            error={errors.floor}
            placeholder="1"
          />
            <SelectField
              label={t('roomForm.priority')}
              value={priority}
              onChange={(event) => {
                const value = ROOM_PRIORITIES.find((item) => item === event.target.value);
                if (value) setPriority(value);
              }}
              error={errors.priority}
            >
              <option value="high">{t('priority.high')}</option>
              <option value="medium">{t('priority.medium')}</option>
              <option value="low">{t('priority.low')}</option>
            </SelectField>
        </div>
        <Switch checked={isActive} onChange={setIsActive} label={isActive ? t('roomForm.activeHint') : t('roomForm.inactiveHint')} />
        {errors.form ? (
          <p role="alert" className="text-xs font-medium text-danger-ink">
            {errors.form}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
