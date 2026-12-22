import { Link } from 'react-router';
import { useT } from '../lib/i18n';

export function NotFoundPage() {
  const { t } = useT();
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
      <p className="text-sm font-medium text-ink-muted tabular-nums">404</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">{t('notFound.title')}</h1>
      <p className="mt-1.5 text-sm text-ink-muted">{t('notFound.text')}</p>
      <Link to="/" className="mt-6 inline-flex h-9 w-fit items-center rounded-md bg-primary px-4 text-sm font-medium text-on-primary shadow-sm hover:bg-primary-hover">
        {t('notFound.back')}
      </Link>
    </main>
  );
}
