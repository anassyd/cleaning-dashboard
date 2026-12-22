import { IconButton } from './Button';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';
import { useT } from '../../lib/i18n';

export function Pagination({ page, pageSize, total, onPageChange }: { page: number; pageSize: number; total: number; onPageChange: (page: number) => void }) {
  const { t, formatNumber } = useT();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  return (
    <nav aria-label={t('pagination.label')} className="flex items-center justify-between gap-3 border-t border-line px-6 py-3 text-xs tabular-nums text-ink-muted">
      <span>
        {t('pagination.range', { first: formatNumber(first), last: formatNumber(last), total: formatNumber(total) })}
      </span>
      <div className="flex items-center gap-1">
        <IconButton
          label={t('pagination.prev')}
          disabled={page <= 1}
          onClick={() => {
            onPageChange(page - 1);
          }}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span className="px-2 font-medium text-ink">
          {formatNumber(page)} / {formatNumber(pages)}
        </span>
        <IconButton
          label={t('pagination.next')}
          disabled={page >= pages}
          onClick={() => {
            onPageChange(page + 1);
          }}
        >
          <ChevronRightIcon />
        </IconButton>
      </div>
    </nav>
  );
}
