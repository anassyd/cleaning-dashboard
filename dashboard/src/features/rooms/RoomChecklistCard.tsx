import { ROOM_CHECKLIST_MAX_ITEMS, type RoomChecklist } from '@cpm/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Badge } from '../../components/ui/Badge';
import { Button, IconButton } from '../../components/ui/Button';
import { Card, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ChevronDownIcon, ChevronUpIcon, EditIcon, PlusIcon, TrashIcon } from '../../components/ui/icons';
import { Skeleton } from '../../components/ui/Skeleton';
import { ErrorState } from '../../components/ui/States';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { translate, useT } from '../../lib/i18n';
import { toastError } from '../../lib/toast';

const LABEL_MAX = 100;

interface Draft {
  id: number;
  label: string;
}

let nextDraftId = 1;
const toDrafts = (checklist: RoomChecklist): Draft[] => checklist.items.map((item) => ({ id: nextDraftId++, label: item.label }));

/**
 * The room's own checklist (D-51): view, then edit (add, remove, rename, reorder) and publish a new
 * version, or reset the room to the default (global) checklist.
 */
export function RoomChecklistCard({ roomId }: { roomId: string }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const checklist = useQuery({ queryKey: queryKeys.roomChecklist(roomId), queryFn: () => api.rooms.getChecklist(roomId) });
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const save = useMutation({
    mutationFn: (labels: string[]) => api.rooms.saveChecklist(roomId, { items: labels.map((label) => ({ label })) }),
    onSuccess: (result, labels) => {
      queryClient.setQueryData(queryKeys.roomChecklist(roomId), result);
      toast.success(labels.length === 0 ? translate('checklist.resetDone') : translate('checklist.saved', { version: result.version }));
      setDrafts(null);
      setIsResetOpen(false);
      setShowErrors(false);
    },
    onError: (error) => {
      toastError(error, translate('checklist.saveError'));
    },
  });

  const header = (actions?: ReactNode) => (
    <CardHeader
      title={
        <span className="flex flex-wrap items-center gap-2">
          {t('checklist.title')}
          {checklist.data ? (
            <>
              <Badge tone={checklist.data.isCustom ? 'info' : 'neutral'}>{checklist.data.isCustom ? t('checklist.custom') : t('checklist.default')}</Badge>
              <span className="text-xs font-medium text-ink-muted">{t('checklist.version', { version: checklist.data.version })}</span>
            </>
          ) : null}
        </span>
      }
      description={t('checklist.desc')}
      actions={actions}
    />
  );

  if (checklist.isPending) {
    return (
      <Card>
        {header()}
        <div role="status" aria-label={t('common.loading')} className="space-y-2 p-5">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      </Card>
    );
  }
  if (checklist.isError) {
    return (
      <Card>
        {header()}
        <ErrorState error={checklist.error} onRetry={() => void checklist.refetch()} title={t('checklist.loadError')} />
      </Card>
    );
  }

  const data = checklist.data;

  if (drafts === null) {
    return (
      <Card>
        {header(
          <Button size="sm" variant="outline" icon={<EditIcon width={14} height={14} />} onClick={() => { setDrafts(toDrafts(data)); }}>
            {t('checklist.edit')}
          </Button>,
        )}
        <div className="p-5">
          {!data.isCustom ? <p className="mb-3 text-xs text-ink-muted">{t('checklist.defaultHint')}</p> : null}
          <ol className="list-decimal space-y-1.5 ps-5 text-sm text-ink">
            {data.items.map((item) => (
              <li key={item.key}>{item.label}</li>
            ))}
          </ol>
        </div>
      </Card>
    );
  }

  const trimmed = drafts.map((draft) => draft.label.trim());
  const hasBlank = trimmed.some((label) => label.length === 0 || label.length > LABEL_MAX);
  const isEmpty = drafts.length === 0;
  const isFull = drafts.length >= ROOM_CHECKLIST_MAX_ITEMS;

  const update = (index: number, label: string) => {
    setDrafts(drafts.map((draft, position) => (position === index ? { ...draft, label } : draft)));
  };
  const move = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= drafts.length) return;
    const next = [...drafts];
    const [moved] = next.splice(index, 1);
    if (moved) next.splice(target, 0, moved);
    setDrafts(next);
  };
  const remove = (index: number) => {
    setDrafts(drafts.filter((_, position) => position !== index));
  };
  const add = () => {
    if (isFull) return;
    setDrafts([...drafts, { id: nextDraftId++, label: '' }]);
  };
  const onSave = () => {
    if (isEmpty || hasBlank) {
      setShowErrors(true);
      return;
    }
    save.mutate(trimmed);
  };

  return (
    <Card>
      {header()}
      <div className="space-y-3 p-5">
        <ul className="space-y-2">
          {drafts.map((draft, index) => {
            const n = index + 1;
            const isInvalid = showErrors && (trimmed[index]?.length ?? 0) === 0;
            return (
              <li key={draft.id} className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-end text-xs font-medium text-ink-muted">{n}.</span>
                <input
                  value={draft.label}
                  maxLength={LABEL_MAX}
                  aria-label={t('checklist.itemLabel', { n })}
                  aria-invalid={isInvalid ? true : undefined}
                  placeholder={t('checklist.itemPlaceholder')}
                  onChange={(event) => { update(index, event.target.value); }}
                  className={`h-9 min-w-0 flex-1 rounded-lg border bg-surface px-3 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 ${isInvalid ? 'border-danger' : 'border-line'}`}
                />
                <IconButton label={t('checklist.moveUp', { n })} disabled={index === 0} onClick={() => { move(index, -1); }}>
                  <ChevronUpIcon width={16} height={16} />
                </IconButton>
                <IconButton label={t('checklist.moveDown', { n })} disabled={index === drafts.length - 1} onClick={() => { move(index, 1); }}>
                  <ChevronDownIcon width={16} height={16} />
                </IconButton>
                <IconButton label={t('checklist.removeItem', { n })} onClick={() => { remove(index); }}>
                  <TrashIcon width={16} height={16} />
                </IconButton>
              </li>
            );
          })}
        </ul>

        {showErrors && isEmpty ? <p role="alert" className="text-xs text-danger-ink">{t('checklist.empty')}</p> : null}
        {showErrors && hasBlank ? <p role="alert" className="text-xs text-danger-ink">{t('checklist.itemRequired')}</p> : null}
        {isFull ? <p className="text-xs text-ink-muted">{t('checklist.max', { max: ROOM_CHECKLIST_MAX_ITEMS })}</p> : null}

        <Button size="sm" variant="ghost" icon={<PlusIcon width={14} height={14} />} disabled={isFull} onClick={add}>
          {t('checklist.addItem')}
        </Button>

        <p className="text-xs text-ink-muted">{t('checklist.publishNote')}</p>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" isLoading={save.isPending} onClick={onSave}>
              {t('checklist.save')}
            </Button>
            <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => { setDrafts(null); setShowErrors(false); }}>
              {t('common.cancel')}
            </Button>
          </div>
          {data.isCustom ? (
            <Button size="sm" variant="ghost" className="text-danger-ink hover:bg-danger-soft hover:text-danger-ink" disabled={save.isPending} onClick={() => { setIsResetOpen(true); }}>
              {t('checklist.reset')}
            </Button>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        isOpen={isResetOpen}
        title={t('checklist.resetTitle')}
        confirmLabel={t('checklist.reset')}
        tone="danger"
        isPending={save.isPending}
        onConfirm={() => { save.mutate([]); }}
        onCancel={() => { setIsResetOpen(false); }}
      >
        {t('checklist.resetBody')}
      </ConfirmDialog>
    </Card>
  );
}
