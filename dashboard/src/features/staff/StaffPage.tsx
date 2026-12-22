import type { StaffItem } from '@cpm/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '../../components/ui/Badge';
import { Button, IconButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Switch } from '../../components/ui/Field';
import { EditIcon, PlusIcon, SearchIcon, UsersIcon } from '../../components/ui/icons';
import { PageHeader } from '../../components/ui/PageHeader';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { EmptyState, ErrorState } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { ApiError, api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { translate, useT } from '../../lib/i18n';
import { toastError } from '../../lib/toast';
import { useAuth } from '../auth/auth-context';
import { StaffFormModal } from './StaffFormModal';

/** Staff management (D-50): list, add, rename, deactivate / reactivate. */
export function StaffPage() {
  const { t, locale } = useT();
  const queryClient = useQueryClient();
  const { state } = useAuth();
  const selfId = state.status === 'admin' ? state.profile.id : null;
  const [search, setSearch] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [editing, setEditing] = useState<StaffItem | 'new' | null>(null);
  const [confirm, setConfirm] = useState<StaffItem | null>(null);

  const params = { includeInactive };
  const staff = useQuery({ queryKey: queryKeys.staffManage(params), queryFn: () => api.staff.list(params), placeholderData: keepPreviousData });

  const setActive = useMutation({
    mutationFn: ({ member, isActive }: { member: StaffItem; isActive: boolean }) => api.staff.update(member.id, { isActive }),
    onSuccess: async (member) => {
      toast.success(translate(member.isActive ? 'staff.reactivated' : 'staff.deactivated', { name: member.name }));
      setConfirm(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.staff });
    },
    onError: (error) => {
      setConfirm(null);
      if (error instanceof ApiError && error.statusCode === 403) {
        toast.error(translate('staff.statusError'), { description: translate('staff.forbidden') });
        return;
      }
      toastError(error, translate('staff.statusError'));
    },
  });

  const query = search.trim().toLocaleLowerCase(locale);
  const items = (staff.data?.items ?? [])
    .filter((member) => query === '' || member.name.toLocaleLowerCase(locale).includes(query) || member.email.toLowerCase().includes(query))
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, locale));
  const hasFilters = query !== '';

  return (
    <>
      <PageHeader
        title={t('staff.title')}
        description={t('staff.description')}
        actions={
          <Button icon={<PlusIcon />} onClick={() => { setEditing('new'); }}>
            {t('staff.add')}
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <div className="relative min-w-52 flex-1">
            <SearchIcon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              aria-label={t('staff.searchLabel')}
              placeholder={t('staff.searchPlaceholder')}
              value={search}
              maxLength={100}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
              className="h-9 w-full rounded-lg border border-line bg-surface ps-9 pe-3 text-sm focus:border-accent focus:ring-3 focus:ring-accent-soft focus:outline-none"
            />
          </div>
          <Switch checked={includeInactive} onChange={setIncludeInactive} label={t('common.showInactive')} />
        </div>

        {staff.isPending ? (
          <TableSkeleton columns={4} />
        ) : staff.isError ? (
          <ErrorState error={staff.error} onRetry={() => void staff.refetch()} title={t('staff.loadError')} />
        ) : items.length === 0 ? (
          hasFilters ? (
            <EmptyState title={t('staff.noMatch')} description={t('staff.noMatchDesc')} icon={<SearchIcon width={22} height={22} />} />
          ) : (
            <EmptyState
              title={t('staff.empty')}
              description={t('staff.emptyDesc')}
              icon={<UsersIcon width={22} height={22} />}
              action={
                <Button icon={<PlusIcon />} onClick={() => { setEditing('new'); }}>
                  {t('staff.addFirst')}
                </Button>
              }
            />
          )
        ) : (
          <Table label={t('staff.table')}>
            <THead>
              <tr>
                <Th>{t('staff.col.name')}</Th>
                <Th>{t('staff.col.email')}</Th>
                <Th>{t('staff.col.status')}</Th>
                <Th className="text-end">{t('staff.col.actions')}</Th>
              </tr>
            </THead>
            <tbody>
              {items.map((member) => {
                const isSelf = member.id === selfId;
                return (
                  <Tr key={member.id} className={member.isActive ? undefined : 'opacity-70'}>
                    <Td className="font-medium text-ink">{member.name}</Td>
                    <Td>
                      <span dir="ltr" className="text-ink-muted">
                        {member.email}
                      </span>
                    </Td>
                    <Td>{member.isActive ? <Badge tone="success">{t('common.active')}</Badge> : <Badge>{t('common.inactive')}</Badge>}</Td>
                    <Td>
                      <div className="flex items-center justify-end gap-1">
                        <IconButton label={t('staff.editNamed', { name: member.name })} disabled={isSelf} onClick={() => { setEditing(member); }}>
                          <EditIcon />
                        </IconButton>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isSelf || setActive.isPending}
                          onClick={() => { setConfirm(member); }}
                        >
                          {member.isActive ? t('common.deactivate') : t('common.reactivate')}
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <StaffFormModal isOpen={editing !== null} member={editing === 'new' ? undefined : (editing ?? undefined)} onClose={() => { setEditing(null); }} />
      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.isActive ? t('staff.deactivateTitle', { name: confirm.name }) : t('staff.reactivateTitle', { name: confirm?.name ?? '' })}
        confirmLabel={confirm?.isActive ? t('common.deactivate') : t('common.reactivate')}
        tone={confirm?.isActive ? 'danger' : 'primary'}
        isPending={setActive.isPending}
        onConfirm={() => {
          if (confirm) setActive.mutate({ member: confirm, isActive: !confirm.isActive });
        }}
        onCancel={() => { setConfirm(null); }}
      >
        {confirm?.isActive ? t('staff.deactivateBody') : t('staff.reactivateBody')}
      </ConfirmDialog>
    </>
  );
}
