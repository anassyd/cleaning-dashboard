import { createStaffBodySchema, type StaffItem } from '@cpm/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { ApiError, api, fieldErrorsOf } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { translate, useT } from '../../lib/i18n';
import { passwordIssue } from '../../lib/password';
import { toastError } from '../../lib/toast';

type Errors = Partial<Record<'name' | 'email' | 'password', string>>;

export interface StaffFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Rename this member; add a new one when omitted. */
  member?: StaffItem | undefined;
}

/** Add a staff account (name, email, password) or rename one (D-50). */
export function StaffFormModal({ isOpen, onClose, member }: StaffFormModalProps) {
  // Remount on open so the form starts from the member's current values.
  return isOpen ? <StaffForm key={member?.id ?? 'new'} onClose={onClose} member={member} /> : null;
}

function StaffForm({ onClose, member }: Omit<StaffFormModalProps, 'isOpen'>) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const isEdit = member !== undefined;
  const [name, setName] = useState(member?.name ?? '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  const save = useMutation({
    mutationFn: (input: { kind: 'create'; name: string; email: string; password: string } | { kind: 'update'; id: string; name: string }) =>
      input.kind === 'create'
        ? api.staff.create({ name: input.name, email: input.email, password: input.password })
        : api.staff.update(input.id, { name: input.name }),
    onSuccess: async (saved) => {
      toast.success(translate(isEdit ? 'staff.updated' : 'staff.created', { name: saved.name }));
      await queryClient.invalidateQueries({ queryKey: queryKeys.staff });
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.statusCode === 409) {
        setErrors({ email: translate('staff.emailTaken') });
        toast.error(translate('staff.createError'), { description: translate('staff.emailTaken') });
        return;
      }
      if (error instanceof ApiError && error.statusCode === 503) {
        toast.error(translate('staff.createError'), { description: translate('staff.notConfigured') });
        return;
      }
      if (error instanceof ApiError && error.statusCode === 403) {
        toast.error(translate('staff.updateError'), { description: translate('staff.forbidden') });
        return;
      }
      const fields = fieldErrorsOf(error);
      setErrors({ name: fields.name, email: fields.email, password: fields.password });
      toastError(error, translate(isEdit ? 'staff.updateError' : 'staff.createError'));
    },
  });

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (isEdit) {
      if (trimmed.length < 1 || trimmed.length > 100) {
        setErrors({ name: t('staff.nameError') });
        return;
      }
      if (trimmed === member.name) {
        toast.info(t('common.noChanges'));
        onClose();
        return;
      }
      setErrors({});
      save.mutate({ kind: 'update', id: member.id, name: trimmed });
      return;
    }

    const parsed = createStaffBodySchema.safeParse({ name, email, password });
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'name') next.name ??= t('staff.nameError');
        else if (key === 'email') next.email ??= t('staff.emailError');
        else if (key === 'password') next.password ??= passwordIssue(password) ?? issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate({ kind: 'create', ...parsed.data });
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isEdit ? t('staff.editTitle') : t('staff.addTitle')}
      description={isEdit ? member.email : t('staff.addDesc')}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="staff-form" isLoading={save.isPending}>
            {isEdit ? t('common.saveChanges') : t('staff.create')}
          </Button>
        </>
      }
    >
      <form id="staff-form" noValidate onSubmit={onSubmit} className="space-y-4">
        <TextField
          label={t('staff.name')}
          value={name}
          maxLength={100}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
          }}
          error={errors.name}
          data-autofocus
        />
        {isEdit ? null : (
          <>
            <TextField
              label={t('staff.email')}
              type="email"
              dir="ltr"
              autoComplete="off"
              maxLength={254}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
              error={errors.email}
            />
            <TextField
              label={t('staff.password')}
              type="password"
              dir="ltr"
              autoComplete="new-password"
              maxLength={72}
              hint={t('staff.passwordHint')}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
              error={errors.password}
            />
          </>
        )}
      </form>
    </Modal>
  );
}
