import { useState, type SubmitEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { TextField } from '../../components/ui/Field';
import { supabase } from '../../lib/supabase';
import { useAuth } from './auth-context';
import { FullPageSpinner } from './RequireAdmin';
import { useT } from '../../lib/i18n';
import { passwordIssue } from '../../lib/password';

/**
 * Landing page of the password-reset email, for any role (D-07). supabase-js reads the recovery
 * session from the link; the new password follows the shared policy (D-09).
 */
export function ResetPasswordPage() {
  const { t } = useT();
  const { state } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirmation?: string }>({});
  const [isSaving, setIsSaving] = useState(false);
  const [isDone, setIsDone] = useState(false);

  if (state.status !== 'recovery') return <FullPageSpinner />;

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: typeof errors = {};
    const issue = passwordIssue(password);
    if (issue) next.password = issue;
    if (password !== confirmation) next.confirmation = t('reset.mismatch');
    setErrors(next);
    if (next.password || next.confirmation) return;
    setIsSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setIsSaving(false);
    if (error) {
      toast.error(t('reset.failed'));
      return;
    }
    toast.success(t('reset.success'));
    setIsDone(true);
    await supabase.auth.signOut({ scope: 'local' });
  }

  return (
    <main className="flex min-h-screen items-start justify-center px-6 pt-[16vh]">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{t('reset.title')}</h1>
        {isDone ? (
          <p role="status" className="mt-3 text-sm text-ink-muted">
            {t('reset.done')}
          </p>
        ) : !state.session ? (
          <p role="alert" className="mt-3 text-sm text-ink-muted">
            {t('reset.invalidLink')}
          </p>
        ) : (
          <form noValidate onSubmit={onSubmit} className="mt-5 space-y-4">
            <TextField
              label={t('reset.newPassword')}
              type="password"
              autoComplete="new-password"
              hint={t('staff.passwordHint')}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
              error={errors.password}
            />
            <TextField
              label={t('reset.confirm')}
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => {
                setConfirmation(event.target.value);
              }}
              error={errors.confirmation}
            />
            <Button type="submit" className="w-full" isLoading={isSaving}>
              {t('reset.submit')}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
