import { Navigate, Outlet, useLocation } from 'react-router';
import { Spinner } from '../../components/ui/Spinner';
import { ErrorState } from '../../components/ui/States';
import { useAuth } from './auth-context';
import { translate } from '../../lib/i18n';

export function FullPageSpinner({ label = translate('common.loading') }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex min-h-screen items-center justify-center text-primary">
      <Spinner className="size-6" />
    </div>
  );
}

/** Admin-only routes. Anything else goes to /login (the non-admin case is signed out by AuthProvider). */
export function RequireAdmin() {
  const { state, retry } = useAuth();
  const location = useLocation();
  switch (state.status) {
    case 'loading':
      return <FullPageSpinner label={translate('auth.checking')} />;
    case 'error':
      return (
        <div className="flex min-h-screen items-center justify-center">
          <ErrorState error={state.error} onRetry={retry} title={translate('auth.verifyError')} />
        </div>
      );
    case 'admin':
      return <Outlet />;
    case 'signedOut':
    case 'recovery':
      return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
}
