import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Banner, Button, Icon, Text, type IconName } from '@/components/ui';
import type { QueueItem } from '@/features/sync/types';
import { rejectionMessage } from '@/lib/error-messages';
import { t as translate, tn, useT } from '@/lib/i18n';
import { useServices } from '@/lib/services';
import { unsentCount, useNetworkStore, useQueueStore } from '@/lib/stores';
import { createStyles, useColors } from '@/theme/theme';
import { radius, spacing, TOUCH_TARGET, type ColorName } from '@/theme/tokens';
import { lateMessage, lateNotice, type LateNotice } from './lateness';

interface View_ {
  icon: IconName | 'spinner';
  tone: ColorName;
  soft: ColorName;
  /** A short word for the status badge, so the state never relies on colour alone. */
  badge: string;
  title: string;
  message: string;
}

/**
 * What the screen says about the scan, from its real state in the queue (MOBILE §2.7).
 * A late scan (D-19) never shows "Cleaning Completed!": once synced it is a red warning; before
 * that the offline/sync state stays the headline and the screen adds a late banner.
 */
export function describe(item: QueueItem | undefined, online: boolean, pending: number, late: LateNotice | null = null): View_ {
  if (!item) return { icon: 'warning', tone: 'textMuted', soft: 'surfaceMuted', badge: translate('confirm.badgeUnknown'), title: translate('common.scanNotFound'), message: translate('common.scanNotFoundMessage') };
  if (item.status === 'synced' && late) {
    return { icon: 'warning', tone: 'overdue', soft: 'overdueSoft', badge: translate('confirm.badgeLate'), title: translate('confirm.lateTitle'), message: lateMessage(late) };
  }
  if (item.status === 'synced') {
    return item.serverResult === 'duplicate'
      ? { icon: 'check', tone: 'done', soft: 'doneSoft', badge: translate('confirm.badgeSynced'), title: translate('confirm.alreadyTitle'), message: translate('confirm.alreadyMessage') }
      : { icon: 'check', tone: 'done', soft: 'doneSoft', badge: translate('confirm.badgeSynced'), title: translate('confirm.completedTitle'), message: translate('confirm.completedMessage', { room: item.roomNameHint ?? translate('confirm.theRoom') }) };
  }
  if (item.status === 'rejected') {
    const reason = rejectionMessage(item.lastErrorCode);
    return { icon: 'error', tone: 'overdue', soft: 'overdueSoft', badge: translate('confirm.badgeRejected'), title: reason.title, message: reason.message };
  }
  if (online && item.status === 'syncing') {
    return { icon: 'spinner', tone: 'due', soft: 'dueSoft', badge: translate('confirm.badgeSyncing'), title: translate('confirm.syncingTitle'), message: translate('confirm.syncingMessage') };
  }
  return online
    ? { icon: 'sync', tone: 'pending', soft: 'pendingSoft', badge: translate('confirm.badgeSaved'), title: translate('confirm.savedTitle'), message: tn('confirm.savedMessage', pending) }
    : { icon: 'cloudOff', tone: 'pending', soft: 'pendingSoft', badge: translate('confirm.badgeOffline'), title: translate('confirm.offlineTitle'), message: translate('confirm.offlineMessage') };
}

export function ConfirmationScreen() {
  const colors = useColors();
  const styles = useStyles();
  const router = useRouter();
  const { scanId } = useLocalSearchParams<{ scanId: string }>();
  const { clock, roomsCache } = useServices();
  const { t, formatDate } = useT();
  const items = useQueueStore((state) => state.items);
  const online = useNetworkStore((state) => state.online);
  const item = items.find((entry) => entry.scanId === scanId);
  const late = lateNotice(item, item ? roomsCache.get(item.userId) : null);
  const view = describe(item, online, unsentCount(items), late);
  const synced = item?.status === 'synced';
  const waiting = unsentCount(items);

  const leave = (to: '/' | '/scan' | '/history'): void => {
    router.dismissAll();
    router.navigate(to);
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} accessibilityLiveRegion="polite">
        {/* Start-aligned result: small status icon + badge word, then the title and message. */}
        <View style={styles.statusRow}>
          {view.icon === 'spinner' ? <ActivityIndicator size="small" color={colors[view.tone]} /> : <Icon name={view.icon} size={20} color={view.tone} />}
          <View style={[styles.badge, { backgroundColor: colors[view.soft] }]} testID="confirmation-badge">
            <Text variant="overline" color={view.tone}>
              {view.badge}
            </Text>
          </View>
        </View>
        <Text variant="display" accessibilityRole="header" testID="confirmation-title">
          {view.title}
        </Text>
        <Text variant="body" color="textMuted">
          {view.message}
        </Text>
        {late && !synced ? (
          <Banner tone="warning" title={t('confirm.lateTitle')} message={lateMessage(late)} testID="late-banner" />
        ) : null}

        {item ? (
          <View style={styles.list}>
            {item.roomNameHint ? <SummaryRow label={t('confirm.room')} value={item.roomNameHint} /> : null}
            <SummaryRow label={t('confirm.time')} value={formatDate(new Date(item.scannedAt), { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })} />
            {item.status !== 'synced' && item.status !== 'rejected' ? (
              <View accessible accessibilityLabel={t('confirm.queueA11y', { count: waiting })}>
                <SummaryRow label={t('confirm.savedOnDevice')} value={tn('confirm.queueItems', waiting)} />
              </View>
            ) : null}
            {item.photoPath || item.photoStatus === 'uploaded' || item.photoStatus === 'failed' ? <PhotoLine item={item} /> : null}
          </View>
        ) : null}
        {item?.photoPath ? <Image source={{ uri: item.photoPath }} style={styles.photo} contentFit="cover" accessibilityLabel={t('common.proofPhoto')} /> : null}
        {clock.isSuspicious() ? (
          <Banner tone="warning" title={t('confirm.clockTitle')} message={t('confirm.clockMessage')} />
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        {synced ? (
          <>
            <Button label={t('confirm.viewDetails')} onPress={() => { leave('/history'); }} />
            <Button label={t('confirm.backHome')} variant="secondary" onPress={() => { leave('/'); }} />
          </>
        ) : (
          <>
            <Button label={t('confirm.continue')} onPress={() => { leave('/'); }} />
            <Button label={t('confirm.scanAnother')} variant="secondary" onPress={() => { leave('/scan'); }} />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text variant="body" color="textMuted">
        {label}
      </Text>
      <Text variant="label" style={styles.rowValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

function PhotoLine({ item }: { item: QueueItem }) {
  useT();
  const styles = useStyles();
  const text =
    item.photoStatus === 'uploaded'
      ? translate('confirm.photoUploaded')
      : item.photoStatus === 'failed'
        ? translate('confirm.photoFailed')
        : translate('confirm.photoLater');
  return (
    <View style={styles.row}>
      <Icon name="photo" size={16} color={item.photoStatus === 'failed' ? 'overdue' : 'textMuted'} />
      <Text variant="caption" color={item.photoStatus === 'failed' ? 'overdue' : 'textMuted'} style={styles.rowValue}>
        {text}
      </Text>
    </View>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.xxl, paddingBottom: spacing.xl, gap: spacing.sm },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.sm },
  list: { marginTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TOUCH_TARGET, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  rowValue: { flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  photo: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.lg, marginTop: spacing.md, borderWidth: 1, borderColor: colors.border },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.lg, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
}),
);
