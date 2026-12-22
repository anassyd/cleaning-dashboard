import { toast } from 'sonner';
import { IconButton } from '../../components/ui/Button';
import { CopyIcon } from '../../components/ui/icons';
import { useT } from '../../lib/i18n';

/** A truncated hash with a copy button (DASHBOARD §3.5). */
export function CopyHash({ value, label }: { value: string; label: string }) {
  const { t } = useT();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('common.copied', { label }));
    } catch {
      toast.error(t('common.copyFailed', { label }));
    }
  }
  return (
    <span className="inline-flex items-center gap-1">
      <code dir="ltr" title={value} className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink">
        {value.slice(0, 10)}…
      </code>
      <IconButton label={t('common.copy', { label })} className="size-6" onClick={copy}>
        <CopyIcon width={13} height={13} />
      </IconButton>
    </span>
  );
}
