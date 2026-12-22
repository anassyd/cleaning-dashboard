import type { Scan } from '@cpm/shared';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Chip, EmptyState, ErrorState, Icon, IconTile, ScreenHeader, Skeleton, Text } from '@/components/ui';
import { lateNotice } from '@/features/scan/lateness';
import { useSyncNow } from '@/features/sync/useSyncNow';
import type { QueueItem } from '@/features/sync/types';
import { errorMessage, rejectionMessage } from '@/lib/error-messages';
import { formatDate, useT, type TranslationKey } from '@/lib/i18n';
import { useServices } from '@/lib/services';
import { useQueueStore } from '@/lib/stores';
import { createStyles, useColors } from '@/theme/theme';
import { elevation, radius, sizes, spacing, TOUCH_TARGET } from '@/theme/tokens';
import { useMyScans } from './useMyScans';


/** "Mon, 21 Dec • 10:24" (reference design: date • time). */
function when(iso: string): string {
  const at = new Date(iso);
  return `${formatDate(at, { weekday: 'short', day: 'numeric', month: 'short' })} • ${formatDate(at, { hour: '2-digit', minute: '2-digit' })}`;
}

/** Device items the user should still see: not on the server yet, refused, or with a photo issue. */
function onDevice(items: readonly QueueItem[]): QueueItem[] {
  return items.filter(
    (item) =>
      item.status === 'draft' ||
      item.status === 'pending' ||
      item.status === 'syncing' ||
      item.status === 'rejected' ||
      item.photoStatus === 'pending' ||
      item.photoStatus === 'uploading' ||
      item.photoStatus === 'failed',
  );
}

export function HistoryScreen() {
  const colors = useColors();
  const styles = useStyles();
  const router = useRouter();
  const { engine } = useServices();
  const syncNow = useSyncNow();
  const queue = useQueueStore((state) => state.items);
  const scans = useMyScans();
  const { t } = useT();
  const local = useMemo(() => onDevice(queue), [queue]);
  const [period, setPeriod] = useState<Period>('all');
  const loaded = useMemo(() => scans.data?.pages.flatMap((page) => page.items) ?? [], [scans.data]);
  // Filters the cleanings already loaded (newest first); scrolling loads more.
  const server = useMemo(() => loaded.filter((scan) => inPeriod(scan.scannedAt, period, new Date())), [loaded, period]);

  const refresh = (): void => {
    void engine.run();
    void scans.refetch();
  };

  const header = (
    <View style={styles.header}>
      <ScreenHeader
        title={t('history.title')}
        onBack={() => {
          router.navigate('/');
        }}
        right={
          <View style={styles.calendar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Icon name="calendar" size={22} color="text" />
          </View>
        }
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.periods} accessibilityRole="tablist">
        {PERIODS.map((entry) => (
          <Chip key={entry.key} label={t(entry.label)} selected={period === entry.key} onPress={() => { setPeriod(entry.key); }} testID={`period-${entry.key}`} />
        ))}
      </ScrollView>
      {local.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionTitle}>
            <Text variant="heading" accessibilityRole="header">
              {t('history.onDevice')}
            </Text>
            <View>
              <Button label={t('common.syncNowLower')} icon="sync" variant="ghost" onPress={syncNow} />
            </View>
          </View>
          {local.map((item) => (
            <LocalRow key={item.scanId} item={item} onDismiss={() => void engine.dismiss(item.scanId)} />
          ))}
        </View>
      ) : null}
    </View>
  );

  if (scans.isLoading) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.list}>
          {header}
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} height={80} style={{ marginBottom: spacing.md, borderRadius: radius.lg }} />
          ))}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <FlatList
        data={server}
        keyExtractor={(scan) => scan.id}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <ScanRow scan={item} />}
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        refreshControl={<RefreshControl refreshing={scans.isRefetching && !scans.isFetchingNextPage} onRefresh={refresh} tintColor={colors.accent} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (scans.hasNextPage && !scans.isFetchingNextPage) void scans.fetchNextPage();
        }}
        ListFooterComponent={scans.isFetchingNextPage ? <ActivityIndicator style={{ margin: spacing.lg }} color={colors.accent} /> : undefined}
        ListEmptyComponent={
          scans.error ? (
            <ErrorState title={t('history.loadError')} message={errorMessage(scans.error)} onRetry={refresh} retrying={scans.isRefetching} />
          ) : loaded.length > 0 ? (
            <EmptyState icon="history" title={t('history.noPeriod')} actionLabel={t('history.showAll')} onAction={() => { setPeriod('all'); }} />
          ) : (
            <EmptyState icon="history" title={t('history.empty')} message={t('history.emptyMessage')} />
          )
        }
      />
    </SafeAreaView>
  );
}

/** D-19: a scan outside the room's window is proof only; it is marked Late, never with a green check. */
function LateTag() {
  const { t } = useT();
  const styles = useStyles();
  return (
    <View style={[styles.tag, styles.lateTag]} testID="late-tag">
      <Icon name="warning" size={12} color="overdue" />
      <Text variant="overline" color="overdue">
        {t('history.late')}
      </Text>
    </View>
  );
}

function LocalRow({ item, onDismiss }: { item: QueueItem; onDismiss: () => void }) {
  const { t } = useT();
  const styles = useStyles();
  const { roomsCache } = useServices();
  const isLate = lateNotice(item, roomsCache.get(item.userId)) !== null;
  const rejected = item.status === 'rejected';
  const reason = rejected ? rejectionMessage(item.lastErrorCode) : null;
  let label: string;
  if (rejected) label = reason?.title ?? t('common.notAccepted');
  else if (item.status === 'synced' && item.photoStatus === 'failed') label = t('common.recordedPhotoFailed');
  else if (item.status === 'synced') label = t('common.recordedPhotoUploading');
  else if (item.status === 'syncing') label = t('common.sending');
  else label = item.attempts > 0 ? t('common.waitingRetry') : t('status.pending');

  return (
    <View style={styles.card} accessibilityLabel={`${item.roomNameHint ?? t('common.unverifiedRoom')}, ${label}${isLate ? t('history.lateA11y') : ''}`}>
      <IconTile
        icon={rejected ? 'error' : isLate ? 'warning' : item.status === 'synced' ? 'photo' : 'sync'}
        size={44}
        color={rejected || isLate ? 'overdue' : 'pending'}
        background={rejected || isLate ? 'overdueSoft' : 'pendingSoft'}
        round
      />
      <View style={styles.flex}>
        <Text variant="subheading">{item.roomNameHint ?? t('common.unverifiedRoom')}</Text>
        <Text variant="caption" color="textMuted">
          {when(item.scannedAt)}
        </Text>
        <Text variant="caption" color={rejected ? 'overdue' : 'pending'}>
          {label}
        </Text>
        {isLate ? (
          <View style={styles.tags}>
            <LateTag />
          </View>
        ) : null}
        {reason ? (
          <Text variant="caption" color="textMuted">
            {reason.message}
          </Text>
        ) : null}
      </View>
      {rejected ? (
        <View>
          <Button label={t('common.dismiss')} variant="ghost" onPress={onDismiss} />
        </View>
      ) : null}
    </View>
  );
}

type Period = 'all' | 'today' | 'week' | 'month';
const PERIODS: { key: Period; label: TranslationKey }[] = [
  { key: 'all', label: 'history.periodAll' },
  { key: 'today', label: 'history.periodToday' },
  { key: 'week', label: 'history.periodWeek' },
  { key: 'month', label: 'history.periodMonth' },
];

/** On-device calendar periods (the device is in the facility's time zone). */
export function inPeriod(iso: string, period: Period, now: Date): boolean {
  if (period === 'all') return true;
  const at = new Date(iso);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // weeks start on Monday
  if (period === 'month') start.setDate(1);
  return at >= start;
}

function ScanRow({ scan }: { scan: Scan }) {
  const { t } = useT();
  const styles = useStyles();
  const checklist = scan.checklist;
  const done = checklist?.filter((entry) => entry.checked).length ?? 0;
  return (
    <View style={styles.card} accessible accessibilityLabel={`${scan.room.name}, ${when(scan.scannedAt)}${scan.withinWindow ? '' : t('history.lateA11y')}`}>
      <IconTile
        icon={scan.withinWindow ? 'checkmark' : 'warning'}
        size={44}
        color={scan.withinWindow ? 'done' : 'overdue'}
        background={scan.withinWindow ? 'doneSoft' : 'overdueSoft'}
        round
      />
      <View style={styles.flex}>
        <Text variant="subheading" numberOfLines={1}>
          {scan.room.name}
        </Text>
        <Text variant="caption" color="textMuted">
          {when(scan.scannedAt)}
        </Text>
        <View style={styles.tags}>
          <Text variant="caption" color="textMuted">
            {t('common.floor', { floor: scan.room.floor })}
          </Text>
          {checklist ? (
            <Text variant="caption" color="textMuted">
              {t('history.checklistCount', { done, total: checklist.length })}
            </Text>
          ) : null}
          {!scan.withinWindow ? <LateTag /> : null}
          {scan.clockSuspicious ? (
            <View style={styles.tag}>
              <Text variant="overline" color="missed">
                {t('history.clockOff')}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {scan.photoUrl ? (
        <Image source={{ uri: scan.photoUrl }} style={styles.thumb} contentFit="cover" accessibilityLabel={t('common.proofPhoto')} />
      ) : (
        <View style={[styles.thumb, styles.noPhoto]} accessibilityLabel={t('history.noPhoto')}>
          <Icon name="photo" size={20} color="textMuted" />
        </View>
      )}
    </View>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1, gap: spacing.xxs },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl, flexGrow: 1 },
  header: { gap: spacing.md, paddingBottom: spacing.md },
  calendar: { width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  section: { gap: spacing.sm },
  sectionTitle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  periods: { gap: spacing.sm, paddingVertical: spacing.xs },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: colors.shadow, ...elevation.card, padding: spacing.md },
  thumb: { width: sizes.thumbnail, height: sizes.thumbnail, borderRadius: radius.md },
  noPhoto: { backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, alignItems: 'center' },
  tag: { backgroundColor: colors.missedSoft, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs },
  lateTag: { backgroundColor: colors.overdueSoft, flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
}),
);
