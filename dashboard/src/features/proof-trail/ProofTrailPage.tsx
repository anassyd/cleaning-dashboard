import type { AuditVerifyResult } from '@cpm/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { AlertIcon, CloseIcon, DownloadIcon, ShieldIcon } from '../../components/ui/icons';
import { IconButton } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { Tabs, tabPanelProps } from '../../components/ui/Tabs';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/dates';
import { toastError } from '../../lib/toast';
import { AuditTab } from './AuditTab';
import { FilterBar } from './FilterBar';
import { OverdueTab } from './OverdueTab';
import { ScansTab } from './ScansTab';
import { useProofFilters, type ProofTab } from './use-proof-filters';
import { translate, useT, type MessageKey } from '../../lib/i18n';

const TABS: readonly { value: ProofTab; labelKey: MessageKey }[] = [
  { value: 'scans', labelKey: 'proof.tab.scans' },
  { value: 'audit', labelKey: 'proof.tab.audit' },
  { value: 'overdue', labelKey: 'proof.tab.overdue' },
];

const REASONS: Record<NonNullable<AuditVerifyResult['reason']>, MessageKey> = {
  SEQUENCE_GAP: 'proof.reason.SEQUENCE_GAP',
  PREV_HASH_MISMATCH: 'proof.reason.PREV_HASH_MISMATCH',
  HASH_MISMATCH: 'proof.reason.HASH_MISMATCH',
  SCAN_MISMATCH: 'proof.reason.SCAN_MISMATCH',
  SCAN_UNAUDITED: 'proof.reason.SCAN_UNAUDITED',
};

/** Starts a browser download of a blob. */
function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

function VerifyBanner({ result, onClose }: { result: AuditVerifyResult; onClose: () => void }) {
  const { t, formatNumber } = useT();
  return (
    <div
      role="status"
      className={`mb-4 flex items-start gap-3 rounded-lg border px-4 py-3 ${result.valid ? 'border-success/30 bg-success-soft text-success-ink' : 'border-danger/30 bg-danger-soft text-danger-ink'}`}
    >
      {result.valid ? <ShieldIcon className="mt-0.5 shrink-0" /> : <AlertIcon className="mt-0.5 shrink-0" />}
      <div className="min-w-0 flex-1 text-sm">
        {result.valid ? (
          <p className="font-semibold">
            {t('proof.intact', { count: formatNumber(result.checkedEntries) })}
            {result.headHash ? (
              <>
                {' '}
                · {t('proof.head')} <code dir="ltr" className="font-mono text-xs">{result.headHash.slice(0, 12)}…</code>
              </>
            ) : null}
          </p>
        ) : (
          <p className="font-semibold">
            {t('proof.broken', { id: result.firstInvalidId ?? '?' })}
            {result.reason ? ` — ${t(REASONS[result.reason])}` : ''}
          </p>
        )}
        <p className="mt-0.5 text-xs opacity-80">
          {t('proof.checked', { date: formatDateTime(result.verifiedAt) })}
        </p>
      </div>
      <IconButton label={t('common.dismiss')} className="text-current hover:bg-black/5 dark:hover:bg-white/10" onClick={onClose}>
        <CloseIcon />
      </IconButton>
    </div>
  );
}

export function ProofTrailPage() {
  const { t } = useT();
  const { filters, update } = useProofFilters();
  const [verifyResult, setVerifyResult] = useState<AuditVerifyResult | null>(null);

  const verify = useMutation({
    mutationFn: () => api.audit.verify(),
    onSuccess: (result) => {
      setVerifyResult(result);
      if (result.valid) toast.success(translate('proof.verified'), { description: translate('proof.verifiedDesc', { count: result.checkedEntries }) });
      else toast.error(translate('proof.brokenToast'), { description: translate('proof.brokenDesc', { id: result.firstInvalidId ?? '?' }) });
    },
    onError: (error) => {
      toastError(error, translate('proof.verifyError'));
    },
  });

  const exportProof = useMutation({
    mutationFn: (format: 'csv' | 'pdf') => {
      if (!filters.roomId) throw new Error(translate('proof.chooseRoom'));
      return api.reports.proof({ roomId: filters.roomId, from: filters.from, to: filters.to, format });
    },
    onMutate: (format) => {
      toast.loading(translate('proof.preparing', { format: format.toUpperCase() }), { id: 'export' });
    },
    onSuccess: (file, format) => {
      saveFile(file.blob, file.fileName ?? `proof_${filters.from}_${filters.to}.${format}`);
      toast.success(translate('proof.downloaded', { format: format.toUpperCase() }), { id: 'export' });
    },
    onError: (error) => {
      toast.dismiss('export');
      toastError(error, translate('proof.exportError'));
    },
  });

  const exportBlocker = !filters.roomId ? t('proof.chooseRoom') : filters.rangeError;

  return (
    <>
      <PageHeader
        title={t('proof.title')}
        description={t('proof.description')}
        actions={
          <Button variant="outline" icon={<ShieldIcon />} isLoading={verify.isPending} onClick={() => { verify.mutate(); }}>
            {t('proof.verify')}
          </Button>
        }
      />

      {verifyResult ? <VerifyBanner result={verifyResult} onClose={() => { setVerifyResult(null); }} /> : null}

      <Card>
        <div className="space-y-4 border-b border-line px-5 py-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <FilterBar filters={filters} onChange={update} />
            <div className="flex flex-col items-end gap-1">
              <div className="flex gap-2">
                {(['csv', 'pdf'] as const).map((format) => (
                  <Button
                    key={format}
                    variant={format === 'pdf' ? 'default' : 'outline'}
                    size="sm"
                    icon={<DownloadIcon width={14} height={14} />}
                    disabled={exportBlocker !== null}
                    isLoading={exportProof.isPending && exportProof.variables === format}
                    onClick={() => { exportProof.mutate(format); }}
                  >
                    {t('proof.export', { format: format.toUpperCase() })}
                  </Button>
                ))}
              </div>
              {exportBlocker ? <p className="text-[11px] text-ink-muted">{exportBlocker}</p> : null}
            </div>
          </div>
          <Tabs label={t('proof.tabsLabel')} items={TABS.map((tab) => ({ value: tab.value, label: t(tab.labelKey) }))} value={filters.tab} onChange={(tab) => { update({ tab }); }} />
        </div>
        <div {...tabPanelProps(filters.tab)}>
          {filters.tab === 'scans' ? <ScansTab filters={filters} onChange={update} /> : null}
          {filters.tab === 'audit' ? <AuditTab filters={filters} onChange={update} /> : null}
          {filters.tab === 'overdue' ? <OverdueTab filters={filters} onChange={update} /> : null}
        </div>
      </Card>
    </>
  );
}
