import { useIsFocused, useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Banner, Button, Icon, Text, type IconName } from '@/components/ui';
import { useSyncNow } from '@/features/sync/useSyncNow';
import { useT } from '@/lib/i18n';
import { useServices } from '@/lib/services';
import { unsentCount, useNetworkStore, useQueueStore, useSessionStore } from '@/lib/stores';
import { createStyles } from '@/theme/theme';
import { elevation, radius, sizes, spacing, TOUCH_TARGET, type ColorName } from '@/theme/tokens';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}


export function ProfileScreen() {
  const styles = useStyles();
  const router = useRouter();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { session } = useServices();
  const syncNow = useSyncNow();
  const user = useSessionStore((state) => state.user);
  const items = useQueueStore((state) => state.items);
  const lastSyncAt = useQueueStore((state) => state.lastSyncAt);
  const syncing = useQueueStore((state) => state.syncing);
  const online = useNetworkStore((state) => state.online);
  const [loggingOut, setLoggingOut] = useState(false);
  const { t, tn, formatDate, formatNumber } = useT();

  const unsent = unsentCount(items);
  const rejected = items.filter((item) => item.status === 'rejected').length;
  const photoIssues = items.filter((item) => item.photoStatus === 'failed').length;
  const allSynced = unsent === 0 && rejected === 0;

  const logout = (): void => {
    const doLogout = (): void => {
      setLoggingOut(true);
      void session.logout().finally(() => {
        setLoggingOut(false);
      });
    };
    Alert.alert(
      t('profile.logoutTitle'),
      unsent > 0
        ? tn('profile.logoutUnsent', unsent)
        : t('profile.logoutSafe'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('profile.logout'), style: 'destructive', onPress: doLogout },
      ],
    );
  };

  if (!user) return <View style={styles.root} />;

  const open = (href: Href) => (): void => {
    router.push(href);
  };

  return (
    <View style={styles.root}>
      {focused ? <StatusBar style="auto" /> : null}
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Plain start-aligned title and an account row (no coloured header). */}
        <View style={[styles.header, { paddingTop: insets.top + spacing.lg }]}>
          <Text variant="display" accessibilityRole="header">
            {t('profile.title')}
          </Text>
          <View style={styles.account}>
            <View style={styles.avatar} accessibilityElementsHidden>
              <Text variant="label" color="text">
                {initials(user.name)}
              </Text>
            </View>
            <View style={styles.flex}>
              <Text variant="subheading">{user.name}</Text>
              <Text variant="caption" color="textMuted" numberOfLines={1}>
                {t('profile.role')} · {user.email}
              </Text>
            </View>
            <View style={[styles.online, !online && styles.offline]}>
              <Text variant="overline" color={online ? 'done' : 'pending'}>
                {online ? t('profile.online') : t('profile.offline')}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.sections}>
          <View style={styles.card}>
            <Row
              icon="sync"
              tone={allSynced ? 'done' : 'pending'}
              title={t('profile.syncStatus')}
              subtitle={`${allSynced ? t('profile.allData') : t('profile.waitingSummary', { unsent, rejected })} · ${t('profile.lastSync', { time: lastSyncAt ? formatDate(lastSyncAt, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }) : t('profile.notYet') })}`}
              onPress={open('/sync')}
              testID="sync-status-row"
            />
            <Row icon="sync" title={syncing ? t('common.syncing') : t('common.syncNow')} onPress={syncNow} disabled={syncing} accessibilityLabel={t('common.syncNowLower')} testID="sync-now" />
            {photoIssues > 0 ? (
              <Row icon="photo" tone="overdue" title={t('profile.photosNotUploaded')} trailing={<Text variant="label">{formatNumber(photoIssues)}</Text>} onPress={open('/sync')} />
            ) : null}
            <Row icon="settings" title={t('profile.settings')} onPress={open('/settings')} testID="open-settings" />
            <Row icon="info" title={t('profile.about')} onPress={open('/about')} testID="open-about" />
            <Row icon="help" title={t('profile.help')} onPress={open('/help')} testID="open-help" last />
          </View>

          {rejected > 0 ? <Banner tone="danger" message={t('profile.rejectedBanner')} /> : null}

          <Button label={t('profile.logoutButton')} variant="danger" onPress={logout} loading={loggingOut} testID="logout" />
        </View>
      </ScrollView>
    </View>
  );
}

function Row({
  icon,
  title,
  subtitle,
  tone = 'accent',
  trailing,
  onPress,
  disabled = false,
  last = false,
  accessibilityLabel,
  testID,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  tone?: ColorName;
  trailing?: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  last?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.pressed]}
      testID={testID}
    >
      <Icon name={icon} size={20} color={tone === 'accent' ? 'textMuted' : tone} />
      <View style={styles.flex}>
        <Text variant="label">{title}</Text>
        {subtitle ? (
          <Text variant="caption" color="textMuted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      <Icon name="chevron" size={20} color="textMuted" />
    </Pressable>
  );
}

const useStyles = createStyles((colors) =>
  StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  scroll: { paddingBottom: spacing.xxxl },
  header: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  account: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  avatar: {
    width: sizes.avatar,
    height: sizes.avatar,
    borderRadius: sizes.avatar / 2,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  online: { backgroundColor: colors.doneSoft, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs },
  offline: { backgroundColor: colors.pendingSoft },
  sections: { gap: spacing.lg, paddingHorizontal: spacing.lg, marginTop: spacing.xl },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: colors.shadow, ...elevation.card, paddingHorizontal: spacing.md },
  flex: { flex: 1, gap: spacing.xxs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TOUCH_TARGET + spacing.sm, paddingVertical: spacing.sm },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  pressed: { opacity: 0.6 },
}),
);
