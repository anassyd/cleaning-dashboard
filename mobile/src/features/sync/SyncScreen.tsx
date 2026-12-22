import { useMemo } from 'react';
import { SectionList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Icon, IconTile, ScreenHeader, Text, type IconName } from '@/components/ui';
import { rejectionMessage } from '@/lib/error-messages';
import { formatDate, useT, type TranslationKey } from '@/lib/i18n';
import { useServices } from '@/lib/services';
import { syncProgress, syncWork, useNetworkStore, useQueueStore } from '@/lib/stores';
import { createStyles } from '@/theme/theme';
import { elevation, radius, spacing, type ColorName } from '@/theme/tokens';
import type { SyncReport } from './engine';
import type { QueueItem } from './types';
import { useSyncNow } from './useSyncNow';


const TIME_OPTIONS: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };

export type SyncView =
  | { kind: 'syncing'; done: number; total: number }
  | { kind: 'offline'; waiting: number }
  | { kind: 'error'; waiting: number; reason: SyncReport['stopped'] }
  | { kind: 'waiting'; waiting: number }
  | { kind: 'synced' };

/** The state the Sync tab shows, from the engine run and the queue (no invented numbers). */
export function syncView(input: { syncing: boolean; online: boolean; runStartWork: number | null; items: readonly QueueItem[]; lastReport: SyncReport | null }): SyncView {
  const waiting = syncWork(input.items) + input.items.filter((item) => item.status === 'draft').length;
  if (input.syncing) {
    const progress = syncProgress(input.runStartWork, input.items) ?? { done: 0, total: waiting };
    return { kind: 'syncing', ...progress };
  }
  if (!input.online && waiting > 0) return { kind: 'offline', waiting };
  if (waiting > 0 && input.lastReport && input.lastReport.stopped !== null && input.lastReport.stopped !== 'offline') {
    return { kind: 'error', waiting, reason: input.lastReport.stopped };
  }
  if (waiting > 0) return { kind: 'waiting', waiting };
  return { kind: 'synced' };
}


/** Waiting = on the device and not on the server yet (or its photo isn't). Rejected = refused for good. */
function sections(items: readonly QueueItem[], translate: (key: TranslationKey) => string) {
  const waiting = items.filter(
    (item) =>
      item.status === 'draft' ||
      item.status === 'pending' ||
      item.status === 'syncing' ||
      (item.status === 'synced' && (item.photoStatus === 'pending' || item.photoStatus === 'uploading' || item.photoStatus === 'failed')),
  );
  const rejected = items.filter((item) => item.status === 'rejected');
  return [
    ...(waiting.length > 0 ? [{ key: 'waiting', title: translate('sync.waitingSection'), data: waiting }] : []),
    ...(rejected.length > 0 ? [{ key: 'rejected', title: translate('common.notAccepted'), data: rejected }] : []),
  ];
}

export function SyncScreen() {
  const styles = useStyles();
  const { engine } = useServices();
  const items = useQueueStore((state) => state.items);
  const syncing = useQueueStore((state) => state.syncing);
  const runStartWork = useQueueStore((state) => state.runStartWork);
  const lastReport = useQueueStore((state) => state.lastReport);
  const lastSyncAt = useQueueStore((state) => state.lastSyncAt);
  const online = useNetworkStore((state) => state.online);
  const syncNow = useSyncNow();
  const { t } = useT();
  const view = syncView({ syncing, online, runStartWork, items, lastReport });
  const data = useMemo(() => sections(items, t), [items, t]);

  const header = (
    <View style={styles.header}>
      <ScreenHeader title={t('sync.title')} />
      <StatusCard view={view} lastSyncAt={lastSyncAt} />
      <Button label={syncing ? t('common.syncing') : t('common.syncNow')} icon="sync" onPress={syncNow} loading={syncing} disabled={!online} testID="sync-now" accessibilityHint={online ? undefined : t('sync.notAvailableOffline')} />
    </View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <SectionList
        sections={data}
        keyExtractor={(item) => item.scanId}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text variant="heading" style={styles.sectionTitle} accessibilityRole="header">
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => <QueueRow item={item} onDismiss={() => void engine.dismiss(item.scanId)} />}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
        ListEmptyComponent={
          <Text variant="body" color="textMuted" align="center" style={styles.empty}>
            {t('sync.empty')}
          </Text>
        }
      />
    </SafeAreaView>
  );
}

function StatusCard({ view, lastSyncAt }: { view: SyncView; lastSyncAt: number | null }) {
  const { t, tn } = useT();
  const styles = useStyles();
  let icon: IconName;
  let tone: ColorName;
  let soft: ColorName;
  let title: string;
  let message: string;
  switch (view.kind) {
    case 'syncing':
      icon = 'sync';
      tone = 'textMuted';
      soft = 'surfaceMuted';
      title = t('confirm.syncingTitle');
      message = view.total > 0 ? tn('sync.progress', view.total, { done: view.done }) : t('sync.checking');
      break;
    case 'offline':
      icon = 'cloudOff';
      tone = 'pending';
      soft = 'pendingSoft';
      title = t('common.offlineTitle');
      message = tn('sync.offlineMessage', view.waiting);
      break;
    case 'error':
      icon = 'warning';
      tone = 'overdue';
      soft = 'overdueSoft';
      title = t('sync.errorTitle');
      message =
        view.reason === 'session'
          ? t('sync.errorSession')
          : tn('sync.errorWaiting', view.waiting);
      break;
    case 'waiting':
      icon = 'clock';
      tone = 'pending';
      soft = 'pendingSoft';
      title = tn('confirm.queueItems', view.waiting);
      message = t('sync.waitingMessage');
      break;
    case 'synced':
      icon = 'check';
      tone = 'done';
      soft = 'doneSoft';
      title = t('sync.allSynced');
      message = lastSyncAt ? t('sync.lastSync', { time: formatDate(lastSyncAt, TIME_OPTIONS) }) : t('sync.everything');
      break;
    default: {
      const exhaustive: never = view;
      throw new Error(`Unhandled sync view: ${String(exhaustive)}`);
    }
  }
  const progress = view.kind === 'syncing' && view.total > 0 ? view.done / view.total : null;
  return (
    <Card>
      <View style={styles.statusRow} accessible accessibilityLabel={`${title}. ${message}`} accessibilityLiveRegion="polite" testID="sync-status">
        <IconTile icon={icon} size={40} color={tone} background={soft} />
        <View style={styles.flex}>
          <Text variant="heading">{title}</Text>
          <Text variant="caption" color="textMuted">
            {message}
          </Text>
        </View>
      </View>
      {progress !== null ? (
        <View
          style={styles.track}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: view.kind === 'syncing' ? view.total : 0, now: view.kind === 'syncing' ? view.done : 0 }}
        >
          <View style={[styles.bar, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      ) : null}
    </Card>
  );
}

function QueueRow({ item, onDismiss }: { item: QueueItem; onDismiss: () => void }) {
  const { t } = useT();
  const styles = useStyles();
  const rejected = item.status === 'rejected';
  const reason = rejected ? rejectionMessage(item.lastErrorCode) : null;
  let label: string;
  if (rejected) label = reason?.title ?? t('common.notAccepted');
  else if (item.status === 'draft') label = t('sync.draft');
  else if (item.status === 'synced' && item.photoStatus === 'failed') label = t('common.recordedPhotoFailed');
  else if (item.status === 'synced') label = t('common.recordedPhotoUploading');
  else if (item.status === 'syncing') label = t('common.sending');
  else label = item.attempts > 0 ? t('common.waitingRetry') : t('status.pending');
  return (
    <View style={styles.row} accessible={!rejected} accessibilityLabel={`${item.roomNameHint ?? t('common.unverifiedRoom')}, ${label}`}>
      <IconTile icon={rejected ? 'error' : item.status === 'synced' ? 'photo' : 'sync'} size={40} color={rejected ? 'overdue' : 'pending'} background={rejected ? 'overdueSoft' : 'pendingSoft'} round />
      <View style={styles.flex}>
        <Text variant="subheading">{item.roomNameHint ?? t('common.unverifiedRoom')}</Text>
        <Text variant="caption" color="textMuted">
          {formatDate(new Date(item.scannedAt), TIME_OPTIONS)} • {label}
        </Text>
        {reason ? (
          <Text variant="caption" color="overdue">
            {reason.message}
          </Text>
        ) : null}
      </View>
      {rejected ? (
        <View>
          <Button label={t('common.dismiss')} variant="ghost" onPress={onDismiss} />
        </View>
      ) : (
        <Icon name={item.status === 'syncing' ? 'sync' : 'clock'} size={18} color="textMuted" />
      )}
    </View>
  );
}


const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1, gap: spacing.xxs },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl, flexGrow: 1 },
  header: { gap: spacing.lg, paddingBottom: spacing.sm },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  track: { height: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted, marginTop: spacing.lg, overflow: 'hidden' },
  bar: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.accent },
  sectionTitle: { marginTop: spacing.lg, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, shadowColor: colors.shadow, ...elevation.card, padding: spacing.md },
  empty: { marginTop: spacing.xl },
}),
);
