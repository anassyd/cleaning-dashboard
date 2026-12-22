import { loginBodySchema } from '@cpm/shared';
import { useState, type SubmitEvent } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { AlertIcon, CheckIcon } from '../../components/ui/icons';
import { useAuth } from './auth-context';
import { useT } from '../../lib/i18n';
import { FullPageSpinner } from './RequireAdmin';

interface FieldErrors {
  email?: string;
  password?: string;
}

export function LoginPage() {
  const { t } = useT();
  const { state, signIn } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (state.status === 'admin') {
    const from = (location.state as { from?: unknown } | null)?.from;
    return <Navigate to={typeof from === 'string' && from.startsWith('/') ? from : '/'} replace />;
  }
  if (state.status === 'loading' && !isSubmitting) return <FullPageSpinner />;

  const isExpired = searchParams.get('expired') === '1';
  const isNotAdmin = state.status === 'signedOut' && state.reason === 'not_admin';

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = loginBodySchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'email') errors.email = t('auth.emailError');
        if (key === 'password') errors.password = t('auth.passwordError');
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setIsSubmitting(true);
    const result = await signIn(parsed.data.email, parsed.data.password);
    setIsSubmitting(false);
    if (!result.ok) {
      setFormError(result.message);
      toast.error(result.message);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-20 items-center gap-2 px-8">
        <span className="flex size-8 items-center justify-center rounded-xl bg-primary text-on-primary shadow-pill">
          <CheckIcon width={14} height={14} />
        </span>
        <span className="text-lg font-bold tracking-tight text-ink">{t('app.name')}</span>
      </header>
      <main className="flex flex-1 items-start justify-center px-6 pt-[12vh]">
        <div className="glass w-full max-w-sm rounded-[24px] p-8">
          <h1 className="text-3xl font-medium tracking-tight text-ink">{t('auth.signIn')}</h1>
          <p className="mt-2 text-sm text-accent">{t('auth.adminsOnlyShort')}</p>

          {isExpired && !formError && !isNotAdmin ? (
            <p role="status" className="mt-5 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-ink">
              {t('auth.expired')}
            </p>
          ) : null}
          {formError || isNotAdmin ? (
            <p role="alert" className="mt-5 flex items-start gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-ink">
              <AlertIcon width={16} height={16} className="mt-px shrink-0" />
              {formError ?? t('auth.adminOnly')}
            </p>
          ) : null}

          <form noValidate onSubmit={onSubmit} className="mt-6 space-y-4">
            <TextField
              label={t('auth.email')}
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
              error={fieldErrors.email}
              placeholder="admin@example.com"
              dir="ltr"
            />
            <TextField
              label={t('auth.password')}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
              error={fieldErrors.password}
            />
            <Button type="submit" className="w-full" isLoading={isSubmitting}>
              {t('auth.signIn')}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
